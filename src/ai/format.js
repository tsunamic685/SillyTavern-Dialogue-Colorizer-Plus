import { GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS, OtherTextSource } from "../style/constants.js";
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

/** What small models are offered. They can still use the rest. */
const SIMPLE_TYPES = ["glow", "shadow", "underline", "bold", "pan", "flow", "shimmer", "pulse"];

/**
 * Without what isn't in use: it costs tokens, and small models copy it.
 *
 * @param {{ source: string, custom: string }} color
 */
const compactColor = ({ source, custom }) => source === "custom" ? { source, custom } : { source };

/**
 * @param {Record<string, any>} gradient
 * @param {string} flag
 */
function compactGradient(gradient, flag) {
    if (!gradient[flag]) {
        return { [flag]: false };
    }
    const { hueShift, count, stops, ...rest } = gradient;
    return gradient.source === "custom" ? { ...rest, stops } : { ...rest, hueShift, count };
}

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
        ...(has("colors") ? {
            color: compactColor(style.color), targets: { dialogue, names, narration }, narrationStrength: style.narrationStrength,
            otherText: { color: style.otherText.source === OtherTextSource.CUSTOM ? style.otherText.custom : "theme", readable: style.otherText.readable },
        } : {}),
        ...(has("font") ? { font: style.font.source === "none" ? { source: "none" } : style.font } : {}),
        ...(has("gradient") ? { gradient: compactGradient(gradient, "text") } : {}),
        ...(has("animation") ? { animations: style.animations.map(({ bubbles: _, ...layer }) => layer) } : {}),
        ...(has("effects") ? { effects: style.effects } : {}),
        ...(has("bubbles") ? {
            bubbles: style.bubble.separate
                ? { show: bubbles, ...style.bubble, color: compactColor(style.bubble.color), gradient: compactGradient(style.bubble.gradient, "enabled"), lightness: style.bubbleLightness }
                : (bubbles ? { show: true, separate: false, lightness: style.bubbleLightness, gradient: { enabled: gradientBubbles } } : { show: false }),
        } : {}),
    };
}

/**
 * The parameters an AI is told about.
 *
 * @param {LayerDefinition} definition
 * @param {boolean} simple
 */
const listParams = ({ params }, simple) => Object.entries(params).filter(([key, param]) => key !== "bubbles" && !(simple && param.advanced));

/**
 * Every effect or animation on a line, as short as possible as it's sent with every request.
 *
 * @param {Record<string, LayerDefinition>} definitions
 * @param {boolean} simple
 */
function describeLayers(definitions, simple) {
    return Object.entries(definitions).filter(([type]) => !simple || SIMPLE_TYPES.includes(type)).map(([type, definition]) => {
        const options = listParams(definition, simple).map(([key, param]) => {
            switch (param.kind) {
                case "number":
                    return `${key} ${param.min}..${param.max}${param.unit ?? ""}`;
                case "option":
                    return `${key} ${param.options.map(([value]) => value).join("/")}`;
                case "boolean":
                    return `${key} true/false`;
                default:
                    return key;
            }
        });
        const notes = [definition.needsGradient ? "needs a gradient" : "", definition.multiple && !simple ? "repeatable" : ""].filter(Boolean);
        return `  ${type}${options.length > 0 ? ` (${options.join(", ")})` : ""}: ${definition.description}${notes.length > 0 ? ` [${notes.join(", ")}]` : ""}`;
    }).join("\n");
}

const COLOR_NOTE = `Colors are "#RRGGBB", or "${DIALOGUE_COLOR_STOP}" for the main color.`;

/**
 * @param {string} flag
 * @param {boolean} simple
 */
const describeGradient = (flag, simple) => simple
    ? `{"${flag}": true|false, "stops": ["${DIALOGUE_COLOR_STOP}", "#RRGGBB", ...], "angle": 0..360}`
    : `{"${flag}": true|false, "source": "custom"|"hue"|"avatar", "stops": [{"color", "position": 0..100, "opacity": 0..100}, ...] (custom), "hueShift": -180..180, "count": ${MIN_GRADIENT_COLORS}..${MAX_GRADIENT_COLORS} (hue, avatar), "type": ${Object.values(GradientType).map(type => `"${type}"`).join("|")}, "angle": 0..360, "banded": true|false (solid bands)}`;

/**
 * The default descriptions of the reply. Made from the same definitions as the editor, so they're always complete.
 *
 * @param {boolean} simple
 * @returns {Record<string, string>} By part, and `intro`.
 */
export function getFormatTexts(simple) {
    return {
        intro: `Reply with only one JSON object. Include only what you change; a list replaces the whole list. ${COLOR_NOTE} Keys:\n"name": a name for the style, 1-4 words.\n"reason": one short sentence.`,
        colors: (simple
            ? "\"color\": {\"source\": \"custom\", \"custom\": \"#RRGGBB\"}, the color of spoken lines.\n\"targets\": {\"dialogue\": true|false, \"names\": true|false, \"narration\": true|false}, what gets it."
            : "\"color\": {\"source\": \"custom\"|\"avatar\"|\"none\", \"custom\"}, the color of spoken lines.\n\"targets\": {\"dialogue\", \"names\", \"narration\"}: true|false, what gets it.\n\"narrationStrength\": 0..100, the tint of narration.")
            + "\n\"otherText\": {\"color\": \"theme\"|\"#RRGGBB\", \"readable\": true|false}, the rest of the text. readable: adjusted to be readable on the bubbles.",
        font: "\"font\": {\"source\": \"none\"|\"local\"|\"google\", \"family\", \"size\": 50..200 (%, handwriting often needs 120+), \"targets\": {\"dialogue\", \"names\", \"other\"}}. Only these: {{fonts}}",
        gradient: `"gradient": ${describeGradient("text", simple)}`,
        animation: `"animations": [{"type", ...options}], up to ${simple ? 2 : MAX_LAYERS}. speed = seconds per cycle. Types:\n${describeLayers(ANIMATIONS, simple)}`,
        effects: `"effects": [{"type", ...options}], up to ${simple ? 2 : MAX_LAYERS}, stacked in order. Types:\n${describeLayers(EFFECTS, simple)}`,
        bubbles: simple
            ? "\"bubbles\": {\"show\": true|false, \"color\": {\"source\": \"custom\", \"custom\": \"#RRGGBB\"}}, the message background. Must contrast with the text."
            : `"bubbles": the message background: {"show", "separate": true|false, "lightness": 0..1, "color", "gradient", "animations", "effects"}. Not separate: follows the text color with that lightness, and only "gradient": {"enabled"} applies. Separate: has its own, where "${DIALOGUE_COLOR_STOP}" is the bubble's color.\n  gradient: ${describeGradient("enabled", simple)}\n  animations:\n${describeLayers(BUBBLE_ANIMATIONS, simple)}\n  effects:\n${describeLayers(BUBBLE_EFFECTS, simple)}`,
    };
}

