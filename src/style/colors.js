import { ExColor } from "../lib/ExColor.js";

/**
 * Raises the lightness of avatar colors so they work as text.
 *
 * @param {import("../lib/ExColor.js").ColorArray} rgb
 * @returns {import("../lib/ExColor.js").ColorArray}
 */
export function makeBetterContrast(rgb) {
    const [h, s, l, a] = ExColor.rgb2hsl(rgb);
    return ExColor.hsl2rgb([h, Math.min(1, s > 0.5 ? s - 0.1 : s + 0.3), Math.max(l, 0.7), a]);
}

/**
 * @param {ExColor} color
 * @param {number} degrees
 */
export function shiftHue(color, degrees) {
    const hsl = color.toHsl();
    hsl.h = (((hsl.h + degrees / 360) % 1) + 1) % 1;
    return ExColor.fromHsl(hsl);
}

/**
 * @param {ExColor} color
 * @param {number} lightness 0-1
 */
export function withLightness(color, lightness) {
    return ExColor.fromHsl({ ...color.toHsl(), l: lightness });
}

/**
 * Lightens or darkens `color` (keeping its hue) until it reaches `minRatio` contrast against `backgroundRgb`,
 * or as close as possible.
 *
 * @param {ExColor} color
 * @param {[number, number, number]} backgroundRgb
 * @param {number} minRatio
 * @returns {ExColor}
 */
export function ensureContrast(color, backgroundRgb, minRatio) {
    const contrastOf = (/** @type {ExColor} */ c) => {
        const { r, g, b } = c.toRgb();
        return ExColor.contrastRatio([r, g, b], backgroundRgb);
    };
    if (contrastOf(color) >= minRatio) {
        return color;
    }

    // Go towards whichever of white/black can give more contrast against this background.
    const bgLuminance = ExColor.relativeLuminance(backgroundRgb);
    const step = (1.05 / (bgLuminance + 0.05)) >= ((bgLuminance + 0.05) / 0.05) ? 0.02 : -0.02;
    const hsl = color.toHsl();
    let adjusted = color;
    while (contrastOf(adjusted) < minRatio && hsl.l !== (step > 0 ? 1 : 0)) {
        hsl.l = Math.min(1, Math.max(0, hsl.l + step));
        adjusted = ExColor.fromHsl({ ...hsl });
    }
    return adjusted;
}
