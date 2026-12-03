import { hash } from "./revisions.js";
import { sanitizeTheme } from "../theme/schema.js";

/**
 * @typedef {import("../theme/schema.js").Theme} Theme
 * @typedef {import("./revisions.js").RevisionFiles} ThemeFiles Where themes are stored, like revisions.
 * @typedef {import("./store.js").SettingsStore} SettingsStore
 * @typedef {{ type: string, avatarName: string, uid: string }} CharacterRef
 */

/** There's room for this many saved themes, so the list stays usable. */
export const MAX_SAVED_THEMES = 50;
const FILE_VERSION = 1;

/**
 * @param {any} name
 * @returns {string} Trimmed and shortened; empty if it isn't a usable name.
 */
export function toSavedThemeName(name) {
    return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
}

/**
 * @param {Theme} theme A sanitized theme.
 * @returns {string} Tells themes apart without reading them.
 */
export const hashTheme = (theme) => {
    const text = JSON.stringify(theme);
    return `${hash(text, 3)}${hash(text, 4)}`;
};

/** @param {{ type: string, avatarName: string }} character */
const getCharacterFileName = ({ type, avatarName }) => `dialogue-colorizer_theme_${type}_${hash(avatarName, 1)}${hash(avatarName, 2)}.json`;

/** @param {string} name */
const getSavedFileName = (name) => `dialogue-colorizer_saved-theme_${hash(name, 1)}${hash(name, 2)}.json`;

/**
 * Characters' themes and saved themes. Each is a file of its own, as SillyTavern sends all extension settings on
 * every change, and themes can be long. The settings only say which there are, with a hash of each.
 *
 * Characters' themes are read when SillyTavern starts, and kept, so the page can switch to them at once. Saved themes
 * are only read when they're used.
 */
export class ThemeStore {
    #files;
    #settings;
    #onError;
    /** By avatar name. @type {Map<string, Theme>} */
    #characters = new Map();
    /** Saved themes that were read or written. @type {Map<string, Theme>} */
    #saved = new Map();
    /** @type {Set<(character: CharacterRef) => void>} */
    #listeners = new Set();
    /** Writes to one file wait for each other. @type {Map<string, Promise<any>>} */
    #queues = new Map();

    /** Changes whenever a saved theme does. */
    savedThemesVersion = 0;

    /**
     * @param {ThemeFiles} files
     * @param {SettingsStore} settings
     * @param {(error: any) => void} onError When a file couldn't be written; what's shown stays as it was set.
     */
    constructor(files, settings, onError) {
        this.#files = files;
        this.#settings = settings;
        this.#onError = onError;
    }