/**
 * @param {AvailableFonts} fonts
 */
export function describeFonts({ local, google }) {
    return [
        "\"none\" (normal font)",
        ...(local.length > 0 ? [`"local": ${local.join(", ")}`] : []),
        ...(google.length > 0 ? [`"google": any Google font, such as ${google.join(", ")}`] : []),
    ].join("; ");
}

/** Small models copy examples. */
export const EXAMPLE_NAME = "Morning Light";

/**
 * An example of a reply, for the parts that can be changed.
 *
 * @param {string[]} parts
 * @param {string} color
 */
export function createExample(parts, color) {
    return JSON.stringify({
        name: EXAMPLE_NAME,
        reason: "Warm and gentle.",
        ...(parts.includes("colors") ? { color: { source: "custom", custom: color } } : {}),
        ...(parts.includes("gradient") ? { gradient: { text: true, stops: [DIALOGUE_COLOR_STOP, color] } } : {}),
        // Empty, as small models would add the example animation to every style.
        ...(parts.includes("animation") ? { animations: [] } : {}),
        ...(parts.includes("effects") ? { effects: [{ type: "glow", size: 3 }] } : {}),
        ...(parts.includes("font") && parts.length === 1 ? { font: { source: "none" } } : {}),
        ...(parts.includes("bubbles") ? { bubbles: { show: true } } : {}),
    });
}

/**
 * A JSON schema of the reply, for structured output.
 *
 * Everything in it is required: some providers leave out anything optional, like the color itself. So replies have
 * everything that may be changed, not only what is. Ranges aren't in it, as providers limit how complex schemas can be,
 * and values are checked anyway.
 *
 * @param {string[]} parts
 * @param {AvailableFonts} fonts
 * @param {boolean} simple
 */
export function buildJsonSchema(parts, fonts, simple = false) {
    const boolean = { type: "boolean" };
    const string = { type: "string" };
    const number = { type: "number" };
    const choice = (/** @type {string[]} */ values) => ({ type: "string", enum: values });
    const object = (/** @type {Record<string, any>} */ properties) =>
        ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
    const flags = (/** @type {string[]} */ keys) => object(Object.fromEntries(keys.map(key => [key, boolean])));
    const list = (/** @type {any} */ items) => ({ type: "array", items });
    const color = object({ source: choice(simple ? ["custom", "avatar"] : ["custom", "avatar", "none"]), custom: string });
    const gradient = (/** @type {string} */ flag) => object(simple
        ? { [flag]: boolean, stops: list(string), angle: number }
        : {
            [flag]: boolean, source: choice(["custom", "hue", "avatar"]), stops: list(object({ color: string, position: number, opacity: number })),
            hueShift: number, count: number, type: choice(Object.values(GradientType)), angle: number, banded: boolean,
        });
    const layers = (/** @type {Record<string, LayerDefinition>} */ definitions) => list({
        anyOf: Object.entries(definitions).filter(([type]) => !simple || SIMPLE_TYPES.includes(type)).map(([type, definition]) => object({
            type: choice([type]),
            ...Object.fromEntries(listParams(definition, simple).map(([key, param]) => [key, {
                number, color: string, boolean, option: param.kind === "option" ? choice(param.options.map(([value]) => value)) : string,
            }[param.kind]])),
        })),
    });
    const fontSources = ["none", ...(fonts.local.length > 0 ? ["local"] : []), ...(fonts.google.length > 0 ? ["google"] : [])];

    return object({
        name: string,
        reason: string,
        ...(parts.includes("colors") ? {
            color, targets: flags(["dialogue", "names", "narration"]), ...(simple ? {} : { narrationStrength: number }), otherText: object({ color: string, readable: boolean }),
        } : {}),
        ...(parts.includes("font") ? { font: object({ source: choice(fontSources), family: string, size: number, targets: flags(["dialogue", "names", "other"]) }) } : {}),
        ...(parts.includes("gradient") ? { gradient: gradient("text") } : {}),
        ...(parts.includes("animation") ? { animations: layers(ANIMATIONS) } : {}),
        ...(parts.includes("effects") ? { effects: layers(EFFECTS) } : {}),
        ...(parts.includes("bubbles") ? {
            bubbles: simple ? object({ show: boolean, color }) : object({
                show: boolean, separate: boolean, lightness: number, color: object({ source: choice(["custom", "avatar"]), custom: string }), gradient: gradient("enabled"),
                animations: layers(BUBBLE_ANIMATIONS), effects: layers(BUBBLE_EFFECTS),
            }),
        } : {}),
    });
}
