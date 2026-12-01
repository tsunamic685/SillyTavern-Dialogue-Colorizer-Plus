import { clamp, DIALOGUE_COLOR_STOP, normalizeHex } from "./stops.js";

/** Most layers in one list. */
export const MAX_LAYERS = 8;

/**
 * @typedef {object} NumberParam
 * @property {"number"} kind
 * @property {string} label
 * @property {number} default
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {string=} unit
 *
 * @typedef {object} ColorParam A `#rrggbb` hex color, or `DIALOGUE_COLOR_STOP`.
 * @property {"color"} kind
 * @property {string} label
 * @property {string} default
 *
 * @typedef {object} OptionParam
 * @property {"option"} kind
 * @property {string} label
 * @property {string} default
 * @property {[string, string][]} options value/text pairs
 *
 * @typedef {object} BooleanParam
 * @property {"boolean"} kind
 * @property {string} label
 * @property {boolean} default
 *
 * @typedef {NumberParam | ColorParam | OptionParam | BooleanParam} LayerParam
 *
 * @typedef {object} LayerDefinition
 * @property {string} label
 * @property {string} description
 * @property {boolean=} multiple Can be added more than once.
 * @property {boolean=} heavy Uses noticeably more GPU than the others.
 * @property {boolean=} needsGradient Does nothing without a gradient.
 * @property {Record<string, LayerParam>} params
 *
 * @typedef {{ type: string, enabled: boolean } & Record<string, any>} Layer
 */

/** @returns {NumberParam} */
const number = (label, value, min, max, step, unit = "") => ({ kind: "number", label, default: value, min, max, step, unit });
/** @returns {ColorParam} */
const color = (value = DIALOGUE_COLOR_STOP) => ({ kind: "color", label: "Color", default: value });
const duration = (value = 4, min = 1) => number("Duration", value, min, 20, 0.5, "s");
/** @returns {BooleanParam} */
const bubbles = () => ({ kind: "boolean", label: "Animate bubble gradients too (at half speed)", default: false });

/**
 * Effects that don't move. The editor's controls are made from these definitions, and so is validation.
 *
 * @type {Record<string, LayerDefinition>}
 */
export const EFFECTS = {
    glow: {
        label: "Glow", description: "A soft glow around the text.", multiple: true,
        params: { size: number("Size", 3, 1, 20, 1, "px"), color: color() },
    },
    neon: {
        label: "Neon", description: "Brighter text with a wide glow, like a neon sign.", heavy: true,
        params: { size: number("Size", 8, 2, 20, 1, "px"), color: color() },
    },
    outline: {
        label: "Outline", description: "A line around every letter.", multiple: true, heavy: true,
        params: { size: number("Width", 1, 0.5, 3, 0.5, "px"), color: color("#000000") },
    },
    shadow: {
        label: "Shadow", description: "A shadow next to the text.", multiple: true,
        params: {
            x: number("Right", 1, -10, 10, 1, "px"), y: number("Down", 2, -10, 10, 1, "px"),
            blur: number("Blur", 2, 0, 10, 1, "px"), color: color("#000000"),
        },
    },
    underline: {
        label: "Underline", description: "A line below the text.",
        params: {
            line: { kind: "option", label: "Line", default: "solid", options: [["solid", "Solid"], ["double", "Double"], ["dotted", "Dotted"], ["dashed", "Dashed"], ["wavy", "Wavy"]] },
            size: number("Thickness", 1, 1, 5, 0.5, "px"), color: color(),
        },
    },
    bold: { label: "Bold", description: "Bold text.", params: {} },
    spacing: {
        label: "Letter spacing", description: "Moves letters apart, or closer together.",
        params: { size: number("Spacing", 1, -2, 10, 0.5, "px") },
    },
};

