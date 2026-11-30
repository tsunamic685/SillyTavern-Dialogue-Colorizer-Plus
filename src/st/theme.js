import { ExColor } from "../lib/ExColor.js";

/**
 * Parses a CSS `rgb()`/`rgba()` (or hex) color string.
 *
 * @param {string?} cssColor
 * @returns {{ rgb: [number, number, number], alpha: number }?} `null` if it can't be parsed.
 */
function parseCssColor(cssColor) {
    const value = (cssColor ?? "").trim();
    if (ExColor.isValidHexString(value)) {
        const [r, g, b] = ExColor.hex2rgb(value);
        return { rgb: [r, g, b], alpha: 1 };
    }
    if (!/^rgba?\(/i.test(value)) {
        return null;
    }
    const channels = value.match(/[\d.]+%?/g)?.map(part => part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part));
    if (!channels || channels.length < 3 || channels.some(Number.isNaN)) {
        return null;
    }
    const [r, g, b, alpha = 1] = channels;
    return { rgb: [r, g, b], alpha };
}

/**
 * Gets the approximate chat background color of the current SillyTavern theme.
 *
 * @returns {[number, number, number]} RGB, defaulting to a dark gray if the theme color can't be read.
 */
export function getThemeChatBackgroundRgb() {
    const style = getComputedStyle(document.body);
    for (const candidate of [style.getPropertyValue("--SmartThemeBlurTintColor"), style.backgroundColor]) {
        const parsed = parseCssColor(candidate);
        if (parsed && parsed.alpha > 0) {
            return parsed.rgb;
        }
    }
    return [23, 23, 23];
}
