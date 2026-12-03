import { sanitizeCore } from "./core.js";
import { migrateV1, V1_SETTINGS_KEY } from "./migrate-v1.js";
import { createDefaultStyle, isDefaultStyle, sanitizeStyle } from "../style/schema.js";

export const SETTINGS_KEY = "dialogueColorizerPlus";
const SETTINGS_VERSION = 2;

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {{ type: string, avatarName: string, uid: string }} CharacterRef Anything that identifies a character,
 * like an `STCharacter`.
 * @typedef {{ character: CharacterRef, origin: any }} StyleChange
 */

/**
 * @param {any} raw
 * @returns {Record<string, any>} Hashes of themes in files, or themes of older versions, which are moved to files.
 */
function loadThemeIndex(raw) {
    return Object.fromEntries(Object.entries(raw !== null && typeof raw === "object" ? raw : {})
        .filter(([, value]) => typeof value === "string" || (value !== null && typeof value === "object")));
}

/** Holds the core settings, everyone's styles, and the index of the themes, which are in files of their own. */
export class SettingsStore {
    #root;
    #save;
    /** @type {Set<(change: StyleChange) => void>} */
    #listeners = new Set();
    /** @type {Set<() => void>} */
    #coreListeners = new Set();

    /** How many styles were copied from version 1 by this instance. */
    migratedCount = 0;

    /**
     * @param {Record<string, any>} allSettings All extensions' settings; this extension's are created if needed.
     * @param {() => void} save
     */
    constructor(allSettings, save) {
        this.#save = save;
        let saved = allSettings[SETTINGS_KEY];
        const isNew = !saved || typeof saved !== "object";
        if (isNew) {
            saved = allSettings[V1_SETTINGS_KEY] ? migrateV1(allSettings[V1_SETTINGS_KEY]) : {};
        }

        const loadStyles = (/** @type {any} */ styles) => Object.fromEntries(
            Object.entries(styles ?? {}).map(([avatarName, style]) => [avatarName, sanitizeStyle(style)]));
        this.#root = {
            version: SETTINGS_VERSION,
            core: sanitizeCore(saved.core),
            styles: { character: loadStyles(saved.styles?.character), persona: loadStyles(saved.styles?.persona) },
            // Which themes there are, by a hash of what's in their files. Older versions kept the themes here.
            // Personas have no themes.
            themes: {
                character: loadThemeIndex(saved.themes?.character),
                saved: loadThemeIndex(saved.themes?.saved),
            },
        };
        allSettings[SETTINGS_KEY] = this.#root;

        if (isNew) {
            const { character, persona } = this.#root.styles;
            this.migratedCount = Object.keys(character).length + Object.keys(persona).length;
            save();
        }
    }

    get core() {
        return this.#root.core;
    }

    /** Call after changing {@link core}. */
    saveCore() {
        this.#save();
        for (const listener of [...this.#coreListeners]) {
            listener();
        }
    }

    /** @param {() => void} listener */
    onCoreChanged(listener) {
        this.#coreListeners.add(listener);
        return () => this.#coreListeners.delete(listener);
    }

    /**
     * @param {string} type
     * @returns {Record<string, CharacterStyle>}
     */
    #stylesOf(type) {
        return this.#root.styles[/** @type {"character" | "persona"} */ (type)] ?? {};
    }

    /** @param {CharacterRef} character */
    hasStyle(character) {
        return Object.hasOwn(this.#stylesOf(character.type), character.avatarName);
    }

    /**
     * @param {CharacterRef} character
     * @returns {CharacterStyle} A copy; the default style if the character was never edited.
     */
    getStyle(character) {
        return this.hasStyle(character)
            ? structuredClone(this.#stylesOf(character.type)[character.avatarName])
            : createDefaultStyle();
    }

    /**
     * @param {CharacterRef} character
     * @param {any} style The default style removes the character's entry.
     * @param {any=} origin Passed on to listeners, so they can ignore their own changes.
     */
    setStyle(character, style, origin = null) {
        const sanitized = sanitizeStyle(style);
        if (isDefaultStyle(sanitized)) {
            delete this.#stylesOf(character.type)[character.avatarName];
        }
        else {
            this.#stylesOf(character.type)[character.avatarName] = sanitized;
        }
        this.#changed(character, origin);
    }

    /**
     * @param {CharacterRef} character
     * @param {(style: CharacterStyle) => void} update Changes the style in place.
     * @param {any=} origin
     */
    updateStyle(character, update, origin = null) {
        const style = this.getStyle(character);
        update(style);
        this.setStyle(character, style, origin);
    }

    /**
     * Keeps styles with their characters when avatar files are renamed, duplicated or deleted. Themes and revisions
     * have their own stores.
     *
     * @param {string} type
     * @param {string} from
     * @param {string?} to `null` removes the style.
     * @param {boolean=} keep Keep the original (for duplicates).
     */
    moveStyle(type, from, to, keep = false) {
        if (from === to) {
            return;
        }
        const styles = this.#stylesOf(type);
        if (!Object.hasOwn(styles, from)) {
            return;
        }
        if (to !== null) {
            styles[to] = structuredClone(styles[from]);
        }
        if (!keep) {
            delete styles[from];
        }
        this.#save();
    }

    /**
     * The index of the themes, changed by the {@link import("./themes.js").ThemeStore}. Call {@link save} after changing it.
     *
     * @returns {{ character: Record<string, any>, saved: Record<string, any> }}
     */
    get themeIndex() {
        return this.#root.themes;
    }

    save() {
        this.#save();
    }

    /** @returns {{ type: string, avatarName: string }[]} Everyone with a style of their own. */
    listStyled() {
        return ["character", "persona"].flatMap(type => Object.keys(this.#stylesOf(type)).map(avatarName => ({ type, avatarName })));
    }

    /**
     * @param {(change: StyleChange) => void} listener
     * @returns {() => void} Stops listening.
     */
    onStyleChanged(listener) {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /**
     * @param {CharacterRef} character
     * @param {any} origin
     */
    #changed(character, origin) {
        this.#save();
        for (const listener of [...this.#listeners]) {
            listener({ character, origin });
        }
    }
}