/** @type {Record<string, LayerDefinition>} */
export const ANIMATIONS = {
    pan: { label: "Pan", description: "Slides the gradient back and forth.", needsGradient: true, params: { speed: duration(), bubbles: bubbles() } },
    flow: { label: "Flow", description: "Scrolls the gradient continuously.", needsGradient: true, params: { speed: duration(), bubbles: bubbles() } },
    shimmer: { label: "Shimmer", description: "A light band sweeps across the text.", params: { speed: duration() } },
    hue: { label: "Hue Cycle", description: "Cycles through all hues.", params: { speed: duration() } },
    pulse: { label: "Pulse", description: "Gently pulses a glow.", params: { speed: duration() } },
    flicker: {
        label: "Flicker", description: "Dims irregularly, like a candle.",
        // Not faster than 2 dips per second, well below the 3 flashes per second that can trigger seizures.
        params: { speed: duration(4, 2), strength: number("Strength", 50, 10, 90, 5, "%") },
    },
};

/**
 * Effects of bubbles that are customized separately. Colors can refer to the bubble's color.
 *
 * @type {Record<string, LayerDefinition>}
 */
export const BUBBLE_EFFECTS = {
    glow: {
        label: "Glow", description: "A soft glow around the bubble.", multiple: true,
        params: { size: number("Size", 8, 1, 30, 1, "px"), color: color() },
    },
    outline: {
        label: "Outline", description: "A line along the edge of the bubble.", multiple: true,
        params: { size: number("Width", 1, 1, 6, 1, "px"), color: color("#ffffff") },
    },
    shadow: {
        label: "Shadow", description: "A shadow next to the bubble.", multiple: true,
        params: {
            x: number("Right", 2, -20, 20, 1, "px"), y: number("Down", 3, -20, 20, 1, "px"),
            blur: number("Blur", 6, 0, 30, 1, "px"), color: color("#000000"),
        },
    },
};

/** @type {Record<string, LayerDefinition>} */
export const BUBBLE_ANIMATIONS = {
    pan: { label: "Pan", description: "Slides the gradient back and forth.", needsGradient: true, params: { speed: duration(8) } },
    flow: { label: "Flow", description: "Scrolls the gradient continuously.", needsGradient: true, params: { speed: duration(8) } },
    shimmer: { label: "Shimmer", description: "A light band sweeps across the bubble.", params: { speed: duration(6) } },
    pulse: { label: "Pulse", description: "Gently pulses a glow around the bubble.", params: { speed: duration(4), color: color("#ffffff") } },
};

/**
 * @param {LayerParam} param
 * @param {any} value
 */
function sanitizeParam(param, value) {
    switch (param.kind) {
        case "number": {
            const parsed = typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;
            return Number.isFinite(parsed) ? clamp(parsed, param.min, param.max) : param.default;
        }
        case "color":
            return value === DIALOGUE_COLOR_STOP ? value : normalizeHex(value) ?? param.default;
        case "option":
            return param.options.some(([option]) => option === value) ? value : param.default;
        default:
            return typeof value === "boolean" ? value : param.default;
    }
}

/**
 * @param {Record<string, LayerDefinition>} definitions
 * @param {string} type
 * @param {Record<string, any>=} values
 * @returns {Layer} Anything missing or invalid becomes the default.
 */
export function createLayer(definitions, type, values = {}) {
    const { params } = definitions[type];
    return {
        type,
        enabled: typeof values.enabled === "boolean" ? values.enabled : true,
        ...Object.fromEntries(Object.entries(params).map(([key, param]) => [key, sanitizeParam(param, values[key])])),
    };
}

/**
 * Whether another layer of a type can be added.
 *
 * @param {Record<string, LayerDefinition>} definitions
 * @param {Layer[]} layers
 * @param {string} type
 */
export function canAddLayer(definitions, layers, type) {
    return layers.length < MAX_LAYERS && (!!definitions[type].multiple || !layers.some(layer => layer.type === type));
}

/**
 * Drops unknown layers and extra ones, and repairs the rest.
 *
 * @param {Record<string, LayerDefinition>} definitions
 * @param {any} raw
 * @returns {Layer[]}
 */
export function sanitizeLayers(definitions, raw) {
    /** @type {Layer[]} */
    const layers = [];
    for (const layer of Array.isArray(raw) ? raw : []) {
        const type = layer?.type;
        if (typeof type === "string" && Object.hasOwn(definitions, type) && canAddLayer(definitions, layers, type)) {
            layers.push(createLayer(definitions, type, layer));
        }
    }
    return layers;
}

/** @param {Layer[]} layers */
export const enabledLayers = (layers) => layers.filter(layer => layer.enabled);
