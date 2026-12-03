import { createButton } from "./controls.js";

/** Below this width, SillyTavern's side panels cover the whole screen, as on phones. */
const NARROW = "(max-width: 1000px)";

/** Fired on the document when an editor moves, so what floats beside it can follow. */
export const DOCK_EVENT = "dc-dock-change";

const PREFERENCE_KEY = "dc-editor-docked";

/** Whether the last editor was docked, so the next one opens the same way. On this device only, like a window's size. */
let preferDocked = (() => {
    try {
        return localStorage.getItem(PREFERENCE_KEY) === "1";
    }
    catch {
        return false;
    }
})();

/** @param {boolean} value */
function setPreference(value) {
    preferDocked = value;
    try {
        localStorage.setItem(PREFERENCE_KEY, value ? "1" : "0");
    }
    catch {
        // Only a convenience.
    }
}

/**
 * Closes a dialog without SillyTavern's popup noticing. It would open it again as modal right away, after its
 * closing was cancelled once, like by "Save the theme?".
 *
 * @param {HTMLDialogElement} dialog
 */
export function closeQuietly(dialog) {
    const swallow = (/** @type {Event} */ event) => {
        if (event.target === dialog) {
            event.stopImmediatePropagation();
            document.removeEventListener("close", swallow, true);
        }
    };
    // Fired later, so it's caught on its way to the popup.
    document.addEventListener("close", swallow, true);
    dialog.close();
}

/**
 * @typedef {object} Dock
 * @property {HTMLElement} button Moves the editor to a side, and back.
 * @property {() => void} restore Docks it if the last editor was.
 * @property {() => void} destroy
 */

/**
 * Lets an editor move to a side of the page, so the chat can be seen while things are changed. Docked, the page can
 * be used as well: the chat scrolls, and menus open. When a side panel opens where the editor is, it moves to the
 * other side, or back to the middle if there's no room. On phones it takes the bottom half of the screen.
 *
 * @param {HTMLDialogElement} dialog The editor's popup, open.
 * @returns {Dock}
 */
export function createDock(dialog) {
    let docked = false;
    const listeners = new AbortController();
    const narrow = matchMedia(NARROW);
    const observer = new MutationObserver(() => place());
    for (const panel of document.querySelectorAll(".fillLeft, .fillRight")) {
        observer.observe(panel, { attributeFilter: ["class"] });
    }
    narrow.addEventListener("change", () => place(), { signal: listeners.signal });

    const button = createButton("fa-table-columns", "Side view", "", () => {
        setDocked(!docked);
        setPreference(docked);
    });
    button.classList.add("dc-safe-button");
    const icon = /** @type {HTMLElement} */ (button.querySelector("i"));
    const label = /** @type {HTMLElement} */ (button.querySelector("span"));

    function place() {
        if (!docked) {
            delete dialog.dataset.dcDock;
            return;
        }
        const left = !!document.querySelector(".fillLeft.openDrawer");
        const right = !!document.querySelector(".fillRight.openDrawer");
        // On phones, panels cover the whole screen, so the editor stays at the bottom, over them.
        const side = narrow.matches ? "bottom" : (!right ? "right" : (!left ? "left" : "middle"));
        if (dialog.dataset.dcDock !== side) {
            dialog.dataset.dcDock = side;
            document.dispatchEvent(new Event(DOCK_EVENT));
        }
    }

    function updateButton() {
        icon.className = `fa-solid ${docked ? "fa-window-maximize" : "fa-table-columns"}`;
        label.textContent = docked ? "Middle" : "Side view";
        button.title = docked
            ? "Back to the middle of the screen. Escape does the same."
            : "Move the editor to the side, so you can see the chat while you change things. The chat and menus can be used meanwhile.";
        button.setAttribute("aria-pressed", String(docked));
    }

    /**
     * Opens it again, modal or not. SillyTavern's popup isn't told it was closed: it would open it again as modal.
     *
     * @param {boolean} modal
     */
    function reopen(modal) {
        if (dialog.matches(":popover-open")) {
            dialog.hidePopover();
        }
        closeQuietly(dialog);
        if (modal) {
            dialog.removeAttribute("popover");
            dialog.showModal();
        }
        else {
            // A popover stays above the page, measured from the window, without keeping the page from being used.
            dialog.setAttribute("popover", "manual");
            dialog.show();
            dialog.showPopover();
        }
    }

    /** @param {boolean} value */
    function setDocked(value) {
        if (value === docked || !dialog.open || dialog.hasAttribute("closing")) {
            return;
        }
        const focused = document.activeElement;
        docked = value;
        reopen(!docked);
        dialog.classList.toggle("dc-docked", docked);
        place();
        updateButton();
        if (focused instanceof HTMLElement && dialog.contains(focused)) {
            focused.focus({ preventScroll: true });
        }
        document.dispatchEvent(new Event(DOCK_EVENT));
    }

    // Escape doesn't close an editor that isn't modal; it brings it back to the middle, where it does.
    dialog.addEventListener("keydown", (event) => {
        if (docked && event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            setDocked(false);
            setPreference(false);
        }
    }, { signal: listeners.signal });

    updateButton();

    return {
        button,
        restore: () => preferDocked && setDocked(true),
        destroy: () => {
            listeners.abort();
            if (dialog.matches(":popover-open")) {
                dialog.hidePopover();
            }
            dialog.removeAttribute("popover");
            observer.disconnect();
            dialog.classList.remove("dc-docked");
            delete dialog.dataset.dcDock;
        },
    };
}
