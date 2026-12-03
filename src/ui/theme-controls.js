import { AVATAR_STYLES, CHAT_STYLES, CHAT_WIDTH_RANGE, FONT_SCALE_RANGE, fromStTheme, MAX_BLUR, MAX_SHADOW_WIDTH, THEME_COLORS, toThemeColor } from "../theme/schema.js";
import { createButton, createCheckbox, createRange, createSelect, h } from "./controls.js";
import { createCssEditor } from "./css-editor.js";
import { createColorPicker } from "./color-picker.js";

/**
 * @typedef {import("../theme/schema.js").Theme} Theme
 * @typedef {import("./controls.js").Control} Control
 */

/** How the colors are grouped, by their keys. */
const COLOR_GROUPS = /** @type {[string, string[]][]} */ ([
    ["Text", ["text", "italics", "underline", "quotes"]],
    ["Backgrounds", ["panels", "chat", "userMessage", "characterMessage"]],
    ["Lines", ["shadow", "border"]],
]);

const CHAT_STYLE_NAMES = /** @type {Record<string, string>} */ ({ flat: "Flat", bubbles: "Bubbles", document: "Document" });
const AVATAR_STYLE_NAMES = /** @type {Record<string, string>} */ ({ round: "Circle", square: "Square", rounded: "Rounded", rectangle: "Rectangle" });

/**
 * @param {string} key
 * @param {string} label
 * @param {() => Theme} get
 * @param {(update: (theme: Theme) => void) => void} change
 * @returns {Control}
 */
function createColorControl(key, label, get, change) {
    const picker = createColorPicker((rgba) => {
        const value = toThemeColor(rgba, get().colors[key]);
        if (value !== get().colors[key]) {
            change(theme => theme.colors[key] = value);
        }
    });
    const sync = () => picker.set(get().colors[key]);
    sync();
    return { element: h("label", { class: "dc-theme-color" }, picker.element, h("span", {}, label)), sync };
}

/** @param {{ element: HTMLElement, refresh: () => void }} editor */
const toControl = ({ element, refresh }) => ({ element, sync: refresh });

/**
 * @param {(update: (theme: Theme) => void) => void} change
 * @param {(message: string, type: "error" | "success") => void} notify
 */
function importThemeFile(change, notify) {
    const input = h("input", { type: "file", accept: ".json,application/json" });
    input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) {
            return;
        }
        try {
            const parsed = JSON.parse(await file.text());
            if (parsed === null || typeof parsed !== "object" || !("main_text_color" in parsed || "custom_css" in parsed)) {
                throw new Error("It isn't a SillyTavern theme.");
            }
            const imported = fromStTheme(parsed);
            change(theme => Object.assign(theme, imported));
            notify(`Took over “${typeof parsed.name === "string" ? parsed.name : file.name}”. Nothing is saved until you save.`, "success");
        }
        catch (error) {
            notify(`The file couldn't be imported: ${error?.message ?? error}`, "error");
        }
    });
    input.click();
}

/**
 * The parts of a theme that can be edited: colors, layout, effects and CSS.
 *
 * @param {object} options
 * @param {() => Theme} options.get
 * @param {(update: (theme: Theme) => void) => void} options.change
 * @param {(message: string, type: "error" | "success") => void} options.notify
 * @returns {{ element: HTMLElement, controls: Control[] }}
 */
export function createThemeControls({ get, change, notify }) {
    /** @type {Control[]} */
    const controls = [];
    const add = (/** @type {Control} */ control) => {
        controls.push(control);
        return control.element;
    };
    const byKey = new Map(THEME_COLORS.map(color => [color.key, color]));
    const element = h("div", { class: "dc-theme-controls" },
        ...COLOR_GROUPS.map(([title, keys]) => h("div", { class: "dc-theme-group" },
            h("h4", {}, title),
            h("div", { class: "dc-theme-colors" }, ...keys.map(key => add(createColorControl(key, byKey.get(key)?.label ?? key, get, change)))))),
        h("div", { class: "dc-theme-group" },
            h("h4", {}, "Layout"),
            add(createSelect({
                label: "Chat style", title: "How messages are laid out.",
                options: Object.keys(CHAT_STYLES).map(style => /** @type {[string, string]} */ ([style, CHAT_STYLE_NAMES[style]])),
                get: () => get().chatStyle, set: (value) => change(theme => theme.chatStyle = value),
            })),
            add(createRange({
                label: "Chat width", title: "In percent of the window's width. Phones always use all of it.",
                min: CHAT_WIDTH_RANGE.min, max: CHAT_WIDTH_RANGE.max, step: 1, format: v => `${v}%`, get: () => get().chatWidth, set: (value) => change(theme => theme.chatWidth = value),
            })),
            add(createRange({
                label: "Text size", title: "Of all text, as SillyTavern's font scale.",
                min: FONT_SCALE_RANGE.min, max: FONT_SCALE_RANGE.max, step: 0.05, format: v => `${Math.round(v * 100)}%`, get: () => get().fontScale, set: (value) => change(theme => theme.fontScale = value),
            })),
            add(createSelect({
                label: "Avatar shape", title: "Rectangle also makes avatars bigger, in the chat and the character list.",
                options: Object.keys(AVATAR_STYLES).map(style => /** @type {[string, string]} */ ([style, AVATAR_STYLE_NAMES[style]])),
                get: () => get().avatarStyle, set: (value) => change(theme => theme.avatarStyle = value),
            })),
            add(createCheckbox({
                label: "Avatars next to messages", title: "Off hides them in the chat.",
                get: () => get().chatAvatars, set: (value) => change(theme => theme.chatAvatars = value),
            }))),
        h("div", { class: "dc-theme-group" },
            h("h4", {}, "Effects"),
            add(createRange({
                label: "Blur", title: "Of panels and messages. Blur costs a lot of GPU, especially in Firefox.",
                min: 0, max: MAX_BLUR, step: 1, format: v => `${v}px`, get: () => get().blur, set: (value) => change(theme => theme.blur = value),
            })),
            add(createCheckbox({
                label: "Shadows", title: "Off removes the shadows of text and panels, whatever their width.",
                get: () => get().shadows, set: (value) => change(theme => theme.shadows = value),
            })),
            add(createRange({
                label: "Text shadow", title: "How wide the shadow around text is.",
                min: 0, max: MAX_SHADOW_WIDTH, step: 1, format: v => `${v}px`, get: () => get().shadowWidth, set: (value) => change(theme => theme.shadowWidth = value),
            }))),
        h("div", { class: "dc-theme-group" },
            h("h4", {}, "CSS"),
            h("small", { class: "dc-hint" }, "Style any part of SillyTavern: borders, corners, glows, fonts, spacing. Saved as the theme's Custom CSS. "
                + "Sizes: px are pixels of the screen, em follow the text's size, and % is a share of the box around it."),
            add(toControl(createCssEditor({ get: () => get().css, set: (css) => change(theme => theme.css = css) })))),
        h("div", { class: "dc-button-row" },
            createButton("fa-file-import", "Import theme file…", "Take over the colors, layout, effects and CSS of a SillyTavern theme file (.json). Nothing is saved until you save.", () => importThemeFile(change, notify))));
    return { element, controls };
}
