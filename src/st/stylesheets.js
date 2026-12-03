import { buildCharacterCss, buildOtherTextCss, buildSharedCss } from "../style/css.js";
import { buildFontCss } from "../fonts/font-css.js";
import { resolveColors, resolveOtherText } from "../style/resolve.js";
import { getAllPersonas, getCharacterBeingEdited, getCurrentChatCharacters } from "./events.js";
import { getAvatarPalette } from "./palettes.js";
import { CharacterType } from "./STCharacter.js";
import { getMessageBackground } from "../style/theme-colors.js";
import { getTextBackground, isUser, readTheme } from "./theme.js";

/**
 * @typedef {import("./STCharacter.js").STCharacter} STCharacter
 * @typedef {import("../settings/store.js").SettingsStore} SettingsStore
 */

/** Keeps the page's per-character styles up to date. */
export class StyleSheets {
    #store;
    #fontLoader;
    /** @type {Map<string, { element: HTMLStyleElement, version: number, animated: boolean, getCharacters: () => (STCharacter?)[] }>} */
    #sheets = new Map();
    /** @type {Map<string, ReturnType<typeof setTimeout>>} */
    #scheduled = new Map();

    /** Shown instead of the saved style, without saving it. @type {{ uid: string, style: import("../style/schema.js").CharacterStyle }?} */
    preview = null;

    /** Shown in the editor, so its preview is styled even if it isn't in the chat. @type {STCharacter?} */
    editedCharacter = null;

