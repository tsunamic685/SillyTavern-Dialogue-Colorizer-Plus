import { isDefaultStyle, sanitizeStyle, stylesEqual } from "../style/schema.js";
import { sanitizeTheme } from "../theme/schema.js";

const FILE_VERSION = 1;
const MAX_NAME_LENGTH = 80;
const MAX_TEXT_LENGTH = 2000;

export const DEFAULT_KEPT_REVISIONS = 20;
export const MAX_KEPT_REVISIONS = 200;

/** Why a revision was saved automatically. */
export const REVISION_CAUSES = /** @type {Record<string, string>} */ ({
    reset: "Before Reset",
    copy: "Before Copy from",
    undo: "Before Undo changes",
    restore: "Before restoring a revision",
    ai: "Before applying an AI style",
    result: "AI style",
    theme: "Before changing the theme",
});

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./store.js").CharacterRef} CharacterRef
 *
 * @typedef {object} Revision
 * @property {string} id
 * @property {number} time
 * @property {boolean} kept Saved by hand, or kept by the user. Never removed automatically.
 * @property {string} cause One of {@link REVISION_CAUSES}; empty if saved by hand.
 * @property {string} name
 * @property {string} note
 * @property {string} request What the AI was asked for.
 * @property {string} model The AI's model.
 * @property {CharacterStyle} style
 * @property {import("../theme/schema.js").Theme?=} theme The character's saved theme; `null` if it had none, missing if
 * that wasn't recorded (revisions from before themes).
 *
 * @typedef {object} RevisionFiles Where revisions are stored. Everything throws if it fails.
 * @property {(name: string) => Promise<string?>} read `null` only if there's no such file.
 * @property {(name: string, text: string) => Promise<void>} write
 * @property {(name: string) => Promise<void>} remove It's fine if there's no such file.
 * @property {(names: string[]) => Promise<Set<string>>} findExisting
 */

/**
 * @param {string} text
 * @param {number} seed
 */
export function hash(text, seed) {
    // cyrb53. Not `crypto.subtle`, which is missing when SillyTavern is opened from another device without HTTPS.
    let a = 0xdeadbeef ^ seed;
    let b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        a = Math.imul(a ^ code, 2654435761);
        b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
}

/**
 * Avatar names can have characters that aren't allowed in file names.
 *
 * @param {{ type: string, avatarName: string }} character
 */
export function getRevisionFileName({ type, avatarName }) {
    return `dialogue-colorizer_${type}_${hash(avatarName, 1)}${hash(avatarName, 2)}.json`;
}

/**
 * @param {any} value
 * @param {number} length
 */
const toText = (value, length) => typeof value === "string" ? value.trim().slice(0, length) : "";

/** @returns {string} */
function createId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * @param {any} raw
 * @returns {Revision?}
 */
export function sanitizeRevision(raw) {
    if (raw === null || typeof raw !== "object" || raw.style === null || typeof raw.style !== "object") {
        return null;
    }
    const cause = typeof raw.cause === "string" && Object.hasOwn(REVISION_CAUSES, raw.cause) ? raw.cause : "";
    return {
        id: toText(raw.id, 40) || createId(),
        time: Number.isFinite(raw.time) ? raw.time : 0,
        // Never remove what can't be recognized.
        kept: raw.kept === true || cause === "",
        cause,
        name: toText(raw.name, MAX_NAME_LENGTH),
        note: toText(raw.note, MAX_TEXT_LENGTH),
        request: toText(raw.request, MAX_TEXT_LENGTH),
        model: toText(raw.model, MAX_NAME_LENGTH),
        style: sanitizeStyle(raw.style),
        ...(typeof raw.theme === "object" ? { theme: raw.theme && sanitizeTheme(raw.theme) } : {}),
    };
}

/**
 * @param {Revision} a
 * @param {Revision} b
 */
const sameContent = (a, b) => stylesEqual(a.style, b.style) && JSON.stringify(a.theme ?? null) === JSON.stringify(b.theme ?? null);

/**
 * Removes the oldest automatic revisions.
 *
 * @param {Revision[]} revisions Newest first.
 * @param {number} limit
 */
export function pruneRevisions(revisions, limit) {
    let automatic = 0;
    return revisions.filter(({ kept }) => kept || ++automatic <= limit);
}

/** Earlier states of everyone's styles. Each character has a file, only loaded when it's needed. */
export class RevisionStore {
    #files;
    #getLimit;
    /** Changes to one file have to wait for each other. @type {Map<string, Promise<any>>} */
    #queues = new Map();

    /**
     * @param {RevisionFiles} files
     * @param {() => number} getLimit How many automatic revisions each character keeps; 0 saves none.
     */
    constructor(files, getLimit) {
        this.#files = files;
        this.#getLimit = getLimit;
    }

    get isAutomatic() {
        return this.#getLimit() > 0;
    }

