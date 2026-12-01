import { stylesEqual } from "../style/schema.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 *
 * @typedef {object} StyleVersion
 * @property {CharacterStyle} style
 * @property {string} request What was asked for; empty for the style before the AI.
 * @property {string} name
 * @property {string} reason
 * @property {string[]} ignored
 * @property {string[]} adjusted
 * @property {string[]} unreadable
 * @property {CharacterStyle=} base What it was made from.
 * @property {import("../ai/request.js").SentRequest[]} sent
 */

/** The versions an AI made while the editor is open, and which of them or which revision is shown. */
export class AiSession {
    /** @type {StyleVersion[]} */
    versions = [];
    index = 0;

    /** @param {CharacterStyle} applied The saved style. */
    constructor(applied) {
        this.applied = structuredClone(applied);
    }

    /** A revision that's shown instead, with what was shown before. @type {{ id: string, label: string, style: CharacterStyle, base: CharacterStyle }?} */
    revision = null;

    /** @returns {StyleVersion?} */
    get current() {
        return this.versions[this.index] ?? null;
    }

    /** What's shown, if it isn't just the saved style. @returns {{ style: CharacterStyle }?} */
    get shown() {
        return this.revision ?? this.current;
    }

    /** Whether something is shown that isn't saved. */
    get isPending() {
        return this.shown !== null && !stylesEqual(this.shown.style, this.applied);
    }

    /**
     * Adds a version after the shown one. Like in other editors, versions after that are dropped.
     *
     * @param {StyleVersion} version
     * @param {CharacterStyle} before The style it was made from.
     */
    add(version, before) {
        if (this.revision && stylesEqual(before, this.revision.style)) {
            // Earlier versions have nothing to do with what the AI started from.
            this.discard();
        }
        this.revision = null;
        if (this.versions.length === 0) {
            this.versions.push({ style: structuredClone(before), request: "", name: "", reason: "", ignored: [], adjusted: [], unreadable: [], sent: [] });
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
        if (this.shown) {
            this.shown.style = structuredClone(style);
        }
    }

    /** @param {CharacterStyle} style */
    apply(style) {
        this.applied = structuredClone(style);
    }

    discard() {
        this.revision = null;
        this.versions = [];
        this.index = 0;
    }
}