    /**
     * @param {SettingsStore} store
     * @param {import("./font-loader.js").FontLoader} fontLoader
     */
    constructor(store, fontLoader) {
        this.#store = store;
        this.#fontLoader = fontLoader;
        this.#addSheet(CharacterType.CHARACTER, "xdc-chars_style_sheet", () => [
            ...getCurrentChatCharacters(), getCharacterBeingEdited(),
            ...(this.editedCharacter?.type === CharacterType.CHARACTER ? [this.editedCharacter] : []),
        ]);
        // All personas, as a chat can have messages from personas the user isn't currently using.
        this.#addSheet(CharacterType.PERSONA, "xdc-personas_style_sheet", () => getAllPersonas());
    }

    /**
     * @param {string} type
     * @param {string} id
     * @param {() => (STCharacter?)[]} getCharacters
     */
    #addSheet(type, id, getCharacters) {
        const element = document.createElement("style");
        element.id = id;
        document.body.appendChild(element);
        this.#sheets.set(type, { element, version: 0, animated: false, getCharacters });
    }

    /** Whether any styled character is animated. */
    get hasAnimations() {
        return [...this.#sheets.values()].some(sheet => sheet.animated);
    }

    /**
     * Updates at most once every `delay` ms, and always once more after the last call.
     *
     * @param {string=} type Both sheets if omitted.
     * @param {number=} delay
     */
    schedule(type, delay = 50) {
        for (const key of type ? [type] : this.#sheets.keys()) {
            if (!this.#scheduled.has(key)) {
                this.#scheduled.set(key, setTimeout(() => {
                    this.#scheduled.delete(key);
                    this.#update(key);
                }, delay));
            }
        }
    }

    /**
     * Updates right away.
     *
     * @param {string} type
     */
    async flush(type) {
        clearTimeout(this.#scheduled.get(type));
        this.#scheduled.delete(type);
        await this.#update(type);
    }

    /** @param {string} type */
    async #update(type) {
        const sheet = this.#sheets.get(type);
        if (!sheet) {
            return;
        }
        // Updates are async; a slow, older update must not overwrite a newer one.
        const version = ++sheet.version;
        this.#fontLoader.removeDisallowed();
        const css = this.#store.core.enabled ? await this.#build(sheet.getCharacters()) : "";
        if (version === sheet.version) {
            sheet.element.textContent = css;
            sheet.animated = css.includes("animation: xdc-");
            if (sheet.animated) {
                alignAnimations(document);
            }
        }
    }

    /** @param {(STCharacter?)[]} characters */
    async #build(characters) {
        // The character being edited is usually also in the chat.
        const unique = [...new Map(characters.filter(char => char !== null).map(char => [char.uid, char])).values()];
        const results = await Promise.all(unique.map(char => this.#buildCharacter(char)));
        // Without support for linear(), animations use the fallback of var() instead.
        const variables = CSS.supports("animation-timing-function", "linear(0, 1)")
            ? results.flatMap(result => result ? [...result.variables] : [])
            : [];
        return buildSharedCss(variables) + results.map(result => result?.css ?? "").join("");
    }

    /** @param {STCharacter} stChar */
    #getStyle(stChar) {
        return this.preview?.uid === stChar.uid ? this.preview.style : this.#store.getStyle(stChar);
    }

    /**
     * @param {STCharacter} stChar
     * @returns {Promise<import("../style/resolve.js").ResolvedColors?>} The colors as shown, or `null` if it isn't colored.
     */
    resolveColors(stChar) {
        const { readability } = this.#store.core;
        return resolveColors(this.#getStyle(stChar), {
            getPalette: () => getAvatarPalette(stChar),
            readability: readability.enabled
                ? { ...getTextBackground(stChar), minContrast: readability.minContrast }
                : null,
        });
    }

    /**
     * What the other text of someone is on, as shown.
     *
     * @param {STCharacter} stChar
     * @param {import("../style/resolve.js").ResolvedColors?=} colors If they're known already.
     * @returns {Promise<{ theme: import("../style/theme-colors.js").ThemeColors, background: [number, number, number], onBubble: boolean }>}
     */
    async getOtherTextSurface(stChar, colors) {
        const resolved = colors === undefined ? await this.resolveColors(stChar) : colors;
        const theme = readTheme();
        const onBubble = theme.chatStyle === "bubbles" && this.#getStyle(stChar).targets.bubbles && !!resolved;
        const bubble = resolved?.bubble.toRgb();
        return { theme, background: onBubble && bubble ? [bubble.r, bubble.g, bubble.b] : getMessageBackground(theme, isUser(stChar)), onBubble };
    }

    /** @param {STCharacter} stChar */
    async #buildCharacter(stChar) {
        try {
            const style = this.#getStyle(stChar);
            const escapedUid = CSS.escape(stChar.uid);
            this.#fontLoader.ensure(style.font).catch(error => console.warn("[XDC] Couldn't load a font.", error));
            const fontCss = buildFontCss(escapedUid, style.font);

            const colors = await this.resolveColors(stChar);
            const { theme, background } = await this.getOtherTextSurface(stChar, colors);
            const otherCss = buildOtherTextCss(escapedUid, resolveOtherText(style, { theme, background, minContrast: this.#store.core.readability.minContrast }));
            if (!colors) {
                return { css: otherCss + fontCss, variables: new Map() };
            }
            const { css, variables } = buildCharacterCss({ escapedUid, style, colors, fps: this.#store.core.animation.fps });
            return { css: css + otherCss + fontCss, variables };
        }
        catch (error) {
            // One failing character shouldn't break everyone's styles.
            console.error(`[XDC] Failed to style '${stChar.uid}'.`, error);
            return null;
        }
    }
}

/**
 * Aligns animations to the document's timeline. Otherwise messages added at different times would change on different
 * frames, and together still make the browser redraw at the full frame rate.
 *
 * @param {Document | Element} root
 */
export function alignAnimations(root) {
    const animations = root instanceof Document ? root.getAnimations() : root.getAnimations({ subtree: true });
    for (const animation of animations) {
        if (animation instanceof CSSAnimation && animation.animationName.startsWith("xdc-") && animation.startTime !== 0) {
            animation.startTime = 0;
        }
    }
}

/**
 * Keeps animations aligned when messages change. While streaming, SillyTavern replaces all content of a message with
 * every token, which starts its animations from the beginning. Observers run before the next frame is drawn, unlike
 * `animationstart` events, so the start is never visible.
 *
 * @param {StyleSheets} styleSheets
 */
export function keepAnimationsAligned(styleSheets) {
    const chat = document.getElementById("chat");
    if (chat) {
        new MutationObserver((mutations) => {
            if (!styleSheets.hasAnimations) {
                return;
            }
            const changed = new Set(mutations.filter(mutation => mutation.addedNodes.length > 0).map(mutation => mutation.target));
            for (const target of changed) {
                // Timers and other small parts of a message change constantly too, and aren't animated.
                if (target === chat || (target instanceof Element && target.closest(".mes_text, .name_text"))) {
                    alignAnimations(/** @type {Element} */ (target));
                }
            }
        }).observe(chat, { childList: true, subtree: true });
    }

    // Anything else that starts an animation, like the preview in the editor.
    document.addEventListener("animationstart", (event) => {
        if (event.animationName.startsWith("xdc-") && event.target instanceof Element) {
            alignAnimations(event.target);
        }
    });
}
