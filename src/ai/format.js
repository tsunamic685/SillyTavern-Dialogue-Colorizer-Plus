import { GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS } from "../style/constants.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, EFFECTS, MAX_LAYERS } from "../style/layers.js";
import { DIALOGUE_COLOR_STOP } from "../style/stops.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("../style/layers.js").LayerDefinition} LayerDefinition
 *
 * @typedef {object} AvailableFonts
 * @property {string[]} local Installed on this device, or imported by the theme.
 * @property {string[]} google Suggestions; empty if Google Fonts are off.
 */

/**
 * The parts of a style in the format the AI uses. Parsing turns this back into a style.
 *
 * @param {CharacterStyle} style
 * @param {string[]} parts
 */
export function toAiFormat(style, parts) {
    const has = (/** @type {string} */ part) => parts.includes(part);
    const { bubbles: gradientBubbles, ...gradient } = style.gradient;
    const { dialogue, names, narration, bubbles } = style.targets;
    return {
        ...(has("colors") ? { color: style.color, targets: { dialogue, names, narration }, narrationStrength: style.narrationStrength } : {}),
        ...(has("font") ? { font: style.font } : {}),
        ...(has("gradient") ? { gradient } : {}),
        ...(has("animation") ? { animations: style.animations.map(({ bubbles: _, ...layer }) => layer) } : {}),
        ...(has("effects") ? { effects: style.effects } : {}),
        ...(has("bubbles") ? {
            bubbles: style.bubble.separate
                ? { show: bubbles, ...style.bubble, lightness: style.bubbleLightness }
                : { show: bubbles, separate: false, lightness: style.bubbleLightness, gradient: { enabled: gradientBubbles } },
        } : {}),
    };
}

/** @param {Record<string, LayerDefinition>} definitions */
function describeLayers(definitions) {
    return Object.entries(definitions).map(([type, { description, params, needsGradient, multiple }]) => {
        const options = Object.entries(params).filter(([key]) => key !== "bubbles").map(([key, param]) => {
            switch (param.kind) {
                case "number":
                    return `"${key}": ${param.min} to ${param.max}${param.unit ?? ""}`;
                case "option":
                    return `"${key}": ${param.options.map(([value]) => `"${value}"`).join(" | ")}`;
                case "boolean":
                    return `"${key}": true | false`;
                default:
                    return `"${key}": "#RRGGBB" | "${DIALOGUE_COLOR_STOP}"`;
            }
        });
        const notes = [needsGradient ? "needs a gradient" : "", multiple ? "can be used more than once" : ""].filter(Boolean).join(", ");
        return `  - {"type": "${type}"${options.length > 0 ? `, ${options.join(", ")}` : ""}}: ${description}${notes ? ` (${notes})` : ""}`;
    }).join("\n");
}

const describeGradient = (/** @type {string} */ flags, /** @type {string} */ own) =>
    `{${flags}, "source": "custom" | "hue" | "avatar", "stops": [{"color": "#RRGGBB" | "${DIALOGUE_COLOR_STOP}", "position": 0 to 100, "opacity": 0 to 100}, ...], `
    + `"hueShift": -180 to 180, "count": ${MIN_GRADIENT_COLORS} to ${MAX_GRADIENT_COLORS}, "type": ${Object.values(GradientType).map(type => `"${type}"`).join(" | ")}, "angle": 0 to 360, "banded": true | false}. `
    + `"stops" are used with "custom"; "hueShift" and "count" with "hue" and "avatar". "${DIALOGUE_COLOR_STOP}" means ${own}. "banded" shows solid bands instead of blending.`;

/**
 * Describes the reply the AI should give. Made from the same definitions as the editor, so it's always complete.
 *
 * @param {string[]} parts
 * @param {AvailableFonts} fonts
 */
export function describeFormat(parts, fonts) {
    /** @type {string[]} */
    const keys = ["\"reason\": one short sentence about your choices."];
    if (parts.includes("colors")) {
        keys.push(
            "\"color\": {\"source\": \"custom\" | \"avatar\" | \"none\", \"custom\": \"#RRGGBB\"}. The color of spoken lines.",
            "\"targets\": {\"dialogue\": true | false, \"names\": true | false, \"narration\": true | false}. What gets that color.",
            "\"narrationStrength\": 0 to 100. How strongly narration is tinted.");
    }
    if (parts.includes("font")) {
        const choices = [
            "\"none\" for the normal font",
            ...(fonts.local.length > 0 ? [`"local" for one of: ${fonts.local.join(", ")}`] : []),
            ...(fonts.google.length > 0 ? [`"google" for any Google font, such as: ${fonts.google.join(", ")}`] : []),
        ];
        keys.push(`"font": {"source": ${["none", ...(fonts.local.length > 0 ? ["local"] : []), ...(fonts.google.length > 0 ? ["google"] : [])].map(source => `"${source}"`).join(" | ")}, "family": "name", "size": 50 to 200, "targets": {"dialogue": true | false, "names": true | false, "other": true | false}}. `
            + `Sources: ${choices.join("; ")}. Don't use other fonts. "size" is in %: handwriting fonts often need 120 or more.`);
    }
    if (parts.includes("gradient")) {
        keys.push(`"gradient": ${describeGradient("\"text\": true | false", "the dialogue color")} "text" turns it on.`);
    }
    if (parts.includes("animation")) {
        keys.push(`"animations": a list of up to ${MAX_LAYERS}, or [] for none. "speed" is seconds per cycle; slow is calmer. Types:\n${describeLayers(ANIMATIONS)}`);
    }
    if (parts.includes("effects")) {
        keys.push(`"effects": a list of up to ${MAX_LAYERS}, stacked in order, or [] for none. Types:\n${describeLayers(EFFECTS)}`);
    }
    if (parts.includes("bubbles")) {
        keys.push("\"bubbles\": the message background. {\"show\": true | false, \"separate\": true | false, \"lightness\": 0 to 1, \"color\": {\"source\": \"custom\" | \"avatar\", \"custom\": \"#RRGGBB\"}, \"gradient\": {...}, \"animations\": [...], \"effects\": [...]}. "
            + "Without \"separate\", bubbles follow the text color with that lightness, and only \"gradient\": {\"enabled\": true | false} applies. With it, they have their own. Text must stay easy to read on them.\n"
            + `  Their gradient: ${describeGradient("\"enabled\": true | false", "the bubble color")}\n  Their animations:\n${describeLayers(BUBBLE_ANIMATIONS)}\n  Their effects:\n${describeLayers(BUBBLE_EFFECTS)}`);
    }
    return `Reply with only one JSON object and no other text. Include only what you change: everything you leave out stays as it is, and a list replaces the whole list. It can have these keys:\n${keys.map(key => `- ${key}`).join("\n")}`;
}
