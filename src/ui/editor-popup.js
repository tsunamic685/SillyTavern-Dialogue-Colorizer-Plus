import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { createDock } from "./dock.js";
import { clearHighlight } from "./element-picker.js";

/**
 * @typedef {import("../st/theme-layer.js").ThemeLayer} ThemeLayer
 * @typedef {import("../st/host.js").Popup} Popup
 */

/**
 * Shows an editor of styles or themes: kept apart from themes, and with Side view. Everything it set up is undone
 * when it closes, however it closes.
 *
 * @param {Popup} popup Not shown yet.
 * @param {ThemeLayer} themeLayer
 * @param {HTMLElement} actions Where its Side view button goes, first.
 * @returns {Promise<unknown>} The popup's result.
 */
export async function showEditorPopup(popup, themeLayer, actions) {
    popup.dlg.classList.add("dc-editor-popup", PROTECTED_CLASS);
    /** @type {import("./dock.js").Dock?} */
    let dock = null;
    const endProtection = themeLayer.protect();
    try {
        // Opened at once, so it can be docked right away.
        const shown = popup.show();
        dock = createDock(popup.dlg);
        actions.prepend(dock.button);
        dock.restore();
        return await shown;
    }
    finally {
        endProtection();
        clearHighlight();
        dock?.destroy();
        themeLayer.compare(undefined);
    }
}
