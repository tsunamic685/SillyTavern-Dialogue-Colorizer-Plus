import { ExColor } from "../lib/ExColor.js";
import { BUBBLE_DURATION_FACTOR, ColorSource, DEFAULT_COLOR_HEX, GradientSource } from "./constants.js";
import { BUBBLE_ANIMATIONS, createLayer } from "./layers.js";
import { createDefaultBubble } from "./schema.js";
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
 * @property {ExColor?} dialogue Text color; `null` if the text isn't colored.
 * @property {ResolvedStop[]} stops Text gradient.
 * @property {ExColor} bubble Bubble color.
 * @property {ResolvedStop[]} bubbleStops Bubble gradient.
 */

/**
 * The dialogue color before any readability adjustment.
 *
 * @param {Pick<CharacterStyle, "color">} style A style, or the `bubble` of one.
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
 * @param {{ gradient: Pick<CharacterStyle["gradient"], "source" | "hueShift" | "count" | "stops" | "banded"> }} style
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
 * @param {GradientStop[]} stops
 * @param {ExColor} base
 * @returns {ResolvedStop[]}
 */
const resolveStops = (stops, base) => stops.map(stop => ({
    color: stop.color === DIALOGUE_COLOR_STOP ? base : ExColor.fromHex(stop.color),
    position: stop.position,
    opacity: stop.opacity,
}));

/**
 * The avatar colors that bubbles use.
 *
 * @param {CharacterStyle} style
 * @param {PaletteGetter} getPalette
 * @returns {PaletteGetter}
 */
export const getBubblePalette = (style, getPalette) => async () => {
    const { primary, secondaries } = await getPalette();
    const adjust = (/** @type {ExColor} */ color) => withLightness(color, style.bubbleLightness);
    return { primary: adjust(primary), secondaries: secondaries.map(adjust) };
};

/**
 * @param {CharacterStyle} style
 * @param {object} options
 * @param {PaletteGetter} options.getPalette
 * @param {{ background: [number, number, number], showsBubbles: boolean, minContrast: number }?=} options.readability What text
 * is shown on without bubbles of its own, and whether bubbles are shown at all.
 * @returns {Promise<ResolvedColors?>} `null` if neither text nor bubbles are colored.
 */
export async function resolveColors(style, { getPalette, readability = null }) {
    const base = await resolveDialogueColor(style, getPalette);
    const { separate } = style.bubble;
    if (!base && !(separate && style.targets.bubbles)) {
        return null;
    }

    const stops = base ? resolveStops(await resolveGradientStops(style, base, getPalette), base) : [];

    /** @type {Pick<ResolvedColors, "bubble" | "bubbleStops">} */
    let bubbles;
    if (separate || !base) {
        const bubblePalette = getBubblePalette(style, getPalette);
        const bubble = await resolveDialogueColor(style.bubble, bubblePalette) ?? (await bubblePalette()).primary;
        bubbles = { bubble, bubbleStops: resolveStops(await resolveGradientStops(style.bubble, bubble, bubblePalette), bubble) };
    }
    else {
        bubbles = {
            bubble: withLightness(base, style.bubbleLightness),
            bubbleStops: stops.map(stop => ({ ...stop, color: withLightness(stop.color, style.bubbleLightness) })),
        };
    }

    // Readability only adjusts text colors. Text can be on the character's own bubbles.
    const onBubble = !!readability?.showsBubbles && style.targets.bubbles;
    const { r, g, b } = bubbles.bubble.toRgb();
    const readable = (/** @type {ExColor} */ color) =>
        readability ? ensureContrast(color, onBubble ? [r, g, b] : readability.background, readability.minContrast) : color;
    return {
        dialogue: base && readable(base),
        stops: stops.map(stop => ({ ...stop, color: readable(stop.color) })),
        ...bubbles,
    };
}

/**
 * Creates separate settings for bubbles that look the same as bubbles that follow the text.
 *
 * @param {CharacterStyle} style
 * @returns {import("./schema.js").BubbleStyle}
 */
export function createSeparateBubble(style) {
    const toBubbleHex = (/** @type {string} */ hex) => `#${withLightness(ExColor.fromHex(hex), style.bubbleLightness).toHex()}`;
    const { text, bubbles, ...gradient } = style.gradient;
    return {
        separate: true,
        color: style.color.source === ColorSource.CUSTOM
            ? { source: ColorSource.CUSTOM, custom: toBubbleHex(style.color.custom) }
            : createDefaultBubble().color,
        gradient: {
            enabled: bubbles,
            ...gradient,
            stops: gradient.source === GradientSource.CUSTOM
                ? gradient.stops.map(stop => ({ ...stop, color: stop.color === DIALOGUE_COLOR_STOP ? stop.color : toBubbleHex(stop.color) }))
                : createDefaultBubble().gradient.stops,
        },
        // Bubbles that follow the text move at half speed.
        animations: style.animations
            .filter(layer => layer.bubbles && Object.hasOwn(BUBBLE_ANIMATIONS, layer.type))
            .map(layer => createLayer(BUBBLE_ANIMATIONS, layer.type, { enabled: layer.enabled, speed: layer.speed * BUBBLE_DURATION_FACTOR })),
        effects: [],
    };
}

/** @returns {AvatarPalette} Used when an avatar can't be analyzed. */
export function createFallbackPalette() {
    return { primary: ExColor.fromHex(DEFAULT_COLOR_HEX), secondaries: [] };
}
