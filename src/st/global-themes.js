import { PROTECTED_CLASS } from "./theme-layer.js";
import { toStTheme } from "../theme/schema.js";
import { power_user, saveSettingsDebounced } from "./host.js";

/** @typedef {import("../theme/schema.js").Theme} Theme */

/** @returns {string[]} The names of SillyTavern's themes, as its theme menu lists them. */
export function listGlobalThemeNames() {
    return [...document.querySelectorAll("#themes option")].map(option => /** @type {HTMLOptionElement} */ (option).value);
}

/**
 * @param {any} value
 * @returns {string} Empty if nothing is left. Theme names become file names.
 */
export function toThemeName(value) {
    return typeof value === "string" ? value.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
}

/**
 * @param {() => boolean} isDone
 * @param {number} timeout ms
 */
async function waitFor(isDone, timeout) {
    const end = Date.now() + timeout;
    while (!isDone()) {
        if (Date.now() > end) {
            return false;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    return true;
}

/**
 * Saves a theme as a normal SillyTavern theme, which keeps working without this extension. It goes through
 * SillyTavern's own import, which saves the file and lists it right away, and never replaces an existing theme.
 * Its own CSS becomes its Custom CSS, which replaces the current one when it's picked, as with any theme.
 *
 * @param {Theme} theme
 * @param {string} name From {@link toThemeName}.
 * @param {{ apply: boolean }} options Whether to switch to it, as if picked in SillyTavern's theme menu.
 * @throws {Error} With a message for the user.
 */
export async function saveGlobalTheme(theme, name, { apply }) {
    const select = /** @type {HTMLSelectElement?} */ (document.getElementById("themes"));
    const input = /** @type {HTMLInputElement?} */ (document.getElementById("ui_preset_import_file"));
    if (!select || !input) {
        throw new Error("SillyTavern's theme settings weren't found.");
    }
    if (listGlobalThemeNames().includes(name)) {
        throw new Error(`There's already a theme named “${name}”. Choose another name.`);
    }

    const previous = power_user.theme;
    const file = new File([JSON.stringify({ name, ...toStTheme(theme) })], `${name}.json`, { type: "application/json" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    // SillyTavern may ask first, like about @import lines; its popups stay readable whatever the theme does.
    const protect = new MutationObserver(records => records.flatMap(record => [...record.addedNodes])
        .forEach(node => node instanceof HTMLDialogElement && node.classList.add(PROTECTED_CLASS)));
    protect.observe(document.body, { childList: true });
    try {
        input.dispatchEvent(new Event("change"));
        // SillyTavern empties the input when it's done, saved or not, however long it asked for.
        await waitFor(() => !input.files?.length, 30 * 60 * 1000);
    }
    finally {
        protect.disconnect();
    }
    if (!listGlobalThemeNames().includes(name)) {
        throw new Error("SillyTavern didn't save the theme. Its message says why.");
    }

    if (apply) {
        select.value = name;
        select.dispatchEvent(new Event("change"));
    }
    else {
        // Importing makes it the theme of the next reload, without showing it.
        power_user.theme = previous;
        select.value = previous;
        saveSettingsDebounced();
    }
}

/**
 * Downloads a theme as a SillyTavern theme file, which SillyTavern's own import takes.
 *
 * @param {Theme} theme
 * @param {string} name
 */
export function exportThemeFile(theme, name) {
    const themeName = toThemeName(name) || "Theme";
    const blob = new Blob([JSON.stringify({ name: themeName, ...toStTheme(theme) }, null, 4)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${themeName}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
