import { getMessageBackground, parseCssColor } from "../style/theme-colors.js";
import { CharacterType } from "./STCharacter.js";

/**
 * @typedef {import("../style/theme-colors.js").Rgb} Rgb
 * @typedef {import("../style/theme-colors.js").ThemeColors} ThemeColors
 */

/** Backgrounds of a chat are in front of the general one. */
const WALLPAPER_IDS = ["bg_custom", "bg1"];
const SAMPLE_SIZE = 16;

/** @type {Map<string, import("../style/theme-colors.js").CssColor | null>} Average colors by URL; null while loading, or if it can't be read. */
const wallpapers = new Map();
/** @type {(() => void)[]} */
const listeners = [];
/** Tells everyone who depends on the theme's colors that they may have changed, like when a theme layer changes. */
export function notify() {
    // Loads it if it's new, so it's known when it's needed.
    getWallpaper();
    listeners.forEach(listener => listener());
}

/** @returns {string?} The URL of the current wallpaper. */
function getWallpaperUrl() {
    for (const id of WALLPAPER_IDS) {
        const element = document.getElementById(id);
        // Wallpapers fade, so the computed value can still be the old one.
        const image = element && (element.style.backgroundImage || getComputedStyle(element).backgroundImage);
        const url = image && image.match(/url\(["']?(.+?)["']?\)/)?.[1];
        if (url) {
            return url;
        }
    }
    return null;
}

/** @param {string} url */
async function loadWallpaper(url) {
    wallpapers.set(url, null);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SAMPLE_SIZE;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context?.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const data = context?.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data ?? [];
        const sum = [0, 0, 0];
        let alpha = 0;
        for (let i = 0; i < data.length; i += 4) {
            sum.forEach((_, channel) => sum[channel] += data[i + channel] * data[i + 3]);
            alpha += data[i + 3];
        }
        const average = sum.map(value => alpha > 0 ? Math.round(value / alpha) : 0);
        wallpapers.set(url, { rgb: [average[0], average[1], average[2]], alpha: alpha / 255 / (SAMPLE_SIZE * SAMPLE_SIZE) });
        notify();
    }
    catch {
        // Videos, or images of other sites. The backdrop without a wallpaper is used.
    }
}

/** @returns {import("../style/theme-colors.js").CssColor?} The average color of the wallpaper, or `null` if there's none or it isn't known (yet). */
function getWallpaper() {
    const url = getWallpaperUrl();
    if (!url) {
        return null;
    }
    if (!wallpapers.has(url)) {
        loadWallpaper(url);
    }
    return wallpapers.get(url) ?? null;
}

/** @returns {ThemeColors} The colors of SillyTavern's current theme (User Settings). */
export function readTheme() {
    const style = getComputedStyle(document.body);
    const read = (/** @type {string} */ name, /** @type {Rgb} */ rgb, alpha = 1) =>
        parseCssColor(style.getPropertyValue(`--SmartTheme${name}Color`)) ?? { rgb, alpha };
    const { classList } = document.body;
    return {
        chatStyle: classList.contains("bubblechat") ? "bubbles" : (classList.contains("documentstyle") ? "document" : "flat"),
        text: read("Body", [220, 220, 210]),
        italics: read("Em", [145, 145, 145]),
        quotes: read("Quote", [225, 138, 36]),
        underline: read("Underline", [188, 231, 207]),
        shadow: read("Shadow", [0, 0, 0], 0.5),
        border: read("Border", [0, 0, 0], 0.5),
        panels: read("BlurTint", [23, 23, 23]),
        chat: read("ChatTint", [23, 23, 23]),
        userMessage: read("UserMesBlurTint", [0, 0, 0], 0.3),
        characterMessage: read("BotMesBlurTint", [60, 60, 60], 0.3),
        wallpaper: getWallpaper(),
    };
}

/** @param {import("./STCharacter.js").STCharacter} stChar */
export const isUser = (stChar) => stChar.type === CharacterType.PERSONA;

/**
 * What text of someone is shown on, for making it readable.
 *
 * @param {import("./STCharacter.js").STCharacter} stChar
 * @returns {{ background: Rgb, showsBubbles: boolean }}
 */
export function getTextBackground(stChar) {
    const theme = readTheme();
    return { background: getMessageBackground(theme, isUser(stChar)), showsBubbles: theme.chatStyle === "bubbles" };
}

/**
 * @param {() => void} listener Called when the theme's colors may have changed.
 */
export function onThemeChanged(listener) {
    if (listeners.length === 0) {
        getWallpaper();
        new MutationObserver(notify).observe(document.documentElement, { attributeFilter: ["style"] });
        const watchWallpaper = new MutationObserver(notify);
        for (const id of WALLPAPER_IDS) {
            const element = document.getElementById(id);
            if (element) {
                watchWallpaper.observe(element, { attributeFilter: ["style", "class"] });
            }
        }
        let lastClasses = document.body.className;
        new MutationObserver(() => {
            // Only what changes the chat style, as body classes change for other reasons too.
            const classes = document.body.className;
            const styleOf = (/** @type {string} */ value) => value.match(/bubblechat|documentstyle/g)?.join() ?? "";
            if (styleOf(classes) !== styleOf(lastClasses)) {
                notify();
            }
            lastClasses = classes;
        }).observe(document.body, { attributeFilter: ["class"] });
    }
    listeners.push(listener);
}
