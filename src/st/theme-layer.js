import { scopeCss } from "../theme/css-model.js";
import { buildThemeCss, fromStTheme } from "../theme/schema.js";
import { getCharacterInfo } from "./character-info.js";
import { getCurrentCharacter, isInGroupChat } from "./events.js";
import { power_user } from "./host.js";
import { notify as notifyThemeChanged } from "./theme.js";

/**
 * @typedef {import("../theme/schema.js").Theme} Theme
 * @typedef {import("../settings/store.js").SettingsStore} SettingsStore
 */

/** The extension's own popups and overlays, which a theme's CSS doesn't apply to. */
export const PROTECTED_CLASS = "dc-protected";

/** Whether CSS can be kept from applying to parts of the page. Without it, a theme's CSS applies everywhere. */
const CAN_SCOPE = typeof CSSScopeRule !== "undefined";

/**
 * The extension's own popups stay usable whatever a theme or the Custom CSS does to popups, like
 * `aspect-ratio: 2 / 1 !important` on wide ones, or colors that make text unreadable. After both, and more specific,
 * so it wins.
 */
const KEEP_USABLE_CSS = `dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup {
    width: min(720px, 96vw) !important;
    height: auto !important;
    max-height: calc(100dvh - 2em) !important;
    aspect-ratio: auto !important;
}

/* Docked at a side of the page, with the chat beside it. */
dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked {
    position: fixed !important;
    inset: var(--topBarBlockSize, 45px) auto auto auto !important;
    margin: 0 !important;
    width: min(100vw, max(380px, calc((100vw - var(--sheldWidth, 50vw)) / 2))) !important;
    min-width: 0 !important;
    min-height: 0 !important;
    max-width: 100vw !important;
    /* As tall as the space below the top bar. Stretching between top and bottom doesn't work with popups' styles. */
    height: calc(100dvh - var(--topBarBlockSize, 45px)) !important;
    /* Nearly solid, as the chat is right behind it, unblurred. */
    background-color: var(--SmartThemeBlurTintColor) !important;
    background-color: rgb(from var(--SmartThemeBlurTintColor) r g b / 0.96) !important;
    backdrop-filter: blur(12px) !important;
    max-height: none !important;
    border-radius: 0 !important;
    transform: none !important;
    animation: none !important;
    opacity: 1 !important;
}

/* Popovers get a backdrop too, which SillyTavern blurs and darkens: docked, the page is meant to be seen. */
dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked::backdrop {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: transparent !important;
}

dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked[data-dc-dock="right"] {
    right: 0 !important;
}

dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked[data-dc-dock="left"] {
    left: 0 !important;
}

dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked[data-dc-dock="middle"] {
    left: 0 !important;
    right: 0 !important;
    margin-inline: auto !important;
    width: min(720px, 100vw) !important;
}

dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked[data-dc-dock="bottom"] {
    inset: auto 0 0 0 !important;
    width: 100vw !important;
    height: 50dvh !important;
}

dialog.dc-editor-popup.dc-editor-popup.dc-editor-popup.dc-docked .popup-body {
    max-height: none !important;
}

/* Buttons that undo mistakes stay readable whatever the theme's colors are. */
.${PROTECTED_CLASS} .dc-safe-button.dc-safe-button.dc-safe-button,
.${PROTECTED_CLASS}.${PROTECTED_CLASS} .popup-controls .menu_button.menu_button {
    color: rgb(240, 240, 240) !important;
    background-color: rgb(32, 32, 36) !important;
    border: 1px solid rgba(255, 255, 255, 0.4) !important;
    text-shadow: none !important;
    opacity: 1 !important;
    filter: none !important;
    visibility: visible !important;
}

.${PROTECTED_CLASS} .dc-safe-button.dc-safe-button.dc-safe-button.disabled {
    opacity: 0.55 !important;
}`;

/** The body classes SillyTavern sets for its settings, by what turns each on. */
const BODY_CLASSES = /** @type {[string, (theme: Theme) => boolean][]} */ ([
    ["bubblechat", theme => theme.chatStyle === "bubbles"],
    ["documentstyle", theme => theme.chatStyle === "document"],
    ["big-avatars", theme => theme.avatarStyle === "rectangle"],
    ["square-avatars", theme => theme.avatarStyle === "square"],
    ["rounded-avatars", theme => theme.avatarStyle === "rounded"],
    ["noShadows", theme => !theme.shadows],
    ["hideChatAvatars", theme => !theme.chatAvatars],
]);