    get #index() {
        return this.#settings.themeIndex;
    }

    /**
     * Reads the characters' themes, and moves themes that older versions kept in the settings to files.
     *
     * @returns {Promise<void>}
     */
    async load() {
        const { character, saved } = this.#index;
        let moved = false;
        for (const [records, getName] of /** @type {const} */ ([[character, getCharacterFileName], [saved, getSavedFileName]])) {
            for (const [key, value] of Object.entries(records)) {
                if (typeof value === "object") {
                    const theme = sanitizeTheme(value);
                    // Shown even if its file can't be written yet; it's tried again next time.
                    (records === character ? this.#characters : this.#saved).set(key, theme);
                    const name = records === character ? getName({ type: "character", avatarName: key }) : getName(key);
                    try {
                        await this.#write(name, { version: FILE_VERSION, name: key, theme });
                        records[key] = hashTheme(theme);
                        moved = true;
                    }
                    catch {
                        // Reported already.
                    }
                }
            }
        }
        if (moved) {
            this.#settings.save();
        }
        await Promise.all(Object.keys(character).filter(avatarName => !this.#characters.has(avatarName)).map(async avatarName => {
            const ref = { type: "character", avatarName, uid: `character|${avatarName}` };
            try {
                const theme = await this.#read(getCharacterFileName(ref));
                if (theme) {
                    this.#characters.set(avatarName, theme);
                    this.#notify(ref);
                }
                else {
                    console.warn(`[XDC] The theme of ${avatarName} is missing.`);
                }
            }
            catch (error) {
                console.error(`[XDC] The theme of ${avatarName} couldn't be read.`, error);
                this.#onError(error);
            }
        }));
    }

    /**
     * @param {CharacterRef} character
     * @returns {Theme?} A copy; `null` if the character has no theme.
     */
    getTheme(character) {
        const theme = character.type === "character" ? this.#characters.get(character.avatarName) : undefined;
        return theme ? structuredClone(theme) : null;
    }

    /**
     * Shown at once; the file is written meanwhile.
     *
     * @param {CharacterRef} character
     * @param {any} theme `null` removes it.
     * @returns {Promise<void>} When the file is written. Failures are reported, not thrown.
     */
    setTheme(character, theme) {
        // Personas have no themes.
        if (character.type !== "character") {
            return Promise.resolve();
        }
        const { avatarName } = character;
        const name = getCharacterFileName(character);
        let written;
        if (theme) {
            const sanitized = sanitizeTheme(theme);
            this.#characters.set(avatarName, sanitized);
            this.#index.character[avatarName] = hashTheme(sanitized);
            written = this.#write(name, { version: FILE_VERSION, name: avatarName, theme: sanitized });
        }
        else {
            this.#characters.delete(avatarName);
            delete this.#index.character[avatarName];
            written = this.#remove(name);
        }
        this.#settings.save();
        this.#notify(character);
        return written.catch(() => { });
    }

    /**
     * @param {(character: CharacterRef) => void} listener
     * @returns {() => void} Stops listening.
     */
    onThemeChanged(listener) {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /**
     * Keeps themes with their characters when avatar files are renamed, duplicated or deleted.
     *
     * @param {string} type
     * @param {string} from
     * @param {string?} to `null` removes the theme.
     * @param {boolean=} keep Keep the original (for duplicates).
     * @returns {Promise<void>}
     */
    async move(type, from, to, keep = false) {
        const ref = (/** @type {string} */ avatarName) => ({ type, avatarName, uid: `${type}|${avatarName}` });
        const theme = type === "character" && from && from !== to ? this.getTheme(ref(from)) : null;
        if (!theme) {
            return;
        }
        const done = [];
        if (to !== null) {
            done.push(this.setTheme(ref(to), theme));
        }
        if (!keep) {
            done.push(this.setTheme(ref(from), null));
        }
        await Promise.all(done);
    }

    /** @returns {string[]} The names of the saved themes, sorted. */
    listSavedThemes() {
        return Object.keys(this.#index.saved).sort((a, b) => a.localeCompare(b));
    }

    /**
     * @param {string} name
     * @param {Theme} theme
     * @returns {boolean} Whether the saved theme of that name is the same, without reading it.
     */
    isSavedTheme(name, theme) {
        return Object.hasOwn(this.#index.saved, name) && this.#index.saved[name] === hashTheme(theme);
    }

    /**
     * @param {string} name
     * @returns {Promise<Theme?>} A copy; `null` if there's none.
     */
    async getSavedTheme(name) {
        if (!Object.hasOwn(this.#index.saved, name)) {
            return null;
        }
        let theme = this.#saved.get(name);
        if (!theme) {
            theme = await this.#read(getSavedFileName(name)) ?? undefined;
            if (!theme) {
                return null;
            }
            this.#saved.set(name, theme);
        }
        return structuredClone(theme);
    }

    /**
     * Keeps a theme for later, replacing one with the same name.
     *
     * @param {string} name
     * @param {any} theme `null` deletes it.
     * @returns {Promise<boolean>} Whether it was done; there's room for {@link MAX_SAVED_THEMES}.
     */
    async setSavedTheme(name, theme) {
        const { saved } = this.#index;
        const key = toSavedThemeName(name);
        if (!key || (theme && !Object.hasOwn(saved, key) && Object.keys(saved).length >= MAX_SAVED_THEMES)) {
            return false;
        }
        const file = getSavedFileName(key);
        if (theme) {
            const sanitized = sanitizeTheme(theme);
            // Written first: the index mustn't list a theme that isn't there. Failures are reported, and thrown.
            await this.#write(file, { version: FILE_VERSION, name: key, theme: sanitized });
            this.#saved.set(key, sanitized);
            saved[key] = hashTheme(sanitized);
        }
        else {
            this.#saved.delete(key);
            delete saved[key];
            await this.#remove(file);
        }
        this.savedThemesVersion++;
        this.#settings.save();
        return true;
    }

    /** @param {CharacterRef} character */
    #notify(character) {
        for (const listener of [...this.#listeners]) {
            listener(character);
        }
    }

    /**
     * @param {string} name
     * @returns {Promise<Theme?>}
     */
    async #read(name) {
        const text = await this.#enqueue(name, () => this.#files.read(name));
        if (text === null) {
            return null;
        }
        const { theme } = JSON.parse(text);
        if (theme === null || typeof theme !== "object") {
            throw new Error(`The theme file ${name} is damaged.`);
        }
        return sanitizeTheme(theme);
    }

    /**
     * @param {string} name
     * @param {object} content
     */
    #write(name, content) {
        const text = JSON.stringify(content);
        return this.#enqueue(name, () => this.#files.write(name, text)).catch(error => {
            console.error(`[XDC] ${name} couldn't be written.`, error);
            this.#onError(error);
            throw error;
        });
    }

    /** @param {string} name */
    #remove(name) {
        return this.#enqueue(name, () => this.#files.remove(name)).catch(error => {
            console.error(`[XDC] ${name} couldn't be deleted.`, error);
            this.#onError(error);
            throw error;
        });
    }

    /**
     * @template T
     * @param {string} name
     * @param {() => Promise<T>} action
     * @returns {Promise<T>}
     */
    #enqueue(name, action) {
        const result = (this.#queues.get(name) ?? Promise.resolve()).then(action);
        this.#queues.set(name, result.catch(() => { }));
        return result;
    }
}
