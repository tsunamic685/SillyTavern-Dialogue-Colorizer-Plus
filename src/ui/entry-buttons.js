import { getCharacterBeingEdited, getCurrentPersona } from "../st/events.js";
import { h } from "./controls.js";

/**
 * Adds the buttons that open the editor: next to "Add to Favorites" on character cards, and in the persona panel.
 *
 * @param {(stChar: import("../st/STCharacter.js").STCharacter) => void} open
 * @param {(message: string, type: "warning") => void} notify
 */
export function addEntryButtons(open, notify) {
    /**
     * @param {string} id
     * @param {string} title
     * @param {() => import("../st/STCharacter.js").STCharacter?} getCharacter
     * @param {string} missing
     */
    const createEntryButton = (id, title, getCharacter, missing) => {
        const button = h("div", { id, class: "menu_button fa-solid fa-palette interactable", title, tabIndex: 0, role: "button", "aria-label": title });
        button.addEventListener("click", () => {
            const stChar = getCharacter();
            if (stChar) {
                open(stChar);
            }
            else {
                notify(missing, "warning");
            }
        });
        return button;
    };

    // Hidden by style.css while creating a character, which has no avatar file to attach a style to yet.
    document.getElementById("favorite_button")?.insertAdjacentElement("afterend",
        createEntryButton("xdc-char_editor_button", "Dialogue Style", getCharacterBeingEdited, "Select a saved character first."));
    document.getElementById("persona_rename_button")?.insertAdjacentElement("beforebegin",
        createEntryButton("xdc-persona_editor_button", "Dialogue Style", getCurrentPersona, "Your current avatar isn't a saved persona."));
}
