import { ExColor } from "../lib/ExColor.js";
import { GradientType } from "./constants.js";

/** Special stop color meaning "use the character's dialogue color". */
export const DIALOGUE_COLOR_STOP = "dialogue";

/**
 * @typedef {object} GradientStop
 * @property {string} color A `#rrggbb` hex color, or {@link DIALOGUE_COLOR_STOP}.
 * @property {number} position 0-100 (%).
 * @property {number} opacity 0-100 (%).
 */

/**
 * @typedef {object} ResolvedStop
 * @property {ExColor} color
 * @property {number} position
 * @property {number} opacity
 */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

/**
 * @param {any} value
 * @returns {string?} `#rrggbb` in lowercase, or `null` if it isn't a hex color.
 */
export function normalizeHex(value) {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    return ExColor.isValidHexString(trimmed) ? "#" + ExColor.hexShortToLong(trimmed).toLowerCase() : null;
}

/**
 * @param {any} stop
 * @returns {GradientStop?} A valid copy, or `null` if it can't be repaired.
 */
export function sanitizeStop(stop) {
    if (!stop || typeof stop !== "object") {
        return null;
    }
    const color = stop.color === DIALOGUE_COLOR_STOP ? DIALOGUE_COLOR_STOP : normalizeHex(stop.color);
    if (!color) {
        return null;
    }
    const position = Number(stop.position);
    const opacity = Number(stop.opacity ?? 100);
    return {
        color,
        position: Number.isFinite(position) ? clamp(Math.round(position * 10) / 10, 0, 100) : 0,
        opacity: Number.isFinite(opacity) ? clamp(Math.round(opacity), 0, 100) : 100,
    };
}

/**
 * Sanitizes and sorts a list of stops. Returns an empty array if the input isn't a list.
 *
 * @param {any} stops
 * @returns {GradientStop[]}
 */
export function sanitizeStops(stops) {
    if (!Array.isArray(stops)) {
        return [];
    }
    return stops.map(sanitizeStop).filter(stop => stop !== null).sort((a, b) => a.position - b.position);
}

/**
 * @param {string[]} colors Hex colors or {@link DIALOGUE_COLOR_STOP}.
 * @returns {GradientStop[]}
 */
export function evenlySpacedStops(colors) {
    const last = Math.max(1, colors.length - 1);
    return colors.map((color, i) => ({ color, position: Math.round((i / last) * 1000) / 10, opacity: 100 }));
}

/** @param {ResolvedStop} stop */
function stopColorCss(stop) {
    if (stop.opacity >= 100) {
        return `#${stop.color.toHex()}`;
    }
    const { r, g, b } = stop.color.toRgb();
    return `rgba(${r}, ${g}, ${b}, ${stop.opacity / 100})`;
}

/**
 * @param {ResolvedStop[]} stops Sorted by position.
 * @param {object} options
 * @param {string} options.type One of {@link GradientType}.
 * @param {number} options.angle
 * @param {boolean=} options.mirror Squash the gradient into the first half and mirror it into the second, so it
 * tiles seamlessly for panning/flowing animations.
 * @returns {string} A CSS gradient.
 */
export function toCssGradient(stops, { type, angle, mirror = false }) {
    const list = mirror
        ? [
            ...stops.map(stop => ({ ...stop, position: stop.position / 2 })),
            ...[...stops].reverse().map(stop => ({ ...stop, position: 100 - stop.position / 2 })),
        ]
        : stops;
    const parts = list.map(stop => `${stopColorCss(stop)} ${Math.round(stop.position * 10) / 10}%`).join(", ");
    switch (type) {
        case GradientType.RADIAL:
            return `radial-gradient(ellipse at center, ${parts})`;
        case GradientType.CONIC:
            return `conic-gradient(from ${angle}deg at 50% 50%, ${parts})`;
        default:
            return `linear-gradient(${angle}deg, ${parts})`;
    }
}
