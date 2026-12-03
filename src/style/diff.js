import { ColorSource, FontSource, GradientSource, GradientType, OtherTextSource } from "./constants.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, EFFECTS } from "./layers.js";
import { DIALOGUE_COLOR_STOP } from "./stops.js";

/**
 * @typedef {import("./schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./layers.js").Layer} Layer
 */

const onOff = (/** @type {boolean} */ value) => value ? "on" : "off";
const stopColor = (/** @type {string} */ color) => color === DIALOGUE_COLOR_STOP ? "own color" : color;
const listed = (/** @type {string[]} */ items) => items.length > 0 ? items.join(", ") : "nothing";

/** @param {{ source: string, custom: string }} color */
function describeColor({ source, custom }) {
    return { [ColorSource.AVATAR]: "from avatar", [ColorSource.NONE]: "theme colors" }[source] ?? custom;
}

/** @param {Omit<CharacterStyle["gradient"], "text" | "bubbles">} gradient */
function describeGradientColors({ source, hueShift, count, stops }) {
    if (source === GradientSource.CUSTOM) {
        return stops.map(({ color, position }) => `${stopColor(color)} ${Math.round(position)}%`).join(", ");
    }
    return `${count} ${source === GradientSource.AVATAR ? "from avatar" : "with shifted hue"} (${hueShift}°)`;
}

/** @param {{ type: string, angle: number }} gradient */
const describeShape = ({ type, angle }) => type === GradientType.RADIAL ? type : `${type} ${angle}°`;

/** @param {CharacterStyle["font"]} font */
function describeFont({ source, family, fallback }) {
    if (source === FontSource.NONE) {
        return "theme's font";
    }
    return `${family || "none"}${source === FontSource.LOCAL && fallback ? ` (or ${fallback})` : ""}`;
}

/**
 * What can differ, in words.
 *
 * @type {[string, (style: CharacterStyle) => string][]}
 */
const FIELDS = [
    ["Color", style => describeColor(style.color)],
    ["Colored", ({ targets }) => listed(["dialogue", "names", "narration"].filter(key => targets[/** @type {"names"} */ (key)]))],
    ["Narration tint", style => `${style.narrationStrength}%`],
    ["Other text", ({ otherText }) => otherText.source === OtherTextSource.CUSTOM ? otherText.custom : "theme's colors"],
    ["Keep other text readable", style => onOff(style.otherText.readable)],
    ["Font", style => describeFont(style.font)],
    ["Font size", style => `${style.font.size}%`],
    ["Font used for", ({ font }) => listed(["dialogue", "names", "other"].filter(key => font.targets[/** @type {"names"} */ (key)]))],
    ["Gradient", style => onOff(style.gradient.text)],
    ["Gradient colors", style => describeGradientColors(style.gradient)],
    ["Gradient shape", style => describeShape(style.gradient)],
    ["Color bands", style => onOff(style.gradient.banded)],
    ["Bubbles", style => onOff(style.targets.bubbles)],
    ["Bubble lightness", style => `${Math.round(style.bubbleLightness * 100)}%`],
    ["Gradient on bubbles", style => onOff(style.gradient.bubbles)],
    ["Separate bubbles", style => onOff(style.bubble.separate)],
    ["Bubble color", style => describeColor(style.bubble.color)],
    ["Bubble gradient", style => onOff(style.bubble.gradient.enabled)],
    ["Bubble gradient colors", style => describeGradientColors(style.bubble.gradient)],
    ["Bubble gradient shape", style => describeShape(style.bubble.gradient)],
    ["Bubble color bands", style => onOff(style.bubble.gradient.banded)],
];

/** @type {[string, Record<string, import("./layers.js").LayerDefinition>, (style: CharacterStyle) => Layer[]][]} */
const LAYER_LISTS = [
    ["animation", ANIMATIONS, style => style.animations],
    ["effect", EFFECTS, style => style.effects],
    ["bubble animation", BUBBLE_ANIMATIONS, style => style.bubble.animations],
    ["bubble effect", BUBBLE_EFFECTS, style => style.bubble.effects],
];

/**
 * @param {import("./layers.js").LayerParam} param
 * @param {any} value
 */
function describeParam(param, value) {
    switch (param.kind) {
        case "number": return `${value}${param.unit ?? ""}`;
        case "color": return stopColor(value);
        case "option": return (param.options.find(([option]) => option === value)?.[1] ?? String(value)).toLowerCase();
        default: return onOff(value);
    }
}

/**
 * @param {string} noun
 * @param {Record<string, import("./layers.js").LayerDefinition>} definitions
 * @param {Layer[]} from
 * @param {Layer[]} to
 * @returns {string[]}
 */
function describeLayers(noun, definitions, from, to) {
    const result = [];
    // Types can be used more than once, so they're compared by their place among layers of that type.
    const key = (/** @type {Layer[]} */ layers, /** @type {number} */ i) => `${layers[i].type}#${layers.slice(0, i).filter(({ type }) => type === layers[i].type).length}`;
    const before = new Map(from.map((layer, i) => [key(from, i), layer]));
    const after = new Map(to.map((layer, i) => [key(to, i), layer]));
    for (const [id, layer] of after) {
        const { label, params } = definitions[layer.type];
        const old = before.get(id);
        if (!old) {
            result.push(`Added ${noun}: ${label}`);
            continue;
        }
        if (old.enabled !== layer.enabled) {
            result.push(`${label}: ${onOff(old.enabled)} → ${onOff(layer.enabled)}`);
        }
        for (const [name, param] of Object.entries(params)) {
            if (old[name] !== layer[name]) {
                result.push(`${label}, ${param.label.toLowerCase()}: ${describeParam(param, old[name])} → ${describeParam(param, layer[name])}`);
            }
        }
    }
    for (const [id, layer] of before) {
        if (!after.has(id)) {
            result.push(`Removed ${noun}: ${definitions[layer.type].label}`);
        }
    }
    const common = (/** @type {Map<string, Layer>} */ own, /** @type {Map<string, Layer>} */ other) => [...own.keys()].filter(id => other.has(id)).join();
    if (common(before, after) !== common(after, before)) {
        result.push(`Different order of ${noun}s`);
    }
    return result;
}

/**
 * Says what changes from one style to another, including settings that have no effect at the moment.
 *
 * @param {CharacterStyle} from
 * @param {CharacterStyle} to
 * @returns {string[]}
 */
export function describeDifferences(from, to) {
    return [
        ...FIELDS.flatMap(([label, describe]) => {
            const [before, after] = [describe(from), describe(to)];
            return before === after ? [] : [`${label}: ${before} → ${after}`];
        }),
        ...LAYER_LISTS.flatMap(([noun, definitions, get]) => describeLayers(noun, definitions, get(from), get(to))),
    ];
}
