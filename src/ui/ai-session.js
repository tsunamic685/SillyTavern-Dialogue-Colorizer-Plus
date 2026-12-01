import { stylesEqual } from "../style/schema.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 *
 * @typedef {object} StyleVersion
 * @property {CharacterStyle} style
 * @property {string} request What was asked for; empty for the style before the AI.
 * @property {string} reason
 * @property {string[]} ignored
 * @property {string[]} adjusted
 * @property {string[]} unreadable
 * @property {CharacterStyle=} base What it was made from.
 * @property {import("../ai/request.js").SentRequest[]} sent
 */

/** The versions an AI made while the editor is open, and which of them is shown. */
export class AiSession {
    /** @type {StyleVersion[]} */
    versions = [];
    index = 0;

    /** @param {CharacterStyle} applied The saved style. */
    constructor(applied) {
        this.applied = structuredClone(applied);
    }

    /** @returns {StyleVersion?} */
    get current() {
        return this.versions[this.index] ?? null;
    }

    /** Whether a version is shown that isn't saved. */
    get isPending() {
        return this.current !== null && !stylesEqual(this.current.style, this.applied);
    }

    /**
     * Adds a version after the shown one. Like in other editors, versions after that are dropped.
     *
     * @param {StyleVersion} version
     * @param {CharacterStyle} before The style it was made from.
     */
    add(version, before) {
        if (this.versions.length === 0) {
            this.versions.push({ style: structuredClone(before), request: "", reason: "", ignored: [], adjusted: [], unreadable: [], sent: [] });
            this.index = 0;
        }
        this.versions.length = this.index + 1;
        this.versions.push(structuredClone(version));
        this.index = this.versions.length - 1;
    }

    /** @param {number} offset */
    step(offset) {
        this.index = Math.min(this.versions.length - 1, Math.max(0, this.index + offset));
    }

    /**
     * Changes made by hand while a version is shown belong to it.
     *
     * @param {CharacterStyle} style
     */
    tweak(style) {
        if (this.current) {
            this.current.style = structuredClone(style);
        }
    }

    /** @param {CharacterStyle} style */
    apply(style) {
        this.applied = structuredClone(style);
    }

    discard() {
        this.versions = [];
        this.index = 0;
    }
}
