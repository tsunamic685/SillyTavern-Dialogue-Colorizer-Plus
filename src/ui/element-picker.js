import { closeQuietly } from "./dock.js";
import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { describeSelector, PARTS } from "../theme/css-values.js";
import { h } from "./controls.js";

/** Classes that only lay things out, or belong to this extension, which make poor selectors. */
const UTILITY_CLASS = /^(flex|align|justify|margin|padding|wide|width|height|text-|displayNone|opacity|interactable|hoverglow|fa-|fa$|xdc-|dc-|ui-|mes_text_)/i;

/** Parts that match nearly everything, so they're never what was picked. */
const TOO_BROAD = new Set(["*", ":root"]);

/**
 * @param {Element} element
 * @returns {string?} A selector for elements like this one; `null` if there's no good one.
 */
export function getSelectorFor(element) {
    const part = PARTS.find(({ selector }) => !TOO_BROAD.has(selector) && element.matches(selector));
    if (part) {
        return part.selector;
    }
    if (element.id && /^[A-Za-z][\w-]*$/.test(element.id) && !/\d{3,}/.test(element.id)) {
        return `#${element.id}`;
    }
    const classes = [...element.classList].filter(name => /^[A-Za-z_][\w-]*$/.test(name) && !UTILITY_CLASS.test(name));
    if (classes.length > 0) {
        return classes.slice(0, 2).map(name => `.${name}`).join("");
    }
    return null;
}

/**
 * @param {Element} element
 * @returns {{ selector: string, label: string, count: number }[]} What could be meant: it, and what it's in.
 */
export function getCandidates(element) {
    /** @type {{ selector: string, label: string, count: number }[]} */
    const candidates = [];
    for (let current = /** @type {Element?} */ (element); current && current !== document.body && candidates.length < 5; current = current.parentElement) {
        const selector = getSelectorFor(current);
        if (selector && !candidates.some(candidate => candidate.selector === selector)) {
            let count = 0;
            try {
                count = document.querySelectorAll(selector).length;
            }
            catch {
                continue;
            }
            candidates.push({ selector, label: describeSelector(selector) ?? selector, count });
        }
    }
    return candidates;
}

/**
 * Lets the user click something on the page. Open popups are closed meanwhile, as they keep the page from being
 * clicked, and opened again afterwards; a docked editor stays.
 *
 * @returns {Promise<Element?>} `null` if cancelled with Escape or a right click.
 */
export function pickElement() {
    // Docked editors don't keep the page from being clicked, so they stay.
    const dialogs = /** @type {HTMLDialogElement[]} */ ([...document.querySelectorAll("dialog[open]")]).filter(dialog => dialog.matches(":modal"));
    dialogs.forEach(closeQuietly);

    const box = h("div", { class: "dc-pick-box" });
    const label = h("div", { class: "dc-pick-label" });
    const banner = h("div", { class: "dc-pick-banner" }, "Click a part of the page to style it. Escape cancels.");
    const overlay = h("div", { class: `dc-pick-overlay ${PROTECTED_CLASS}` }, box, label, banner);
    document.body.append(overlay);

    /** @param {number} x @param {number} y */
    const elementAt = (x, y) => document.elementsFromPoint(x, y).find(element => !overlay.contains(element) && element !== document.documentElement) ?? null;

    /** @type {Element?} */
    let hovered = null;
    return new Promise(resolve => {
        const finish = (/** @type {Element?} */ element) => {
            overlay.remove();
            document.removeEventListener("keydown", onKey, true);
            dialogs.forEach(dialog => dialog.showModal());
            resolve(element);
        };
        const onKey = (/** @type {KeyboardEvent} */ event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                finish(null);
            }
        };
        overlay.addEventListener("pointermove", (event) => {
            hovered = elementAt(event.clientX, event.clientY);
            box.hidden = label.hidden = !hovered;
            if (!hovered) {
                return;
            }
            const rect = hovered.getBoundingClientRect();
            Object.assign(box.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
            const selector = getSelectorFor(hovered);
            label.textContent = selector ? describeSelector(selector) ?? selector : hovered.tagName.toLowerCase();
            Object.assign(label.style, { left: `${Math.max(0, rect.left)}px`, top: `${Math.max(0, rect.top - 22)}px` });
        });
        overlay.addEventListener("click", (event) => {
            event.preventDefault();
            finish(elementAt(event.clientX, event.clientY));
        });
        overlay.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            finish(null);
        });
        document.addEventListener("keydown", onKey, true);
    });
}

/** @type {HTMLStyleElement?} */
let highlightSheet = null;
/** @type {ReturnType<typeof setTimeout>?} */
let highlightTimer = null;

/**
 * Outlines what a selector matches on the page, outside of the extension's popups.
 *
 * @param {string} selector A selector list; states like `:hover` are left out, so the parts are shown as they are.
 * @param {number=} duration In ms; until {@link clearHighlight} if not given.
 * @returns {number} How many there are, or -1 if the selector isn't valid.
 */
export function highlightParts(selector, duration) {
    clearHighlight();
    const plain = selector.replace(/:(hover|focus|focus-visible|focus-within|active|visited)(?![\w-])/gi, "").trim() || "*";
    let count = 0;
    try {
        count = [...document.querySelectorAll(plain)].filter(element => !element.closest(`.${PROTECTED_CLASS}`)).length;
    }
    catch {
        return -1;
    }
    highlightSheet = document.createElement("style");
    highlightSheet.id = "xdc-part-highlight";
    // Fails quietly on selectors the browser doesn't understand here, as `:root` was already checked above.
    highlightSheet.textContent = `@scope (:root) to (.${PROTECTED_CLASS}) { :is(${plain}):not(html, body) { outline: 2px dashed #ffcc00 !important; outline-offset: -2px !important; } }`;
    document.body.append(highlightSheet);
    if (duration) {
        highlightTimer = setTimeout(clearHighlight, duration);
    }
    return count;
}

export function clearHighlight() {
    if (highlightTimer) {
        clearTimeout(highlightTimer);
        highlightTimer = null;
    }
    highlightSheet?.remove();
    highlightSheet = null;
}
