import { Popup, POPUP_TYPE } from "../st/host.js";
import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { h } from "./controls.js";

/**
 * Asks for a line of text, in a popup that themes can't make unreadable.
 *
 * @param {string} title
 * @param {string} text
 * @param {string} value To start with.
 * @returns {Promise<string?>} `null` if cancelled.
 */
export async function askText(title, text, value) {
    const popup = new Popup(h("div", {}, h("h3", {}, title), h("p", {}, text)), POPUP_TYPE.INPUT, value, { okButton: "OK", cancelButton: "Cancel" });
    popup.dlg.classList.add(PROTECTED_CLASS);
    const result = await popup.show();
    return typeof result === "string" ? result : null;
}
