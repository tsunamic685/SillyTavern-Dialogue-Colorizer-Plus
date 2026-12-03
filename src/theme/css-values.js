import { THEME_COLORS } from "./schema.js";

/**
 * What the visual CSS editor knows about properties and parts of SillyTavern. Anything else is still edited as text.
 *
 * @typedef {"color" | "length" | "shadow" | "select" | "number" | "font" | "animation" | "text"} ValueKind
 *
 * @typedef {object} PropertyInfo
 * @property {string} name
 * @property {string} label
 * @property {string} group
 * @property {ValueKind} kind
 * @property {string[]=} options For `select`.
 * @property {string} example A value to start from when it's added.
 * @property {string=} hint What it does, in plain words.
 * @property {boolean=} inset Shadows of boxes can be inset, and spread.
 */

/** @type {PropertyInfo[]} */
export const PROPERTIES = [
    { name: "color", label: "Text color", group: "Text", kind: "color", hint: "Color of the text.", example: "var(--SmartThemeBodyColor)" },
    { name: "font-family", label: "Font", group: "Text", kind: "font", hint: "The font of the text. It has to be installed, or imported by the theme.", example: "inherit" },
    { name: "font-size", label: "Text size", group: "Text", kind: "length", hint: "How big the text is. 1em is the size it would have anyway.", example: "1em" },
    { name: "font-weight", label: "Weight", group: "Text", kind: "select", options: ["normal", "bold", "300", "500", "600", "800", "900"], hint: "How thick the letters are: normal, bold, or a number from 100 to 900.", example: "bold" },
    { name: "font-style", label: "Style", group: "Text", kind: "select", options: ["normal", "italic"], hint: "Slanted (italic) or upright letters.", example: "italic" },
    { name: "letter-spacing", label: "Letter spacing", group: "Text", kind: "length", hint: "Extra room between letters.", example: "1px" },
    { name: "text-transform", label: "Letter case", group: "Text", kind: "select", options: ["none", "uppercase", "lowercase", "capitalize"], hint: "Shows the text in capitals or small letters, whatever was typed.", example: "uppercase" },
    { name: "line-height", label: "Line spacing", group: "Text", kind: "text", hint: "Room between lines: 1.5 is one and a half times the text size.", example: "1.5" },
    { name: "text-align", label: "Alignment", group: "Text", kind: "select", options: ["left", "center", "right", "justify"], hint: "Where lines start: left, in the middle, right, or stretched to both edges.", example: "justify" },
    { name: "text-decoration", label: "Underline / strike", group: "Text", kind: "select", options: ["none", "underline", "line-through", "underline dotted"], hint: "Lines under or through the text.", example: "underline" },
    { name: "text-shadow", label: "Text glow / shadow", group: "Text", kind: "shadow", hint: "Shadows or glows behind the letters. One with no offset and some blur glows.", example: "0 0 6px var(--SmartThemeQuoteColor)" },
    { name: "background-color", label: "Background", group: "Background", kind: "color", hint: "The fill behind the content. The last number of rgba() is how solid it is, from 0 to 1.", example: "rgba(0, 0, 0, 0.5)" },
    { name: "background-image", label: "Image or gradient", group: "Background", kind: "text", hint: "A picture, as url(\u2026), or a gradient, drawn over the background color.", example: "linear-gradient(to bottom, rgba(0, 0, 0, 0.4), transparent)" },
    { name: "backdrop-filter", label: "Blur behind", group: "Background", kind: "text", hint: "Blurs whatever shows through a see-through background. Costs GPU, especially in Firefox.", example: "blur(10px)" },
    { name: "opacity", label: "Opacity", group: "Background", kind: "number", hint: "How visible the whole part is, from 0 (invisible) to 1.", example: "0.9" },
    { name: "border-style", label: "Border style", group: "Border", kind: "select", options: ["none", "solid", "dashed", "dotted", "double"], hint: "The line around the box. It needs a border width above 0 to show.", example: "solid" },
    { name: "border-width", label: "Border width", group: "Border", kind: "length", hint: "How thick the line around the box is.", example: "1px" },
    { name: "border-color", label: "Border color", group: "Border", kind: "color", hint: "The color of the line around the box.", example: "var(--SmartThemeBorderColor)" },
    { name: "border-radius", label: "Corner rounding", group: "Border", kind: "length", hint: "Rounds the corners. Half of the box's size makes a circle.", example: "0" },
    { name: "outline", label: "Outline", group: "Border", kind: "text", hint: "A line outside the border, which takes up no room: width, style and color.", example: "1px solid var(--SmartThemeBorderColor)" },
    { name: "box-shadow", label: "Box glow / shadow", group: "Effects", kind: "shadow", inset: true, hint: "Shadows or glows around the box. Inside puts them within it instead.", example: "0 0 6px var(--SmartThemeQuoteColor)" },
    { name: "filter", label: "Filter", group: "Effects", kind: "text", hint: "Changes how it looks, like brightness(1.2), saturate(0.5) or blur(2px).", example: "brightness(1.1)" },
    { name: "transform", label: "Scale / rotate / move", group: "Effects", kind: "text", hint: "Grows, turns or moves it, without moving anything around it.", example: "scale(1.02)" },
    { name: "transition", label: "Smooth changes", group: "Effects", kind: "text", hint: "Makes changes, like a hovered look, happen gradually instead of at once.", example: "all 0.3s ease" },
    { name: "animation", label: "Animation", group: "Effects", kind: "animation", hint: "Plays an animation that the CSS defines with @keyframes.", example: "" },
    { name: "padding", label: "Inner spacing", group: "Spacing", kind: "length", hint: "Room between the box's edge and its content.", example: "8px" },
    { name: "margin", label: "Outer spacing", group: "Spacing", kind: "length", hint: "Room outside the box, between it and what's around it.", example: "0" },
    { name: "width", label: "Width", group: "Spacing", kind: "length", hint: "How wide it is.", example: "100%" },
    { name: "height", label: "Height", group: "Spacing", kind: "length", hint: "How tall it is. auto fits the content.", example: "auto" },
    { name: "max-width", label: "Largest width", group: "Spacing", kind: "length", hint: "It never gets wider than this.", example: "100%" },
    { name: "display", label: "Shown (none hides it)", group: "Spacing", kind: "select", options: ["none", "block", "flex", "inline", "inline-block"], hint: "none hides it completely. The others change how it's laid out, which can break SillyTavern's layout.", example: "none" },
];

