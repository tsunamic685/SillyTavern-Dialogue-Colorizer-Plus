import {
    ColorSource, DEFAULT_BUBBLE_HEX, DEFAULT_COLOR_HEX, DEFAULT_GRADIENT_END_HEX, DEFAULT_OTHER_TEXT_HEX, FontSource, GradientSource,
    GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS, OtherTextSource,
} from "./constants.js";
import { guessFallback } from "../fonts/fallbacks.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, createLayer, EFFECTS, sanitizeLayers } from "./layers.js";
import { clamp, DIALOGUE_COLOR_STOP, evenlySpacedStops, normalizeHex, sanitizeStops } from "./stops.js";

/** The part of a gradient that's the same for text and bubbles. */
function createDefaultGradient() {
    return {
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
        /** Bands of solid color, without transitions between them. */
        banded: false,
    };
}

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
        /** The rest of the text, which the theme colors. */
        otherText: {
            /** @type {string} One of {@link OtherTextSource}. */
            source: OtherTextSource.THEME,
            custom: DEFAULT_OTHER_TEXT_HEX,
            /** Lighten or darken it just enough to be readable on the character's bubbles. */
            readable: false,
        },
        bubbleLightness: 0.15,
        gradient: {
            /** Use the gradient for colored text (dialogue and names). */
            text: false,
            /** Use the gradient for chat bubbles. */
            bubbles: false,
            ...createDefaultGradient(),
        },
        /** @type {import("./layers.js").Layer[]} Stacked in this order; see {@link ANIMATIONS}. */
        animations: [],
        /** @type {import("./layers.js").Layer[]} Stacked in this order; see {@link EFFECTS}. */
        effects: [],
        /** How bubbles look if they're separate. Otherwise they follow the text, with their own lightness. */
        bubble: createDefaultBubble(),
        font: createDefaultFont(),
    };
}

/** @typedef {ReturnType<typeof createDefaultFont>} FontStyle */
export function createDefaultFont() {
    return {
        /** @type {string} One of {@link FontSource}. */
        source: FontSource.NONE,
        family: "",
        /** The Google font used where an installed font is missing. */
        fallback: "",
        /** In %, as fonts differ a lot in how large they look. */
        size: 100,
        targets: {
            dialogue: true,
            names: false,
            /** All other text of a message. */
            other: false,
        },
    };
}

