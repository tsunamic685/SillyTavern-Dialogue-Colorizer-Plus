import { clearHighlight } from "./element-picker.js";
import { listGlobalThemeNames, saveGlobalTheme, toThemeName } from "../st/global-themes.js";
import { power_user, Popup, POPUP_TYPE } from "../st/host.js";
import { fromStTheme, sanitizeTheme } from "../theme/schema.js";
import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { createButton, createHoldButton, h } from "./controls.js";
import { createDock } from "./dock.js";
import { createThemeControls } from "./theme-controls.js";

/**
 * @typedef {import("../theme/schema.js").Theme} Theme
 * @typedef {import("../st/theme-layer.js").ThemeLayer} ThemeLayer
 */

/**
 * Asks for the name of a new global theme until it's one that isn't taken.
 *
 * @param {string} suggestion
 * @returns {Promise<string?>} `null` if cancelled.
 */
export async function askThemeName(suggestion) {
    let value = suggestion;
    let problem = "";
    for (;;) {
        const content = h("div", {}, h("h3", {}, "Name of the new theme"),
            h("p", {}, "It's saved as a normal SillyTavern theme, listed in User Settings → UI Theme."),
            problem ? h("p", { class: "dc-hint dc-hint-warn" }, problem) : null);
        const popup = new Popup(content, POPUP_TYPE.INPUT, value, { okButton: "Save", cancelButton: "Cancel" });
        popup.dlg.classList.add("dc-name-popup", PROTECTED_CLASS);
        const result = await popup.show();
        if (typeof result !== "string") {
            return null;
        }
        const name = toThemeName(result);
        if (name && !listGlobalThemeNames().includes(name)) {
            return name;
        }
        value = name || suggestion;
        problem = name ? `There's already a theme named “${name}”. Choose another name; existing themes are never replaced.` : "Enter a name.";
    }
}

/**
 * Makes a new global theme: a preview until it's saved as a normal SillyTavern theme.
 *
 * @param {ThemeLayer} themeLayer
 * @param {(message: string, type: "error" | "success") => void} notify
 */
async function openGlobalThemeEditor(themeLayer, notify) {
    /** Who shows the preview. */
    const owner = {};
    const start = fromStTheme(power_user);
    let theme = structuredClone(start);
    /** @type {Popup?} */
    let popup = null;
    const { element, controls } = createThemeControls({
        get: () => theme,
        change: (update) => {
            const next = structuredClone(theme);
            update(next);
            theme = sanitizeTheme(next);
            themeLayer.setPreview(owner, theme);
            controls.forEach(control => control.sync());
        },
        notify,
    });
    const save = createButton("fa-floppy-disk", "Save as global theme…", "Save it as a new SillyTavern theme and switch to it.", async () => {
        const name = await askThemeName("");
        if (!name) {
            return;
        }
        try {
            await saveGlobalTheme(theme, name);
            notify(`Saved and switched to the theme “${name}”.`, "success");
            await popup?.completeAffirmative();
        }
        catch (error) {
            notify(error?.message ?? String(error), "error");
        }
    });
    const compare = createHoldButton("fa-code-compare", "Compare", "Hold to see your current theme.", held => themeLayer.compare(held ? null : undefined));
    const undo = createButton("fa-rotate-left", "Undo changes", "Go back to your current theme, as it was when this opened.", () => {
        theme = structuredClone(start);
        themeLayer.setPreview(owner, theme);
        controls.forEach(control => control.sync());
    });
    for (const button of [compare, undo]) {
        button.classList.add("dc-safe-button");
    }
    const actions = h("div", { class: "dc-button-row dc-editor-actions" }, compare, undo);
    const content = h("div", { class: "dc-editor" },
        h("div", { class: "dc-editor-header" }, h("h3", { class: "dc-editor-title" }, "New theme"), actions),
        h("small", { class: "dc-hint" }, "Starts from your current theme, its Custom CSS included, and is only a preview until you save it. Closing without saving changes nothing."),
        element,
        h("div", { class: "dc-button-row" }, save));

    popup = new Popup(content, POPUP_TYPE.TEXT, "", { okButton: "Close", wide: true, large: false, allowVerticalScrolling: true, leftAlign: true });
    popup.dlg.classList.add("dc-editor-popup", "dc-theme-popup", PROTECTED_CLASS);
    // The preview shows what's saved: without the Custom CSS too.
    themeLayer.setPreview(owner, theme);
    /** @type {import("./dock.js").Dock?} */
    let dock = null;
    const endProtection = themeLayer.protect();
    try {
        const shown = popup.show();
        dock = createDock(popup.dlg);
        actions.prepend(dock.button);
        dock.restore();
        await shown;
    }
    finally {
        endProtection();
        clearHighlight();
        dock?.destroy();
        themeLayer.compare(undefined);
        themeLayer.setPreview(owner, undefined);
    }
}

/**
 * Adds a button next to SillyTavern's own theme buttons in User Settings.
 *
 * @param {ThemeLayer} themeLayer
 * @param {(message: string, type: "error" | "success") => void} notify
 */
export function addGlobalThemeButton(themeLayer, notify) {
    const anchor = document.getElementById("ui-preset-save-button");
    if (!anchor || document.getElementById("xdc-global-theme-button")) {
        return;
    }
    const button = h("div", { id: "xdc-global-theme-button", class: "menu_button margin0", title: "Make a new theme with Dialogue Colorizer", role: "button", tabIndex: 0 },
        h("i", { class: "fa-solid fa-palette" }));
    let isOpen = false;
    const open = async () => {
        if (isOpen) {
            return;
        }
        isOpen = true;
        try {
            await openGlobalThemeEditor(themeLayer, notify);
        }
        finally {
            isOpen = false;
        }
    };
    button.addEventListener("click", open);
    button.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
        }
    });
    anchor.after(button);
}