/** Variables of SillyTavern that work like settings, for `:root`. */
export const VARIABLES = /** @type {PropertyInfo[]} */ ([
    { name: "--avatar-base-width", label: "Avatar width", group: "Page", kind: "length", hint: "How wide avatars are, next to messages and in lists.", example: "50px" },
    { name: "--avatar-base-height", label: "Avatar height", group: "Page", kind: "length", hint: "How tall avatars are, next to messages and in lists.", example: "50px" },
    { name: "--avatar-base-border-radius", label: "Avatar rounding", group: "Page", kind: "length", hint: "How round the corners of avatars are.", example: "2px" },
    { name: "--mainFontFamily", label: "Main font", group: "Page", kind: "font", hint: "The font of almost all text in SillyTavern.", example: "\"Noto Sans\", sans-serif" },
    { name: "--monoFontFamily", label: "Code font", group: "Page", kind: "font", hint: "The font of code blocks.", example: "\"Noto Sans Mono\", monospace" },
    { name: "--avatar-base-border-radius-rounded", label: "Corners of rounded avatars", group: "Page", kind: "length", hint: "How round the corners are when the avatar shape is Rounded.", example: "10px" },
    { name: "--animation-duration", label: "Speed of menus opening", group: "Page", kind: "text", hint: "How long menus take to open and close, like 125ms. 0ms turns it off.", example: "125ms" },
    { name: "--mes-right-spacing", label: "Space right of messages", group: "Page", kind: "length", hint: "Room to the right of each message.", example: "30px" },
]);

const PROPERTY_BY_NAME = new Map([...PROPERTIES, ...VARIABLES].map(info => [info.name, info]));

/**
 * @param {string} name
 * @returns {PropertyInfo} Unknown ones are edited as text.
 */
export function getPropertyInfo(name) {
    const known = PROPERTY_BY_NAME.get(name.startsWith("--") ? name : name.toLowerCase());
    if (known) {
        return known;
    }
    const kind = /(^|-)color$/i.test(name) ? "color" : (/shadow$/i.test(name) ? "shadow" : "text");
    return { name, label: name, group: "Other", kind, example: "", inset: name === "box-shadow" };
}

