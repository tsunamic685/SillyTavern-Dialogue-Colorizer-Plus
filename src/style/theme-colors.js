import { ExColor } from "../lib/ExColor.js";

/**
 * @typedef {[number, number, number]} Rgb
 * @typedef {{ rgb: Rgb, alpha: number }} CssColor
 *
 * @typedef {object} ThemeColors
 * @property {"flat" | "bubbles" | "document"} chatStyle
 * @property {CssColor} text
 * @property {CssColor} italics
 * @property {CssColor} quotes
 * @property {CssColor} underline
 * @property {CssColor} shadow Of text.
 * @property {CssColor} border
 * @property {CssColor} panels
 * @property {CssColor} chat The tint of the chat.
 * @property {CssColor} userMessage The tint of the user's bubbles.
 * @property {CssColor} characterMessage The tint of characters' bubbles.
 * @property {CssColor?} wallpaper Average color; `null` if it isn't known.
 */

/** What browsers show behind pages. */
const CANVAS = /** @type {Rgb} */ ([255, 255, 255]);

/**
 * Parses a CSS `rgb()`/`rgba()` (or hex) color string.
 *
 * @param {string?} cssColor
 * @returns {CssColor?} `null` if it can't be parsed.
 */
export function parseCssColor(cssColor) {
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
    return { rgb: [r, g, b], alpha: Math.min(1, alpha) };
}

/**
 * @param {Rgb} backdrop
 * @param {CssColor} color
 * @returns {Rgb} How a color looks on top of another.
 */
export function composite(backdrop, { rgb, alpha }) {
    const mix = (/** @type {0 | 1 | 2} */ i) => Math.round(rgb[i] * alpha + backdrop[i] * (1 - alpha));
    return [mix(0), mix(1), mix(2)];
}

/**
 * What's behind the chat. SillyTavern's page itself has the color of panels, and wallpapers can be transparent.
 *
 * @param {ThemeColors} theme
 */
function getBackdrop({ panels, wallpaper }) {
    const page = composite(CANVAS, panels);
    return wallpaper ? composite(page, wallpaper) : page;
}

/**
 * What the messages of someone are actually drawn on, without a style.
 *
 * @param {ThemeColors} theme
 * @param {boolean} isUser
 * @returns {Rgb}
 */
export function getMessageBackground(theme, isUser) {
    const chat = composite(getBackdrop(theme), theme.chat);
    return theme.chatStyle === "bubbles" ? composite(chat, isUser ? theme.userMessage : theme.characterMessage) : chat;
}

/**
 * Describes the theme to an AI.
 *
 * @param {ThemeColors} theme
 * @param {boolean} isUser
 */
export function describeTheme(theme, isUser) {
    const hex = (/** @type {Rgb} */ rgb) => `#${ExColor.rgb2hex(rgb)}`;
    const background = getMessageBackground(theme, isUser);
    const name = (/** @type {CssColor} */ color) => hex(composite(background, color));
    // As seen: how much of the wallpaper is left behind the tints.
    const bubble = isUser ? theme.userMessage : theme.characterMessage;
    const visible = Math.round((1 - theme.chat.alpha) * (theme.chatStyle === "bubbles" ? 1 - bubble.alpha : 1) * 100);
    const hasWallpaper = !!theme.wallpaper && theme.wallpaper.alpha > 0.1 && visible >= 10;
    const isDark = ExColor.relativeLuminance(background) < 0.18;
    return [
        `Messages are shown on about ${hex(background)} (${isDark ? "dark" : "light"})${hasWallpaper ? `, with ${visible}% of a wallpaper showing through` : ""}. `
            + `${{ flat: "They have no bubbles.", bubbles: "Each is in a bubble.", document: "They're shown like a document, without bubbles." }[theme.chatStyle]}`,
        ...(hasWallpaper ? [`Wallpaper: about ${hex(getBackdrop(theme))} on average.`] : []),
        `Other colors: main text ${name(theme.text)}, italic narration ${name(theme.italics)}, spoken lines without a style ${name(theme.quotes)}, underlines ${name(theme.underline)}, borders ${name(theme.border)}, panels ${hex(composite(getBackdrop(theme), theme.panels))}.`,
    ].join(" ");
}
