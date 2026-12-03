import { parseCssColor } from "../style/theme-colors.js";
import { clamp } from "../style/stops.js";

/**
 * A SillyTavern theme as this extension makes it: its colors, layout, effects and CSS. Character themes are
 * stored in the extension; global themes are saved as normal SillyTavern themes.
 *
 * @typedef {object} Theme
 * @property {Record<string, string>} colors By the keys of {@link THEME_COLORS}, as `rgba(r, g, b, a)`.
 * @property {number} blur Of panels and messages, in px.
 * @property {number} shadowWidth Of text, in px.
 * @property {string} chatStyle One of {@link CHAT_STYLES}.
 * @property {number} fontScale Of all text, 1 being normal.
 * @property {number} chatWidth Of the chat, in percent of the window's width. Phones always use all of it.
 * @property {string} avatarStyle One of {@link AVATAR_STYLES}.
 * @property {boolean} shadows Whether text and panels have shadows at all.
 * @property {boolean} chatAvatars Whether avatars are shown next to messages.
 * @property {string} css Its own CSS, as a SillyTavern theme's Custom CSS.
 */

/**
 * The colors of a theme. Keys are the same as in `ThemeColors`; `st` is the key in SillyTavern's settings and theme
 * files, `variable` the CSS variable SillyTavern sets.
 */
export const THEME_COLORS = /** @type {const} */ ([
    { key: "text", label: "Main text", st: "main_text_color", variable: "--SmartThemeBodyColor", fallback: "rgba(220, 220, 210, 1)" },
    { key: "italics", label: "Italics", st: "italics_text_color", variable: "--SmartThemeEmColor", fallback: "rgba(145, 145, 145, 1)" },
    { key: "underline", label: "Underlined text", st: "underline_text_color", variable: "--SmartThemeUnderlineColor", fallback: "rgba(188, 231, 207, 1)" },
    { key: "quotes", label: "Quotes", st: "quote_text_color", variable: "--SmartThemeQuoteColor", fallback: "rgba(225, 138, 36, 1)" },
    { key: "panels", label: "Panels", st: "blur_tint_color", variable: "--SmartThemeBlurTintColor", fallback: "rgba(23, 23, 23, 1)" },
    { key: "chat", label: "Chat", st: "chat_tint_color", variable: "--SmartThemeChatTintColor", fallback: "rgba(23, 23, 23, 1)" },
    { key: "userMessage", label: "Your messages", st: "user_mes_blur_tint_color", variable: "--SmartThemeUserMesBlurTintColor", fallback: "rgba(0, 0, 0, 0.3)" },
    { key: "characterMessage", label: "Character messages", st: "bot_mes_blur_tint_color", variable: "--SmartThemeBotMesBlurTintColor", fallback: "rgba(60, 60, 60, 0.3)" },
    { key: "shadow", label: "Shadows", st: "shadow_color", variable: "--SmartThemeShadowColor", fallback: "rgba(0, 0, 0, 0.5)" },
    { key: "border", label: "Borders", st: "border_color", variable: "--SmartThemeBorderColor", fallback: "rgba(0, 0, 0, 0.5)" },
]);

/** SillyTavern's chat styles, by their value in its settings. */
export const CHAT_STYLES = Object.freeze({ flat: 0, bubbles: 1, document: 2 });

/** SillyTavern's avatar shapes, by their value in its settings. */
export const AVATAR_STYLES = Object.freeze({ round: 0, square: 2, rounded: 3, rectangle: 1 });

export const MAX_BLUR = 30;
export const FONT_SCALE_RANGE = Object.freeze({ min: 0.5, max: 1.5 });
export const CHAT_WIDTH_RANGE = Object.freeze({ min: 25, max: 100 });
/** Longer CSS is cut off. Settings are sent whole on every change, so this keeps them from growing without end. */
export const MAX_CSS_LENGTH = 100000;
export const MAX_SHADOW_WIDTH = 5;

/**
 * @param {any} value A CSS color.
 * @param {string} fallback
 * @returns {string} `rgba(r, g, b, a)`, as SillyTavern stores colors.
 */
export function toThemeColor(value, fallback) {
    const parsed = typeof value === "string" ? parseCssColor(value) : null;
    if (!parsed) {
        return fallback;
    }
    const [r, g, b] = parsed.rgb.map(channel => Math.round(clamp(channel, 0, 255)));
    return `rgba(${r}, ${g}, ${b}, ${Number(clamp(parsed.alpha, 0, 1).toFixed(3))})`;
}

/** @param {any} value */
const toNumber = (value) => typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;

/** @param {any} value @param {number} max @param {number} fallback @param {number=} min */
const toWhole = (value, max, fallback, min = 0) => {
    const number = toNumber(value);
    return Number.isFinite(number) ? Math.round(clamp(number, min, max)) : fallback;
};

/** @param {any} value @param {number} fallback */
const toFontScale = (value, fallback) => {
    const number = toNumber(value);
    return Number.isFinite(number) ? Math.round(clamp(number, FONT_SCALE_RANGE.min, FONT_SCALE_RANGE.max) * 100) / 100 : fallback;
};

/** @param {any} value @param {boolean} fallback */
const toBoolean = (value, fallback) => typeof value === "boolean" ? value : fallback;

