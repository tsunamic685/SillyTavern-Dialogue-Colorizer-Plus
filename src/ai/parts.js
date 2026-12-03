import { sanitizeStyle } from "../style/schema.js";

/** @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle */

/** What the AI can be allowed to change. */
export const AI_PARTS = /** @type {Record<string, string>} */ ({
    colors: "Colors", font: "Font", gradient: "Gradient", animation: "Animation", effects: "Effects", bubbles: "Bubbles",
});

/** How much the AI is asked to change. Only an instruction, unlike the parts. */
export const AI_STRENGTHS = /** @type {Record<string, { label: string, instruction: string }>} */ ({
    auto: { label: "Let the AI decide", instruction: "" },
    subtle: { label: "Subtle", instruction: "Make only subtle, restrained changes. Keep most of the current style." },
    moderate: { label: "Moderate", instruction: "Make clearly noticeable changes, without overdoing it." },
    bold: { label: "Bold", instruction: "Be bold: make striking, expressive changes." },
});

/**
 * Takes over only some parts of a style, whatever else is different.
 *
 * @param {CharacterStyle} base
 * @param {CharacterStyle} candidate
 * @param {string[]} parts Keys of {@link AI_PARTS}.
 * @returns {CharacterStyle}
 */
export function takeParts(base, candidate, parts) {
    const has = (/** @type {string} */ part) => parts.includes(part);
    const from = (/** @type {string} */ part) => has(part) ? candidate : base;
    const { bubbles: _, ...gradient } = from("gradient").gradient;
    // Whether an animation also moves bubbles belongs to the bubbles.
    const animations = from("animation").animations.map(layer => {
        if (!("bubbles" in layer)) {
            return layer;
        }
        const sameType = (/** @type {import("../style/layers.js").Layer} */ { type }) => type === layer.type;
        const other = from("bubbles").animations.find(sameType) ?? base.animations.find(sameType);
        return { ...layer, bubbles: other?.bubbles ?? false };
    });
    return sanitizeStyle({
        color: from("colors").color,
        targets: { ...from("colors").targets, bubbles: from("bubbles").targets.bubbles },
        narrationStrength: from("colors").narrationStrength,
        otherText: from("colors").otherText,
        bubbleLightness: from("bubbles").bubbleLightness,
        gradient: { ...gradient, bubbles: from("bubbles").gradient.bubbles },
        animations,
        effects: from("effects").effects,
        bubble: from("bubbles").bubble,
        font: from("font").font,
    });
}
