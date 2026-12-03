/**
 * SillyTavern's own color picker, which has opacity too.
 *
 * @param {(rgba: string) => void} onChange With an `rgba()` color, only when it's changed by the user.
 * @returns {{ element: HTMLElement, set: (color: string) => void }}
 */
export function createColorPicker(onChange) {
    const picker = document.createElement("toolcool-color-picker");
    let current = "";
    // It reports a color when it's created and when it's set from here too, which mustn't count as changes.
    let touched = false;
    for (const type of ["pointerdown", "keydown"]) {
        picker.addEventListener(type, () => touched = true, { capture: true });
    }
    picker.addEventListener("change", (event) => {
        const rgba = /** @type {CustomEvent} */ (event).detail?.rgba;
        if (touched && typeof rgba === "string" && rgba !== current) {
            current = rgba;
            onChange(rgba);
        }
    });
    // Its popup opens below it, inside the editor's scroll area, so it can end up out of sight or cut off at the side.
    // It's drawn a few frames after the click, so it's looked for until then. While capturing, as the picker stops
    // clicks from bubbling.
    picker.addEventListener("click", () => {
        let frames = 10;
        const reveal = () => {
            const inner = picker.shadowRoot?.querySelector("toolcool-color-picker-popup");
            const popup = inner?.shadowRoot?.querySelector(".popup");
            if (!(popup instanceof HTMLElement) || popup.offsetParent === null) {
                if (--frames > 0) {
                    requestAnimationFrame(reveal);
                }
                return;
            }
            const area = picker.closest(".popup-content, .popup-body, dialog")?.getBoundingClientRect();
            if (area && popup.getBoundingClientRect().right > area.right) {
                picker.setAttribute("popup-position", "right");
            }
            popup.scrollIntoView({ block: "nearest", inline: "nearest" });
        };
        requestAnimationFrame(reveal);
    }, { capture: true });
    return {
        element: picker,
        set(color) {
            if (picker.getAttribute("color") !== color) {
                current = color;
                picker.setAttribute("color", color);
            }
        },
    };
}
