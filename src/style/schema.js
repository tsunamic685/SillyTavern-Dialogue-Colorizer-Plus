import {
    AnimationStyle, ColorSource, DEFAULT_COLOR_HEX, DEFAULT_GRADIENT_END_HEX, GradientSource, GradientType,
    MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS,
} from "./constants.js";
import { clamp, DIALOGUE_COLOR_STOP, evenlySpacedStops, normalizeHex, sanitizeStops } from "./stops.js";

/**
 * Everything about how one character or persona looks. This is the look of characters that were never edited.
 *
 * @typedef {ReturnType<typeof createDefaultStyle>} CharacterStyle
 */
export function createDefaultStyle() {
    return {
        color: {
            /** @type {string} One of {@link ColorSource}. */
            source: ColorSource.AVATAR,
            custom: DEFAULT_COLOR_HEX,
        },
        /** What gets colored. */
        targets: {
            dialogue: true,
            names: false,
            narration: false,
            bubbles: false,
        },
        /** How much of the character color is mixed into narration (italic) text, in %. */
        narrationStrength: 50,
        bubbleLightness: 0.15,
        gradient: {
            /** Use the gradient for colored text (dialogue and names). */
            text: false,
            /** Use the gradient for chat bubbles. */
            bubbles: false,
            /** @type {string} One of {@link GradientSource}. */
            source: GradientSource.HUE,
            /** @type {string} One of {@link GradientType}. */
            type: GradientType.LINEAR,
            /** Linear: direction. Conic: start angle. In degrees. */
            angle: 90,
            /** Hue rotation between each color, in degrees. */
            hueShift: 40,
            /** Number of automatic colors, including the dialogue color. */
            count: 2,
            stops: evenlySpacedStops([DIALOGUE_COLOR_STOP, DEFAULT_GRADIENT_END_HEX]),
        },
        animation: {
            /** @type {string} One of {@link AnimationStyle}. */
            style: AnimationStyle.NONE,
            /** Seconds per cycle. */
            speed: 4,
            /** Also animate gradient bubbles (Pan and Flow only). */
            bubbles: false,
        },
        effects: {
            /** Glow radius in px; 0 = off. */
            glow: 0,
            bold: false,
        },
    };
}

/** @param {any} value */
const asObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};

/**
 * @param {any} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 */
export function toNumber(value, min, max, fallback) {
    const number = typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;
    return Number.isFinite(number) ? clamp(number, min, max) : fallback;
}

/**
 * @param {any} value
 * @param {boolean} fallback
 */
const toBoolean = (value, fallback) => typeof value === "boolean" ? value : fallback;

/**
 * @param {any} value
 * @param {Record<string, string>} options
 * @param {string} fallback
 */
const toOption = (value, options, fallback) => Object.values(options).includes(value) ? value : fallback;

/**
 * Returns a complete, valid style. Anything missing or invalid becomes the default; unknown keys are dropped.
 *
 * @param {any} raw
 * @returns {CharacterStyle}
 */
export function sanitizeStyle(raw) {
    const defaults = createDefaultStyle();
    const style = asObject(raw);
    const color = asObject(style.color);
    const targets = asObject(style.targets);
    const gradient = asObject(style.gradient);
    const animation = asObject(style.animation);
    const effects = asObject(style.effects);
    const stops = sanitizeStops(gradient.stops);

    return {
        color: {
            source: toOption(color.source, ColorSource, defaults.color.source),
            custom: normalizeHex(color.custom) ?? defaults.color.custom,
        },
        targets: {
            dialogue: toBoolean(targets.dialogue, defaults.targets.dialogue),
            names: toBoolean(targets.names, defaults.targets.names),
            narration: toBoolean(targets.narration, defaults.targets.narration),
            bubbles: toBoolean(targets.bubbles, defaults.targets.bubbles),
        },
        narrationStrength: toNumber(style.narrationStrength, 0, 100, defaults.narrationStrength),
        bubbleLightness: toNumber(style.bubbleLightness, 0, 1, defaults.bubbleLightness),
        gradient: {
            text: toBoolean(gradient.text, defaults.gradient.text),
            bubbles: toBoolean(gradient.bubbles, defaults.gradient.bubbles),
            source: toOption(gradient.source, GradientSource, defaults.gradient.source),
            type: toOption(gradient.type, GradientType, defaults.gradient.type),
            angle: toNumber(gradient.angle, 0, 360, defaults.gradient.angle),
            hueShift: toNumber(gradient.hueShift, -180, 180, defaults.gradient.hueShift),
            count: Math.round(toNumber(gradient.count, MIN_GRADIENT_COLORS, MAX_GRADIENT_COLORS, defaults.gradient.count)),
            stops: stops.length >= 2 ? stops : defaults.gradient.stops,
        },
        animation: {
            style: toOption(animation.style, AnimationStyle, defaults.animation.style),
            speed: toNumber(animation.speed, 1, 30, defaults.animation.speed),
            bubbles: toBoolean(animation.bubbles, defaults.animation.bubbles),
        },
        effects: {
            glow: toNumber(effects.glow, 0, 20, defaults.effects.glow),
            bold: toBoolean(effects.bold, defaults.effects.bold),
        },
    };
}

/**
 * @param {CharacterStyle} a A sanitized style.
 * @param {CharacterStyle} b A sanitized style.
 */
export function stylesEqual(a, b) {
    // Sanitized styles always have the same key order.
    return JSON.stringify(a) === JSON.stringify(b);
}

/** @param {CharacterStyle} style A sanitized style. */
export function isDefaultStyle(style) {
    return stylesEqual(style, createDefaultStyle());
}