/**
 * @typedef {object} Part
 * @property {string} label
 * @property {string} selector
 * @property {string=} hint
 */

/** Parts of SillyTavern with a name, in the order they're offered. */
export const PARTS = /** @type {Part[]} */ ([
    { label: "Page values", selector: ":root", hint: "Sizes and fonts SillyTavern uses everywhere." },
    { label: "Everything", selector: "*" },
    { label: "Messages", selector: ".mes" },
    { label: "Message boxes", selector: ".mes_block" },
    { label: "Message text", selector: ".mes_text" },
    { label: "Your messages", selector: ".mes[is_user=\"true\"]" },
    { label: "Character messages", selector: ".mes[is_user=\"false\"]" },
    { label: "Names", selector: ".name_text" },
    { label: "Avatars", selector: ".avatar img" },
    { label: "Italics", selector: ".mes_text em" },
    { label: "Quotes", selector: ".mes_text q" },
    { label: "Message buttons", selector: ".mes_buttons" },
    { label: "Top bar", selector: "#top-bar" },
    { label: "Input box", selector: "#send_form" },
    { label: "Side panels", selector: "#right-nav-panel, #left-nav-panel" },
    { label: "Menus", selector: ".drawer-content" },
    { label: "Buttons", selector: ".menu_button" },
    { label: "Text fields", selector: ".text_pole" },
    { label: "Popups", selector: ".popup" },
]);

/** Other selectors that mean the same as a part. */
const PART_ALIASES = /** @type {Record<string, string>} */ ({ em: "Italics (everywhere)", q: "Quotes (everywhere)", body: "Page", ".mes_text i": "Italics" });

