import { MES_SELECTOR, MES_TEXT_SELECTOR, NAME_SELECTOR } from "../style/selectors.js";
import { FontSource } from "../style/constants.js";

/** @typedef {import("../style/schema.js").FontStyle} FontStyle */

/** The font of the chat without this extension, set by `ThemeFonts`. Themes can change it without using the variable. */
const THEME_FONT = "var(--xdc-theme-font, var(--mainFontFamily, sans-serif))";

/**
 * Anything inside text, like the words that fade in while streaming, except code and icons. Doesn't add specificity, so
 * rules for dialogue inside the text still apply.
 */
const CONTENT = ":where(:not(code, pre, code *, pre *, [class*='fa-']))";

/** Sanitized families can't contain quotes or backslashes. */
const quote = (/** @type {string} */ family) => `"${family}"`;

/**
 * @param {FontStyle} font
 * @returns {string?} A `font-family` value that ends with the theme's font, or `null` if it doesn't change the font.
 */
export function getFontStack(font) {
    if (font.source === FontSource.NONE || !font.family) {
        return null;
    }
    const families = font.source === FontSource.LOCAL ? [font.family, font.fallback] : [font.family];
    return [...families.filter(Boolean).map(quote), THEME_FONT].join(", ");
}

/**
 * Builds the font rules for one character. They don't depend on it being colored.
 *
 * @param {string} escapedUid
 * @param {FontStyle} font
 * @returns {string}
 */
export function buildFontCss(escapedUid, font) {
    const stack = getFontStack(font);
    const { targets, size } = font;
    if (!stack) {
        return "";
    }
    const mes = `${MES_SELECTOR}[xdc-author_uid="${escapedUid}"]`;
    const text = `${mes} ${MES_TEXT_SELECTOR}`;
    // Important, as themes often set fonts for everything that way.
    const rule = (/** @type {string} */ selector) => `
        ${selector} { font-family: ${stack} !important; ${size !== 100 ? `font-size: ${size}%;` : ""} }
        ${selector} ${CONTENT} { font-family: inherit !important; }
    `;
    return [
        targets.names ? rule(`${mes} ${NAME_SELECTOR}`) : "",
        targets.other ? rule(text) : "",
        // Dialogue inherits the font of the text around it.
        targets.dialogue && !targets.other ? rule(`${text} q`) : "",
        targets.other && !targets.dialogue
            ? `${text} q { font-family: ${THEME_FONT} !important; ${size !== 100 ? `font-size: calc(100% / ${size / 100});` : ""} }`
            : "",
    ].filter(Boolean).join("\n");
}