/**
 * @param {any} raw
 * @param {Theme=} base Used for anything missing or invalid.
 * @returns {Theme}
 */
export function sanitizeTheme(raw, base) {
    const theme = raw !== null && typeof raw === "object" ? raw : {};
    const colors = theme.colors !== null && typeof theme.colors === "object" ? theme.colors : {};
    return {
        colors: Object.fromEntries(THEME_COLORS.map(({ key, fallback }) => [key, toThemeColor(colors[key], base?.colors[key] ?? fallback)])),
        blur: toWhole(theme.blur, MAX_BLUR, base?.blur ?? 10),
        shadowWidth: toWhole(theme.shadowWidth, MAX_SHADOW_WIDTH, base?.shadowWidth ?? 2),
        chatStyle: Object.hasOwn(CHAT_STYLES, theme.chatStyle) ? theme.chatStyle : base?.chatStyle ?? "flat",
        fontScale: toFontScale(theme.fontScale, base?.fontScale ?? 1),
        chatWidth: toWhole(theme.chatWidth, CHAT_WIDTH_RANGE.max, base?.chatWidth ?? 50, CHAT_WIDTH_RANGE.min),
        avatarStyle: Object.hasOwn(AVATAR_STYLES, theme.avatarStyle) ? theme.avatarStyle : base?.avatarStyle ?? "round",
        shadows: toBoolean(theme.shadows, base?.shadows ?? true),
        chatAvatars: toBoolean(theme.chatAvatars, base?.chatAvatars ?? true),
        css: typeof theme.css === "string" ? theme.css.slice(0, MAX_CSS_LENGTH) : base?.css ?? "",
    };
}

/**
 * Compares the CSS, which can be long, as it is, and only turns the rest into text. Comparing is frequent, like on
 * every change while a slider is dragged.
 *
 * @param {Theme?} a A sanitized theme; `null` is no theme.
 * @param {Theme?} b A sanitized theme; `null` is no theme.
 */
export const themesEqual = (a, b) => a === b || (!!a && !!b && a.css === b.css
    && JSON.stringify({ ...a, css: "" }) === JSON.stringify({ ...b, css: "" }));

/**
 * @param {Record<string, any>} settings SillyTavern's settings (`power_user`) or a theme file.
 * @param {Theme=} base Used for what's missing, as SillyTavern keeps the current value of settings a theme file lacks.
 * @returns {Theme}
 */
export function fromStTheme(settings, base) {
    const chatStyle = Object.entries(CHAT_STYLES).find(([, value]) => value === Number(settings.chat_display))?.[0];
    const avatarStyle = Object.entries(AVATAR_STYLES).find(([, value]) => value === Number(settings.avatar_style))?.[0];
    /** @param {any} value The opposite of what the theme stores. */
    const not = (value) => typeof value === "boolean" ? !value : undefined;
    return sanitizeTheme({
        colors: Object.fromEntries(THEME_COLORS.map(({ key, st }) => [key, settings[st]])),
        blur: settings.blur_strength,
        shadowWidth: settings.shadow_width,
        chatStyle,
        fontScale: settings.font_scale,
        chatWidth: settings.chat_width,
        avatarStyle,
        shadows: not(settings.noShadows),
        chatAvatars: not(settings.hideChatAvatars_enabled),
        css: settings.custom_css,
    }, base);
}

/**
 * @param {Theme} theme
 * @returns {Record<string, any>} The fields of a SillyTavern theme file this theme sets.
 */
export function toStTheme(theme) {
    return {
        ...Object.fromEntries(THEME_COLORS.map(({ key, st }) => [st, theme.colors[key]])),
        blur_strength: theme.blur,
        shadow_width: theme.shadowWidth,
        chat_display: CHAT_STYLES[/** @type {keyof typeof CHAT_STYLES} */ (theme.chatStyle)],
        font_scale: theme.fontScale,
        chat_width: theme.chatWidth,
        avatar_style: AVATAR_STYLES[/** @type {keyof typeof AVATAR_STYLES} */ (theme.avatarStyle)],
        noShadows: !theme.shadows,
        hideChatAvatars_enabled: !theme.chatAvatars,
        custom_css: theme.css,
    };
}

/**
 * The layer of a theme over SillyTavern's own. Its variables are set on the root element, which `!important` in a
 * style sheet takes precedence over.
 *
 * @param {Theme} theme
 * @returns {string}
 */
export function buildThemeCss(theme) {
    const text = parseCssColor(theme.colors.text);
    const declarations = [
        ...THEME_COLORS.map(({ key, variable }) => `${variable}: ${theme.colors[key]}`),
        // Checkboxes use the main text color, split into channels.
        ...(text ? [...text.rgb, text.alpha].map((value, i) => `--SmartThemeCheckboxBgColor${"RGBA"[i]}: ${value}`) : []),
        `--blurStrength: ${theme.blur}`,
        `--shadowWidth: ${theme.shadowWidth}`,
        `--fontScale: ${theme.fontScale}`,
        `--sheldWidth: ${theme.chatWidth}vw`,
    ];
    return `:root {\n${declarations.map(declaration => `    ${declaration} !important;`).join("\n")}\n}`;
}