/** @typedef {ReturnType<typeof createDefaultBubble>} BubbleStyle */
export function createDefaultBubble() {
    return {
        separate: false,
        color: {
            /** @type {string} Avatar colors use the bubble lightness; custom colors are used as they are. */
            source: ColorSource.AVATAR,
            custom: DEFAULT_BUBBLE_HEX,
        },
        /** Here, {@link DIALOGUE_COLOR_STOP} means the bubble's own color. */
        gradient: { enabled: false, ...createDefaultGradient() },
        /** @type {import("./layers.js").Layer[]} See {@link BUBBLE_ANIMATIONS}. */
        animations: [],
        /** @type {import("./layers.js").Layer[]} See {@link BUBBLE_EFFECTS}. */
        effects: [],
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
 * Converts the single animation and fixed effects of version 1 and the first alpha into layers.
 *
 * @param {any} raw
 * @returns {{ animations: any, effects: any }}
 */
function upgradeLayers(raw) {
    const animation = asObject(raw.animation);
    const isAnimation = typeof animation.style === "string" && Object.hasOwn(ANIMATIONS, animation.style);
    const oldAnimations = isAnimation ? [createLayer(ANIMATIONS, animation.style, { speed: animation.speed, bubbles: animation.bubbles })] : [];

    const { glow, bold } = asObject(raw.effects);
    const glowSize = toNumber(glow, 0, 20, 0);
    const oldEffects = [
        ...(glowSize > 0 ? [createLayer(EFFECTS, "glow", { size: glowSize })] : []),
        ...(bold === true ? [createLayer(EFFECTS, "bold")] : []),
    ];
    return {
        animations: Array.isArray(raw.animations) ? raw.animations : oldAnimations,
        effects: Array.isArray(raw.effects) ? raw.effects : oldEffects,
    };
}

/** @param {any} gradient */
function sanitizeGradient(gradient) {
    const defaults = createDefaultGradient();
    const stops = sanitizeStops(gradient.stops);
    return {
        source: toOption(gradient.source, GradientSource, defaults.source),
        type: toOption(gradient.type, GradientType, defaults.type),
        angle: toNumber(gradient.angle, 0, 360, defaults.angle),
        hueShift: toNumber(gradient.hueShift, -180, 180, defaults.hueShift),
        count: Math.round(toNumber(gradient.count, MIN_GRADIENT_COLORS, MAX_GRADIENT_COLORS, defaults.count)),
        stops: stops.length >= 2 ? stops : defaults.stops,
        banded: toBoolean(gradient.banded, defaults.banded),
    };
}

/**
 * @param {any} raw
 * @returns {BubbleStyle}
 */
function sanitizeBubble(raw) {
    const defaults = createDefaultBubble();
    const bubble = asObject(raw);
    const color = asObject(bubble.color);
    const gradient = asObject(bubble.gradient);
    return {
        separate: toBoolean(bubble.separate, defaults.separate),
        color: {
            source: color.source === ColorSource.CUSTOM ? ColorSource.CUSTOM : ColorSource.AVATAR,
            custom: normalizeHex(color.custom) ?? defaults.color.custom,
        },
        gradient: { enabled: toBoolean(gradient.enabled, defaults.gradient.enabled), ...sanitizeGradient(gradient) },
        animations: sanitizeLayers(BUBBLE_ANIMATIONS, bubble.animations),
        effects: sanitizeLayers(BUBBLE_EFFECTS, bubble.effects),
    };
}

/**
 * @param {any} value
 * @returns {string} Empty if it isn't a font name. Names end up in CSS, so anything that could end a string isn't one.
 */
export function toFontFamily(value) {
    const family = typeof value === "string" ? value.trim() : "";
    return /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._+&-]{0,79}$/u.test(family) ? family : "";
}

/**
 * @param {any} raw
 * @returns {FontStyle}
 */
function sanitizeFont(raw) {
    const defaults = createDefaultFont();
    const font = asObject(raw);
    const targets = asObject(font.targets);
    const source = toOption(font.source, FontSource, defaults.source);
    const family = toFontFamily(font.family);
    return {
        source,
        family,
        // Installed fonts always have a fallback.
        fallback: toFontFamily(font.fallback) || (source === FontSource.LOCAL ? guessFallback(family) : ""),
        size: toNumber(font.size, 50, 200, defaults.size),
        targets: {
            dialogue: toBoolean(targets.dialogue, defaults.targets.dialogue),
            names: toBoolean(targets.names, defaults.targets.names),
            other: toBoolean(targets.other, defaults.targets.other),
        },
    };
}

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
    const otherText = asObject(style.otherText);
    const { animations, effects } = upgradeLayers(style);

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
        otherText: {
            source: toOption(otherText.source, OtherTextSource, defaults.otherText.source),
            custom: normalizeHex(otherText.custom) ?? defaults.otherText.custom,
            readable: toBoolean(otherText.readable, defaults.otherText.readable),
        },
        bubbleLightness: toNumber(style.bubbleLightness, 0, 1, defaults.bubbleLightness),
        gradient: {
            text: toBoolean(gradient.text, defaults.gradient.text),
            bubbles: toBoolean(gradient.bubbles, defaults.gradient.bubbles),
            ...sanitizeGradient(gradient),
        },
        animations: sanitizeLayers(ANIMATIONS, animations),
        effects: sanitizeLayers(EFFECTS, effects),
        bubble: sanitizeBubble(style.bubble),
        font: sanitizeFont(style.font),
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
