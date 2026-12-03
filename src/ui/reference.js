import { DOCK_EVENT } from "./dock.js";
import { ExColor } from "../lib/ExColor.js";
import { createButton, h } from "./controls.js";

/** Picks the average of this many pixels around the pointer, in each direction, so noise doesn't matter. */
const PICK_RADIUS = 1;
/** Narrower windows have no room next to the editor, so the picture is shown inside it. */
const MIN_FLOATING_WINDOW = 1000;
/** If there's less room to the left of the editor, the editor moves to the right. */
const MIN_FLOATING_WIDTH = 260;
const MARGIN = 8;

/**
 * Shows the full avatar of a character or persona, to pick colors from. Like SillyTavern's zoomed avatars, it's on the
 * left and can be moved.
 *
 * @param {object} options
 * @param {import("../st/STCharacter.js").STCharacter} options.stChar
 * @param {() => string} options.getTarget What a picked color is used for.
 * @param {(hex: string) => void} options.onPick
 * @returns {{ button: HTMLElement, panel: HTMLElement, refresh: () => void, destroy: () => void }}
 */
export function createReference({ stChar, getTarget, onPick }) {
    const swatch = h("span", { class: "dc-swatch" });
    const hexText = h("code", {}, "#000000");
    const picked = h("span", { class: "dc-reference-picked dc-reference-empty" }, swatch, hexText);
    const hint = h("small", { class: "dc-hint" });
    const imageWrapper = h("div", { class: "dc-reference-image" });
    const closeButton = createButton("fa-xmark", "", "Close", () => toggle());
    const bar = h("div", { class: "dc-reference-bar", title: "Drag to move" }, h("i", { class: "fa-solid fa-grip" }), closeButton);
    const panel = h("div", { class: "dc-reference" }, bar, imageWrapper, h("div", { class: "dc-reference-info" }, picked, hint));
    const button = createButton("fa-image", "Reference", "Show the avatar, to pick colors from.", () => toggle());
    panel.hidden = true;
    button.setAttribute("aria-pressed", "false");

    /** @type {CanvasRenderingContext2D?} */
    let pixels = null;
    const listeners = new AbortController();
    window.addEventListener("resize", () => !panel.hidden && place(), { signal: listeners.signal });
    document.addEventListener(DOCK_EVENT, () => !panel.hidden && place(), { signal: listeners.signal });
    startDragging();

    function toggle() {
        panel.hidden = !panel.hidden;
        button.setAttribute("aria-pressed", String(!panel.hidden));
        if (!panel.hidden && imageWrapper.children.length === 0) {
            load();
        }
        place();
        refresh();
    }

    /** Puts the panel to the left of the editor, or inside it if there's no room. */
    function place() {
        const dialog = /** @type {HTMLElement?} */ (panel.closest("dialog"));
        // Everything outside of the editor can't be clicked while it's open, and its own content can't leave it.
        // Popovers can, and are above it.
        // A docked editor keeps it inside, as the page beside it is wanted.
        const floats = !panel.hidden && !!dialog && !dialog.classList.contains("dc-docked") && typeof panel.showPopover === "function" && window.innerWidth >= MIN_FLOATING_WINDOW;
        if (panel.hasAttribute("popover") && panel.matches(":popover-open")) {
            panel.hidePopover();
        }
        panel.classList.toggle("dc-reference-floating", floats);
        panel.removeAttribute("popover");
        panel.removeAttribute("style");
        dialog?.classList.remove("dc-editor-right");
        if (!floats || !dialog) {
            return;
        }
        if (dialog.getBoundingClientRect().left < MIN_FLOATING_WIDTH + 2 * MARGIN) {
            dialog.classList.add("dc-editor-right");
        }
        panel.setAttribute("popover", "manual");
        panel.showPopover();
        panel.style.left = `${MARGIN}px`;
        panel.style.width = `${Math.round(dialog.getBoundingClientRect().left) - 2 * MARGIN}px`;
        panel.style.top = `${MARGIN}px`;
    }

    function startDragging() {
        bar.addEventListener("pointerdown", (event) => {
            if (event.target instanceof Element && event.target.closest(".menu_button")) {
                return;
            }
            event.preventDefault();
            bar.setPointerCapture(event.pointerId);
            const rect = panel.getBoundingClientRect();
            const offset = { x: event.clientX - rect.left, y: event.clientY - rect.top };
            const move = (/** @type {PointerEvent} */ moved) => {
                // The bar always stays on the screen, so it can be moved back.
                panel.style.left = `${Math.min(window.innerWidth - 60, Math.max(60 - rect.width, moved.clientX - offset.x))}px`;
                panel.style.top = `${Math.min(window.innerHeight - 40, Math.max(0, moved.clientY - offset.y))}px`;
            };
            const stop = () => {
                bar.removeEventListener("pointermove", move);
                bar.removeEventListener("pointerup", stop);
                bar.removeEventListener("pointercancel", stop);
            };
            bar.addEventListener("pointermove", move);
            bar.addEventListener("pointerup", stop);
            bar.addEventListener("pointercancel", stop);
        });
    }

    function load() {
        const image = stChar.getAvatarImage();
        image.alt = "Avatar";
        image.draggable = false;
        image.addEventListener("load", () => {
            const canvas = h("canvas", { width: image.naturalWidth, height: image.naturalHeight });
            pixels = canvas.getContext("2d", { willReadFrequently: true });
            pixels?.drawImage(image, 0, 0);
        });
        image.addEventListener("error", () => imageWrapper.replaceChildren(h("small", { class: "dc-hint" }, "The avatar couldn't be loaded.")));
        image.addEventListener("pointermove", (event) => show(getColor(image, event)));
        image.addEventListener("click", (event) => {
            const hex = getColor(image, event);
            if (hex) {
                show(hex);
                onPick(hex);
            }
        });
        imageWrapper.replaceChildren(image);
    }

    /** @param {string?} hex */
    function show(hex) {
        // Only hidden visually. Otherwise the picture would move from under the pointer.
        picked.classList.toggle("dc-reference-empty", !hex);
        if (hex) {
            swatch.style.backgroundColor = hex;
            hexText.textContent = hex;
        }
    }

    /**
     * @param {HTMLImageElement} image
     * @param {MouseEvent} event
     * @returns {string?} `null` where the image is transparent.
     */
    function getColor(image, event) {
        const rect = image.getBoundingClientRect();
        if (!pixels || rect.width === 0 || rect.height === 0) {
            return null;
        }
        const { naturalWidth: width, naturalHeight: height } = image;
        const x = Math.min(width - 1, Math.max(0, Math.floor((event.clientX - rect.left) / rect.width * width)));
        const y = Math.min(height - 1, Math.max(0, Math.floor((event.clientY - rect.top) / rect.height * height)));
        const size = PICK_RADIUS * 2 + 1;
        const { data } = pixels.getImageData(x - PICK_RADIUS, y - PICK_RADIUS, size, size);
        const sum = [0, 0, 0];
        let count = 0;
        // Outside of the image counts as transparent too.
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] >= 128) {
                sum.forEach((_, channel) => sum[channel] += data[i + channel]);
                count++;
            }
        }
        const average = sum.map(value => Math.round(value / count));
        return count > 0 ? `#${ExColor.rgb2hex([average[0], average[1], average[2]])}` : null;
    }

    function refresh() {
        hint.textContent = `Click to use a color for: ${getTarget()}. To change that, click another color field.`;
    }

    return { button, panel, refresh, destroy: () => listeners.abort() };
}
