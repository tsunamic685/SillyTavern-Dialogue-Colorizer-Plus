import { sanitizeCore } from "./core.js";
import { migrateV1, V1_SETTINGS_KEY } from "./migrate-v1.js";
import { createDefaultStyle, isDefaultStyle, sanitizeStyle } from "../style/schema.js";
import { sanitizeTheme } from "../theme/schema.js";

export const SETTINGS_KEY = "dialogueColorizerPlus";
const SETTINGS_VERSION = 2;

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {{ type: string, avatarName: string, uid: string }} CharacterRef Anything that identifies a character,
 * like an `STCharacter`.
 * @typedef {{ character: CharacterRef, origin: any }} StyleChange
 */

/** Settings are sent whole on every change, so saved themes are limited. */
export const MAX_SAVED_THEMES = 50;

/**
 * @param {any} name
 * @returns {string} Trimmed and shortened; empty if it isn't a usable name.
 */
export function toSavedThemeName(name) {
    return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
}

/** Holds the core settings, everyone's styles and themes, and the saved themes. */
export class SettingsStore {
    #root;
    #save;
    /** @type {Set<(change: StyleChange) => void>} */
    #listeners = new Set();
    /** @type {Set<() => void>} */
    #coreListeners = new Set();
    /** @type {Set<(character: CharacterRef) => void>} */
    #themeListeners = new Set();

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
            // Personas have no themes.
            themes: {
                character: Object.fromEntries(Object.entries(saved.themes?.character ?? {})
                    .filter(([, theme]) => theme !== null && typeof theme === "object")
                    .map(([avatarName, theme]) => [avatarName, sanitizeTheme(theme)])),
                // Themes kept for later, by name, from the Theme tab. Not SillyTavern's UI themes.
                saved: Object.fromEntries(Object.entries(saved.themes?.saved ?? {})
                    .filter(([name, theme]) => toSavedThemeName(name) === name && theme !== null && typeof theme === "object")
                    .slice(0, MAX_SAVED_THEMES)
                    .map(([name, theme]) => [name, sanitizeTheme(theme)])),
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
     * Keeps styles with their characters when avatar files are renamed, duplicated or deleted.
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
        let moved = false;
        let themeMoved = false;
        // Themes go along with styles.
        for (const records of [this.#stylesOf(type), this.#themesOf(type)]) {
            if (!records || !Object.hasOwn(records, from)) {
                continue;
            }
            themeMoved ||= records === this.#themesOf(type);
            if (to !== null) {
                records[to] = structuredClone(records[from]);
            }
            if (!keep) {
                delete records[from];
            }
            moved = true;
        }
        if (moved) {
            this.#save();
        }
        if (themeMoved) {
            // The open chat may be the renamed character's, which shows its theme by its new name.
            const names = [...(keep ? [] : [from]), ...(to !== null ? [to] : [])];
            for (const avatarName of names) {
                const character = { type, avatarName, uid: `${type}|${avatarName}` };
                for (const listener of [...this.#themeListeners]) {
                    listener(character);
                }
            }
        }
    }

    /**
     * @param {CharacterRef} character
     * @returns {import("../theme/schema.js").Theme?} A copy; `null` if the character has no theme.
     */
    getTheme(character) {
        const themes = this.#themesOf(character.type);
        return themes && Object.hasOwn(themes, character.avatarName) ? structuredClone(themes[character.avatarName]) : null;
    }

    /**
     * @param {CharacterRef} character
     * @param {any} theme `null` removes it.
     */
    setTheme(character, theme) {
        const themes = this.#themesOf(character.type);
        if (!themes) {
            return;
        }
        if (theme) {
            themes[character.avatarName] = sanitizeTheme(theme);
        }
        else {
            delete themes[character.avatarName];
        }
        this.#save();
        for (const listener of [...this.#themeListeners]) {
            listener(character);
        }
    }

    /**
     * @param {(character: CharacterRef) => void} listener
     * @returns {() => void} Stops listening.
     */
    onThemeChanged(listener) {
        this.#themeListeners.add(listener);
        return () => this.#themeListeners.delete(listener);
    }

    /** Changes whenever a saved theme does. */
    savedThemesVersion = 0;
    /** @type {WeakMap<object, string>} */
    #savedJson = new WeakMap();

    /**
     * @param {string} name
     * @param {string} json A theme, as JSON.
     * @returns {boolean} Whether the saved theme of that name is the same.
     */
    isSavedTheme(name, json) {
        const { saved } = this.#root.themes;
        if (!Object.hasOwn(saved, name)) {
            return false;
        }
        let own = this.#savedJson.get(saved[name]);
        if (own === undefined) {
            own = JSON.stringify(saved[name]);
            this.#savedJson.set(saved[name], own);
        }
        return own === json;
    }

    /** @returns {string[]} The names of the saved themes, sorted. */
    listSavedThemes() {
        return Object.keys(this.#root.themes.saved).sort((a, b) => a.localeCompare(b));
    }

    /**
     * @param {string} name
     * @returns {import("../theme/schema.js").Theme?} A copy.
     */
    getSavedTheme(name) {
        const { saved } = this.#root.themes;
        return Object.hasOwn(saved, name) ? structuredClone(saved[name]) : null;
    }

    /**
     * Keeps a theme for later, replacing one with the same name.
     *
     * @param {string} name
     * @param {any} theme `null` deletes it.
     * @returns {boolean} Whether it was done; there's room for {@link MAX_SAVED_THEMES}.
     */
    setSavedTheme(name, theme) {
        const { saved } = this.#root.themes;
        const key = toSavedThemeName(name);
        if (!key) {
            return false;
        }
        if (!theme) {
            delete saved[key];
        }
        else if (Object.hasOwn(saved, key) || Object.keys(saved).length < MAX_SAVED_THEMES) {
            saved[key] = sanitizeTheme(theme);
        }
        else {
            return false;
        }
        this.savedThemesVersion++;
        this.#save();
        return true;
    }

    /**
     * @param {string} type
     * @returns {Record<string, import("../theme/schema.js").Theme>?} `null` for those who can't have themes.
     */
    #themesOf(type) {
        return type === "character" ? this.#root.themes.character : null;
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