    /**
     * @param {CharacterRef} character
     * @returns {Promise<Revision[]>} Newest first.
     */
    list(character) {
        return this.#enqueue(character, () => this.#load(character));
    }

    /**
     * @param {CharacterRef} character
     * @param {Partial<Revision> & { style: CharacterStyle }} revision
     * @returns {Promise<Revision>}
     */
    async add(character, revision) {
        const added = /** @type {Revision} */ (sanitizeRevision({ time: Date.now(), ...revision }));
        await this.#update(character, revisions => [added, ...revisions].sort((a, b) => b.time - a.time));
        return added;
    }

    /**
     * Saves a style, and the theme if given, before they're replaced. Does nothing if there's nothing to lose.
     *
     * @param {CharacterRef} character
     * @param {CharacterStyle} style
     * @param {{ cause: string, name?: string, request?: string, model?: string, theme?: import("../theme/schema.js").Theme? }} details
     */
    async addAutomatic(character, style, details) {
        if (!this.isAutomatic || (isDefaultStyle(style) && !details.theme)) {
            return;
        }
        const added = /** @type {Revision} */ (sanitizeRevision({ time: Date.now(), ...details, style }));
        await this.#update(character, revisions => revisions.length > 0 && sameContent(revisions[0], added)
            ? revisions
            : [added, ...revisions]);
    }

    /**
     * @param {CharacterRef} character
     * @param {string} id
     * @param {{ kept?: boolean, name?: string, note?: string }} changes
     */
    edit(character, id, changes) {
        return this.#update(character, revisions => revisions.map(revision => revision.id === id
            ? /** @type {Revision} */ (sanitizeRevision({ ...revision, ...changes }))
            : revision));
    }

    /**
     * @param {CharacterRef} character
     * @param {string} id
     */
    remove(character, id) {
        return this.#update(character, revisions => revisions.filter(revision => revision.id !== id));
    }

    /**
     * Keeps revisions with their characters.
     *
     * @param {string} type
     * @param {string} from
     * @param {string?} to `null` removes them.
     * @param {boolean=} keep Keep the original (for duplicates).
     */
    async move(type, from, to, keep = false) {
        if (!from || from === to) {
            return;
        }
        const source = { type, avatarName: from, uid: `${type}|${from}` };
        if (to === null) {
            await this.#enqueue(source, () => this.#files.remove(getRevisionFileName(source)));
            return;
        }
        const revisions = await this.list(source);
        if (revisions.length === 0) {
            return;
        }
        // Something may already be there, e.g. left over from a character with that name.
        await this.#update({ type, avatarName: to, uid: `${type}|${to}` }, () => revisions);
        if (!keep) {
            await this.#enqueue(source, () => this.#files.remove(getRevisionFileName(source)));
        }
    }

    /**
     * @template {CharacterRef} T
     * @param {T[]} characters
     * @returns {Promise<T[]>} Those that have revisions.
     */
    async findWithRevisions(characters) {
        const existing = await this.#files.findExisting(characters.map(getRevisionFileName));
        return characters.filter(character => existing.has(getRevisionFileName(character)));
    }

    /**
     * @param {CharacterRef} character
     * @returns {Promise<Revision[]>}
     */
    async #load(character) {
        const text = await this.#files.read(getRevisionFileName(character));
        if (text === null) {
            return [];
        }
        // A damaged file throws, so it isn't overwritten.
        const { revisions } = JSON.parse(text);
        if (!Array.isArray(revisions)) {
            throw new Error("The file with the revisions is damaged.");
        }
        return revisions.map(sanitizeRevision).filter(revision => revision !== null);
    }

    /**
     * @param {CharacterRef} character
     * @param {(revisions: Revision[]) => Revision[]} update
     */
    #update(character, update) {
        return this.#enqueue(character, async () => {
            // Always from the file, as it may have been changed on another device.
            const before = await this.#load(character);
            const after = update(before);
            if (after === before) {
                return;
            }
            const name = getRevisionFileName(character);
            // Without automatic revisions, the ones that exist stay.
            const revisions = this.isAutomatic ? pruneRevisions(after, this.#getLimit()) : after;
            if (revisions.length === 0) {
                await this.#files.remove(name);
                return;
            }
            const { type, avatarName } = character;
            await this.#files.write(name, JSON.stringify({ version: FILE_VERSION, type, avatarName, revisions }));
        });
    }

    /**
     * @template T
     * @param {{ type: string, avatarName: string }} character
     * @param {() => Promise<T>} action
     * @returns {Promise<T>}
     */
    #enqueue(character, action) {
        const name = getRevisionFileName(character);
        const result = (this.#queues.get(name) ?? Promise.resolve()).then(action);
        // Failures don't stop what comes after.
        this.#queues.set(name, result.catch(() => { }));
        return result;
    }
}