/** @param {string} selector */
const normalizeSelector = (selector) => selector.replace(/\s+/g, " ").replace(/\s*([,>+~])\s*/g, "$1").replace(/'/g, "\"").trim();

/**
 * @param {string} selector
 * @returns {string?} A name people understand; `null` if it has none.
 */
export function describeSelector(selector) {
    const normalized = normalizeSelector(selector);
    const hover = /:hover$/.exec(normalized);
    const base = hover ? normalized.slice(0, -":hover".length) : normalized;
    const part = PARTS.find(({ selector: known }) => normalizeSelector(known) === base);
    const label = part?.label ?? PART_ALIASES[base] ?? null;
    return label && (hover ? `${label}, when hovered` : label);
}

/**
 * @param {string} value
 * @returns {string[]} Split at top-level commas.
 */
export function splitList(value) {
    /** @type {string[]} */
    const parts = [];
    let depth = 0;
    let current = "";
    for (const char of value) {
        if (char === "(") {
            depth++;
        }
        else if (char === ")") {
            depth = Math.max(0, depth - 1);
        }
        if (char === "," && depth === 0) {
            parts.push(current.trim());
            current = "";
        }
        else {
            current += char;
        }
    }
    if (current.trim()) {
        parts.push(current.trim());
    }
    return parts;
}

/**
 * @param {string} value
 * @returns {string[]} Split at top-level whitespace.
 */
function splitWords(value) {
    /** @type {string[]} */
    const words = [];
    let depth = 0;
    let current = "";
    for (const char of value.trim()) {
        if (char === "(") {
            depth++;
        }
        else if (char === ")") {
            depth = Math.max(0, depth - 1);
        }
        if (/\s/.test(char) && depth === 0) {
            if (current) {
                words.push(current);
            }
            current = "";
        }
        else {
            current += char;
        }
    }
    if (current) {
        words.push(current);
    }
    return words;
}

/**
 * @typedef {object} Length
 * @property {number} number
 * @property {string} unit
 */

/**
 * @param {string} value
 * @returns {Length?} `null` if it isn't one plain length, like `calc()` or several values.
 */
export function parseLength(value) {
    const match = /^(-?\d*\.?\d+)(px|em|rem|%|vw|vh)?$/i.exec(value.trim());
    if (!match) {
        return null;
    }
    const number = Number(match[1]);
    // A unitless length is only valid when it's 0.
    return match[2] || number === 0 ? { number, unit: match[2]?.toLowerCase() ?? "px" } : null;
}

/** What the units of lengths mean. */
export const UNIT_HINTS = /** @type {Record<string, string>} */ ({
    px: "px: pixels of the screen.",
    em: "em: times the size of this text.",
    rem: "rem: times the size of the page's main text.",
    "%": "%: a share of the box around it.",
    vw: "vw: a share of the window's width, from 0 to 100.",
    vh: "vh: a share of the window's height, from 0 to 100.",
});

/** @param {Length} length */
export const formatLength = ({ number, unit }) => number === 0 ? "0" : `${Number(number.toFixed(3))}${unit}`;

/**
 * @typedef {object} Shadow
 * @property {Length} x
 * @property {Length} y
 * @property {Length} blur
 * @property {Length} spread
 * @property {string} color
 * @property {boolean} inset
 */

/**
 * @param {string} value
 * @returns {Shadow[]?} `null` if it can't be shown as separate shadows, like when lengths use `var()`.
 */
export function parseShadows(value) {
    const trimmed = value.trim();
    if (/^(none|unset|initial|inherit)$/i.test(trimmed) || trimmed === "") {
        return [];
    }
    /** @type {Shadow[]} */
    const shadows = [];
    for (const part of splitList(trimmed)) {
        /** @type {Length[]} */
        const lengths = [];
        let color = "";
        let inset = false;
        for (const word of splitWords(part)) {
            const length = parseLength(word);
            if (length && !color) {
                lengths.push(length);
            }
            else if (/^inset$/i.test(word)) {
                inset = true;
            }
            else if (!color && !length) {
                color = word;
            }
            else {
                return null;
            }
        }
        if (lengths.length < 2 || lengths.length > 4) {
            return null;
        }
        const zero = { number: 0, unit: "px" };
        shadows.push({ x: lengths[0], y: lengths[1], blur: lengths[2] ?? zero, spread: lengths[3] ?? zero, color: color || "currentColor", inset });
    }
    return shadows;
}

/**
 * @param {Shadow[]} shadows
 * @param {boolean} withSpread Only boxes have a spread.
 * @returns {string}
 */
export function formatShadows(shadows, withSpread) {
    if (shadows.length === 0) {
        return "none";
    }
    return shadows.map(({ x, y, blur, spread, color, inset }) => [
        ...(inset ? ["inset"] : []), formatLength(x), formatLength(y), formatLength(blur),
        ...(withSpread && spread.number !== 0 ? [formatLength(spread)] : []), color,
    ].join(" ")).join(", ");
}

/** The theme's colors, as the variables CSS can use so it follows the theme. */
export const THEME_COLOR_VARIABLES = THEME_COLORS.map(({ label, variable }) => ({ label, value: `var(${variable})` }));

/**
 * @param {string} value
 * @returns {string?} The label of the theme color it is; `null` if it's another color.
 */
export function describeThemeColor(value) {
    const normalized = value.replace(/\s+/g, "");
    return THEME_COLOR_VARIABLES.find(color => color.value === normalized)?.label ?? null;
}

/**
 * @param {import("./css-model.js").CssItem[]} items
 * @returns {string[]} The names of the animations the CSS defines.
 */
export function listKeyframes(items) {
    return items.filter(item => item.kind === "at" && /^(-webkit-)?keyframes$/.test(item.name)).map(item => item.prelude);
}

/** A glow that comes and goes, added as an animation preset. Uses the element's own text color by default. */
export const GLOW_PRESET = {
    name: "dc-glow-pulse",
    keyframes: "@keyframes dc-glow-pulse {\n    0%, 100% { text-shadow: 0 0 1px currentColor, 0 0 12px currentColor; }\n    50% { text-shadow: 0 0 0 transparent; }\n}",
    value: "dc-glow-pulse 5s ease-in-out infinite",
};

/**
 * @param {string} css
 * @returns {string[]} The sites the CSS loads files from, like fonts and images.
 */
export function listOutsideSites(css) {
    const sites = new Set();
    for (const match of css.matchAll(/(?:url\(\s*["']?|@import\s+["'])\s*(https?:)?\/\/([^/"')\s]+)/gi)) {
        sites.add(match[2].toLowerCase());
    }
    return [...sites];
}
