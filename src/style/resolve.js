import { ExColor } from "../lib/ExColor.js";
import { ColorSource, DEFAULT_COLOR_HEX, GradientSource } from "./constants.js";
import { ensureContrast, shiftHue, withLightness } from "./colors.js";
import { DIALOGUE_COLOR_STOP, evenlyBandedStops, evenlySpacedStops } from "./stops.js";

/**
 * @typedef {import("./schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./stops.js").GradientStop} GradientStop
 * @typedef {import("./stops.js").ResolvedStop} ResolvedStop
 */

/**
 * @typedef {object} AvatarPalette
 * @property {ExColor} primary
 * @property {ExColor[]} secondaries Other distinct colors from the avatar, most suitable first.
 */

/** @typedef {() => Promise<AvatarPalette>} PaletteGetter Only called if the style uses avatar colors. */

/**
 * @typedef {object} ResolvedColors
 * @property {ExColor} dialogue Text color.
 * @property {ResolvedStop[]} stops Text gradient.
 * @property {ExColor} bubble Bubble color.
 * @property {ResolvedStop[]} bubbleStops Bubble gradient.
 */

/**
 * The dialogue color before any readability adjustment.
 *
 * @param {CharacterStyle} style
 * @param {PaletteGetter} getPalette
 * @returns {Promise<ExColor?>} `null` if the character isn't colored.
 */
export async function resolveDialogueColor(style, getPalette) {
    switch (style.color.source) {
        case ColorSource.AVATAR:
            return (await getPalette()).primary;
        case ColorSource.CUSTOM:
            return ExColor.fromHex(style.color.custom);
        default:
            return null;
    }
}

/**
 * The stops the style's gradient uses. Stops may still refer to the dialogue color.
 *
 * @param {CharacterStyle} style
 * @param {ExColor} dialogue
 * @param {PaletteGetter} getPalette
 * @returns {Promise<GradientStop[]>} At least two stops.
 */
export async function resolveGradientStops(style, dialogue, getPalette) {
    const { gradient } = style;
    if (gradient.source === GradientSource.CUSTOM) {
        return gradient.stops;
    }

    const extraColors = gradient.count - 1;
    const space = gradient.banded ? evenlyBandedStops : evenlySpacedStops;
    if (gradient.source === GradientSource.AVATAR) {
        const { secondaries } = await getPalette();
        if (secondaries.length > 0) {
            return space([DIALOGUE_COLOR_STOP, ...secondaries.slice(0, extraColors).map(color => `#${color.toHex()}`)]);
        }
    }
    const shifted = Array.from({ length: extraColors }, (_, i) => `#${shiftHue(dialogue, gradient.hueShift * (i + 1)).toHex()}`);
    return space([DIALOGUE_COLOR_STOP, ...shifted]);
}

/**
 * @param {CharacterStyle} style
 * @param {object} options
 * @param {PaletteGetter} options.getPalette
 * @param {{ background: [number, number, number], minContrast: number }?=} options.readability
 * @returns {Promise<ResolvedColors?>}
 */
export async function resolveColors(style, { getPalette, readability = null }) {
    const base = await resolveDialogueColor(style, getPalette);
    if (!base) {
        return null;
    }

    const stops = (await resolveGradientStops(style, base, getPalette)).map(stop => ({
        color: stop.color === DIALOGUE_COLOR_STOP ? base : ExColor.fromHex(stop.color),
        position: stop.position,
        opacity: stop.opacity,
    }));
    // Readability only adjusts text colors; bubbles get their own lightness.
    const readable = (/** @type {ExColor} */ color) =>
        readability ? ensureContrast(color, readability.background, readability.minContrast) : color;

    return {
        dialogue: readable(base),
        stops: stops.map(stop => ({ ...stop, color: readable(stop.color) })),
        bubble: withLightness(base, style.bubbleLightness),
        bubbleStops: stops.map(stop => ({ ...stop, color: withLightness(stop.color, style.bubbleLightness) })),
    };
}

/** @returns {AvatarPalette} Used when an avatar can't be analyzed. */
export function createFallbackPalette() {
    return { primary: ExColor.fromHex(DEFAULT_COLOR_HEX), secondaries: [] };
}