/**
 * Rules of the global CSS that keep working without it: fonts, which dialogue styles may use too.
 *
 * @param {HTMLStyleElement} element
 */
function collectFontRules(element) {
    /** @type {CSSRule[]} */
    let rules = [];
    try {
        rules = [...(element.sheet?.cssRules ?? [])];
    }
    catch {
        return "";
    }
    // Only imports of font services: anything else would bring back the CSS that's turned off.
    const imports = rules.filter(rule => rule instanceof CSSImportRule && /fonts\.(googleapis|bunny)\.|\/fonts?\//i.test(rule.href));
    const faces = rules.filter(rule => rule instanceof CSSFontFaceRule);
    return [...imports, ...faces].map(rule => rule.cssText).join("\n");
}

/**
 * Shows a character's theme, or a preview, over SillyTavern's own theme. SillyTavern's settings are never changed,
 * so its theme returns whenever the layer is removed, and after a reload.
 */
export class ThemeLayer {
    #store;
    #style = document.createElement("style");
    /** The theme's own CSS, in a sheet of its own so its `@import` lines come first. */
    #css = document.createElement("style");
    #fonts = document.createElement("style");
    /** SillyTavern's Custom CSS, kept off the extension's popups, while it's shown. */
    #global = document.createElement("style");
    /** @type {HTMLStyleElement?} */
    #watched = null;
    #globalObserver = new MutationObserver(() => this.update());
    /** What was shown last: the theme and the global CSS. */
    /** @type {[Theme?, string]?} */
    #shown = null;
    #note;
    /** Under SillyTavern's UI Theme menu, while something else is shown over its theme. */
    #themeNote;
    /** @type {Theme?} */
    #applied = null;
    /**
     * Previews, by who shows them, like an editor. The last one set is shown; `null` shows the global theme.
     *
     * @type {Map<object, Theme?>}
     */
    #previews = new Map();
    /** Shown while comparing, over anything else; `null` shows the global theme. @type {{ theme: Theme? }?} */
    #compare = null;

    /** @param {SettingsStore} store */
    constructor(store) {
        this.#store = store;
        this.#style.id = "xdc-theme-layer";
        this.#css.id = "xdc-theme-css";
        this.#fonts.id = "xdc-theme-fonts";
        this.#global.id = "xdc-global-css";
        // After SillyTavern's style sheets, the Custom CSS included, so the layer wins ties.
        const keepUsable = document.createElement("style");
        keepUsable.id = "xdc-keep-usable";
        keepUsable.textContent = KEEP_USABLE_CSS;
        document.body.append(this.#style, this.#css, keepUsable);
        document.head.append(this.#fonts);

        this.#note = document.createElement("small");
        this.#note.className = "dc-hint dc-css-note";
        this.#note.textContent = "Off while a character's theme or a theme preview is shown. It comes back by itself afterwards.";
        this.#note.hidden = true;
        document.getElementById("CustomCSS-textAreaBlock")?.after(this.#note);

        this.#themeNote = document.createElement("small");
        this.#themeNote.className = "dc-hint dc-hint-warn dc-ui-theme-note";
        this.#themeNote.hidden = true;
        document.getElementById("themes")?.parentElement?.after(this.#themeNote);

        // SillyTavern sets its classes again when its settings change.
        new MutationObserver(() => {
            if (this.#applied) {
                this.#setBodyClasses(this.#applied);
            }
        }).observe(document.body, { attributeFilter: ["class"] });
        store.onThemeChanged(() => this.update());
        store.onCoreChanged(() => this.update());
    }

    /**
     * Shows a theme instead of any character's theme, like while one is edited. Each editor has its own preview; the
     * one set last is shown, and when it ends, the one before it is shown again.
     *
     * @param {object} owner Who shows it.
     * @param {Theme? | undefined} theme `null` shows the global theme; `undefined` ends the preview. Not changed
     * afterwards, as it's kept as it is.
     */
    setPreview(owner, theme) {
        this.#previews.delete(owner);
        if (theme !== undefined) {
            this.#previews.set(owner, theme);
        }
        this.update();
    }

    /** @returns {boolean} Whether a preview is shown. */
    get isPreviewing() {
        return this.#previews.size > 0;
    }

    /**
     * Shows a theme over everything else while it's compared, like how it was before. `null` shows the global
     * theme; `undefined` ends it.
     *
     * @param {Theme? | undefined} theme
     */
    compare(theme) {
        this.#compare = theme === undefined ? null : { theme: theme && structuredClone(theme) };
        this.update();
    }

    /** @returns {Theme?} The theme of the current chat, without a preview. */
    getChatTheme() {
        // Only their own switch: "Color messages" is about dialogue colors.
        if (!this.#store.core.themes.enabled || isInGroupChat()) {
            return null;
        }
        const character = getCurrentCharacter();
        return character ? this.#store.getTheme(character) : null;
    }

    /** Shows the right theme, like after the chat changed. */
    update() {
        const previews = [...this.#previews.values()];
        const theme = this.#compare ? this.#compare.theme : (previews.length > 0 ? previews[previews.length - 1] : this.getChatTheme());
        this.#describeOverride(theme);
        const element = this.#watchGlobalCss();
        const globalCss = element?.textContent ?? "";
        // Previews are new objects when they change, and the same one while they don't; comparing is the fallback.
        const same = (/** @type {Theme?} */ a, /** @type {Theme?} */ b) => a === b || JSON.stringify(a) === JSON.stringify(b);
        if (this.#shown && this.#shown[1] === globalCss && same(this.#shown[0], theme)) {
            return;
        }
        const themeChanged = !same(theme, this.#applied);
        this.#shown = [theme, globalCss];
        this.#applied = theme;
        this.#style.textContent = theme ? buildThemeCss(theme) : "";
        this.#css.textContent = !theme ? "" : (CAN_SCOPE ? scopeCss(theme.css, `.${PROTECTED_CLASS}`) : theme.css);
        this.#setBodyClasses(theme ?? fromStTheme(power_user));
        this.#setGlobalCss(element, globalCss, !theme);
        if (themeChanged) {
            notifyThemeChanged();
        }
    }

    /**
     * Says why picking a UI theme seems to do nothing: the page shows another theme over it.
     *
     * @param {Theme?} theme What's shown.
     */
    #describeOverride(theme) {
        let text = "";
        if (theme && (this.#compare || this.#previews.size > 0)) {
            text = "A theme from the Dialogue Colorizer editor is previewed over this one. It goes away when the changes are saved or undone, or the editor is closed.";
        }
        else if (theme) {
            const character = getCurrentCharacter();
            const name = character ? getCharacterInfo(character).name || character.avatarName : "This character";
            text = `${name}'s own theme is shown over this one while their chat is open. Other chats show the theme picked here. /dc-themes off shows it everywhere.`;
        }
        this.#themeNote.textContent = text;
        this.#themeNote.hidden = !text;
    }

    /**
     * Follows changes of SillyTavern's Custom CSS, which it rewrites whenever it's edited.
     *
     * @returns {HTMLStyleElement?}
     */
    #watchGlobalCss() {
        const element = /** @type {HTMLStyleElement?} */ (document.getElementById("custom-style"));
        if (element && element !== this.#watched) {
            this.#watched = element;
            this.#globalObserver.disconnect();
            this.#globalObserver.observe(element, { childList: true, characterData: true, subtree: true });
        }
        return element;
    }

    /** @param {Theme} theme */
    #setBodyClasses(theme) {
        const { classList } = document.body;
        // Only what differs, as changing classes calls the observer again.
        for (const [name, isOn] of BODY_CLASSES) {
            if (classList.contains(name) !== isOn(theme)) {
                classList.toggle(name, isOn(theme));
            }
        }
    }

    /**
     * A theme doesn't inherit the global CSS. It's turned off rather than removed, so SillyTavern's Custom CSS and its
     * setting stay as they are. When it's shown, a copy that leaves the extension's popups alone is shown instead,
     * where it is, so it's in the same order among the other style sheets.
     *
     * @param {HTMLStyleElement?} element SillyTavern's Custom CSS.
     * @param {string} css Its text.
     * @param {boolean} on
     */
    #setGlobalCss(element, css, on) {
        if (!element) {
            this.#global.textContent = "";
            this.#note.hidden = on;
            return;
        }
        if (CAN_SCOPE) {
            element.media = "not all";
            if (element.nextElementSibling !== this.#global) {
                element.after(this.#global);
            }
            this.#global.textContent = on ? scopeCss(css, `.${PROTECTED_CLASS}`) : "";
        }
        else if (on) {
            element.removeAttribute("media");
        }
        else {
            element.media = "not all";
        }
        this.#fonts.textContent = on ? "" : collectFontRules(element);
        this.#note.hidden = on;
    }
}
