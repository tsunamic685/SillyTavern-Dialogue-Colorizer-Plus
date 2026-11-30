import { ExColor } from "./ExColor.js";
import { createColorTextPickerCombo } from "./element-creators.js";
import { setInputColorPickerComboValue } from "./utils.js";

/**
 * Special stop color meaning "use the character's dialogue color".
 */
export const DIALOGUE_COLOR_STOP = "dialogue";

/**
 * @typedef {object} GradientStop
 * @property {string} color A `#rrggbb` hex color, or {@link DIALOGUE_COLOR_STOP}.
 * @property {number} position 0-100 (%).
 * @property {number} opacity 0-100 (%).
 */

/** Dragging a marker further than this (px) above/below the track removes it, like in image editors. */
const DRAG_REMOVE_DISTANCE = 40;

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

/**
 * Returns a valid copy of a stop, or `null` if it can't be repaired.
 *
 * @param {any} stop
 * @returns {GradientStop?}
 */
export function sanitizeStop(stop) {
    if (!stop || typeof stop !== "object") {
        return null;
    }
    const color = stop.color === DIALOGUE_COLOR_STOP
        ? DIALOGUE_COLOR_STOP
        : (ExColor.isValidHexString(stop.color) ? ExColor.getHexWithHash(ExColor.hexShortToLong(stop.color)).toLowerCase() : null);
    if (!color) {
        return null;
    }
    const position = Number(stop.position);
    const opacity = Number(stop.opacity ?? 100);
    return {
        color,
        position: Number.isFinite(position) ? clamp(Math.round(position * 10) / 10, 0, 100) : 0,
        opacity: Number.isFinite(opacity) ? clamp(Math.round(opacity), 0, 100) : 100,
    };
}

/**
 * Sanitizes and sorts a list of stops. Returns an empty array if the input isn't a list.
 *
 * @param {any} stops
 * @returns {GradientStop[]}
 */
export function sanitizeStops(stops) {
    if (!Array.isArray(stops)) {
        return [];
    }
    return stops.map(sanitizeStop).filter(Boolean).sort((a, b) => a.position - b.position);
}

/**
 * Creates evenly spaced stops from a list of colors.
 *
 * @param {string[]} colors Hex colors or {@link DIALOGUE_COLOR_STOP}.
 * @returns {GradientStop[]}
 */
export function evenlySpacedStops(colors) {
    const last = Math.max(1, colors.length - 1);
    return colors.map((color, i) => ({ color, position: Math.round((i / last) * 1000) / 10, opacity: 100 }));
}

/**
 * @param {GradientStop} stop
 * @param {string} dialogueHex
 * @returns {ExColor}
 */
function resolveStopColor(stop, dialogueHex) {
    return ExColor.fromHex(stop.color === DIALOGUE_COLOR_STOP ? dialogueHex : stop.color);
}

/**
 * @param {GradientStop[]} sortedStops
 * @param {string} dialogueHex
 * @returns {string} A left-to-right CSS linear-gradient for previews.
 */
function toPreviewCss(sortedStops, dialogueHex) {
    if (sortedStops.length === 0) {
        return "none";
    }
    const parts = sortedStops.map(stop => {
        const { r, g, b } = resolveStopColor(stop, dialogueHex).toRgb();
        return `rgba(${r}, ${g}, ${b}, ${stop.opacity / 100}) ${stop.position}%`;
    });
    if (parts.length === 1) {
        parts.push(parts[0]);
    }
    return `linear-gradient(90deg, ${parts.join(", ")})`;
}

/**
 * Gets the color the gradient has at `position`, for new stops added by clicking the bar.
 *
 * @param {GradientStop[]} sortedStops
 * @param {number} position
 * @param {string} dialogueHex
 * @returns {{ hex: string, opacity: number }}
 */
function sampleGradient(sortedStops, position, dialogueHex) {
    const before = [...sortedStops].reverse().find(stop => stop.position <= position) ?? sortedStops[0];
    const after = sortedStops.find(stop => stop.position >= position) ?? sortedStops.at(-1);
    const span = after.position - before.position;
    const t = span > 0 ? (position - before.position) / span : 0;

    const from = resolveStopColor(before, dialogueHex).toRgb();
    const to = resolveStopColor(after, dialogueHex).toRgb();
    const mix = (a, b) => Math.round(a + (b - a) * t);
    return {
        hex: "#" + ExColor.rgb2hex([mix(from.r, to.r), mix(from.g, to.g), mix(from.b, to.b)]),
        opacity: mix(before.opacity, after.opacity),
    };
}

/**
 * @typedef {object} GradientEditor
 * @property {HTMLDivElement} element
 * @property {(stops: GradientStop[]) => void} setStops Replaces the stops shown, without calling `onChange`.
 * @property {(hex: string) => void} setDialogueColor Sets the color shown for "Dialogue Color" stops.
 */

/**
 * Creates a visual gradient editor: a preview bar with draggable color stops underneath, and controls for
 * the selected stop (type, color, position, opacity).
 *
 * - Click the bar (or the strip under it) to add a stop.
 * - Drag a stop to move it; drag it away from the bar to remove it.
 * - Arrow keys move the selected stop (Shift = 10%), Delete removes it.
 *
 * @param {object} options
 * @param {string} options.id
 * @param {(stops: GradientStop[]) => void} options.onChange Called with sorted stops whenever the user edits them.
 * @param {string=} options.dialogueColorHex Color shown for "Dialogue Color" stops.
 * @param {number=} options.minStops
 * @param {number=} options.maxStops
 * @returns {GradientEditor}
 */
export function createGradientEditor({ id, onChange, dialogueColorHex = "#e18a24", minStops = 2, maxStops = 10 }) {
    /** @type {GradientStop[]} Unsorted, so the selected index stays stable while dragging. */
    let stops = [];
    let selectedIndex = 0;
    let dialogueHex = dialogueColorHex;
    /** Markers are re-rendered while dragging, so the release can fire a stray click on the track; ignore it. */
    let suppressClickUntil = 0;

    const element = document.createElement('div');
    element.id = id;
    element.className = "dc-gradient-editor";

    // Bar + markers
    const barWrap = document.createElement('div');
    barWrap.className = "dc-ge-bar-wrap";
    const bar = document.createElement('div');
    bar.className = "dc-ge-bar";
    bar.title = "Click to add a color here.";
    const barFill = document.createElement('div');
    barFill.className = "dc-ge-bar-fill";
    bar.appendChild(barFill);
    const track = document.createElement('div');
    track.className = "dc-ge-track";
    track.title = "Click to add a color here.";
    barWrap.append(bar, track);

    // Selected stop controls
    const typeSelect = document.createElement('select');
    typeSelect.className = "dc-ge-type";
    typeSelect.title = "'Dialogue Color' follows this character's dialogue color, even if that comes from the avatar.";
    for (const [value, text] of [["custom", "Custom"], [DIALOGUE_COLOR_STOP, "Dialogue Color"]]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        typeSelect.appendChild(option);
    }

    const colorCombo = createColorTextPickerCombo(
        (textboxValue) => {
            const trimmed = textboxValue.trim();
            return ExColor.isValidHexString(trimmed) ? ExColor.getHexWithHash(trimmed) : null;
        },
        (hex) => updateSelected({ color: ExColor.getHexWithHash(ExColor.hexShortToLong(hex)).toLowerCase() })
    );
    colorCombo.classList.add("dc-ge-color");
    // Live preview while the native color dialog is open ('change' only fires when it closes).
    const colorPicker = /** @type {HTMLInputElement} */ (colorCombo.querySelector('input[type="color"]'));
    colorPicker.addEventListener('input', () => updateSelected({ color: colorPicker.value }));

    const positionInput = createNumberInput("Position", "Where this color sits along the gradient.");
    const opacityInput = createNumberInput("Opacity", "How opaque this color is. Lower values let the background show through.");

    const deleteButton = document.createElement('div');
    deleteButton.className = "menu_button menu_button_icon";
    deleteButton.title = "Remove the selected color.";
    deleteButton.innerHTML = `<i class="fa-solid fa-trash-can"></i><span>Delete</span>`;
    deleteButton.addEventListener('click', () => removeStop(selectedIndex));

    const typeLabel = document.createElement('label');
    typeLabel.className = "dc-ge-field";
    typeLabel.append("Type ", typeSelect);

    const controls = document.createElement('div');
    controls.className = "dc-ge-controls";
    controls.append(typeLabel, colorCombo, positionInput.label, opacityInput.label, deleteButton);

    // Whole-gradient actions
    const reverseButton = createActionButton("fa-right-left", "Reverse", "Flip the gradient.", () => {
        stops = stops.map(stop => ({ ...stop, position: Math.round((100 - stop.position) * 10) / 10 }));
        render();
        emitChange();
    });
    const distributeButton = createActionButton("fa-arrows-left-right-to-line", "Space Evenly", "Spread the colors out evenly, keeping their order.", () => {
        const order = stops.map((stop, index) => ({ stop, index })).sort((a, b) => a.stop.position - b.stop.position);
        const last = Math.max(1, order.length - 1);
        order.forEach(({ stop }, i) => stop.position = Math.round((i / last) * 1000) / 10);
        render();
        emitChange();
    });
    const actions = document.createElement('div');
    actions.className = "dc-button-row";
    actions.append(reverseButton, distributeButton);

    const hint = document.createElement('small');
    hint.className = "dc-small-desc";
    hint.textContent = "Click the bar to add a color. Drag a marker to move it, or drag it away from the bar to remove it.";

    element.append(barWrap, controls, actions, hint);

    // Events
    for (const target of [bar, track]) {
        target.addEventListener('click', (event) => {
            if (performance.now() < suppressClickUntil) {
                return;
            }
            if (event.target !== bar && event.target !== track && event.target !== barFill) {
                return;
            }
            addStopAt(positionFromClientX(event.clientX));
        });
    }

    typeSelect.addEventListener('change', () => {
        const stop = stops[selectedIndex];
        if (!stop) {
            return;
        }
        if (typeSelect.value === DIALOGUE_COLOR_STOP) {
            updateSelected({ color: DIALOGUE_COLOR_STOP });
        }
        else {
            // Start the custom color from what the stop currently looks like.
            updateSelected({ color: "#" + resolveStopColor(stop, dialogueHex).toHex() });
        }
    });
    positionInput.input.addEventListener('change', () => {
        updateSelected({ position: clamp(Number(positionInput.input.value) || 0, 0, 100) });
    });
    opacityInput.input.addEventListener('change', () => {
        updateSelected({ opacity: clamp(Math.round(Number(opacityInput.input.value)), 0, 100) });
    });

    let changeFrame = 0;
    /** Coalesces rapid changes (dragging) into at most one `onChange` per frame. */
    function emitChange() {
        if (changeFrame) {
            return;
        }
        changeFrame = requestAnimationFrame(() => {
            changeFrame = 0;
            onChange(getSortedStops());
        });
    }

    function getSortedStops() {
        return stops.map(stop => ({ ...stop })).sort((a, b) => a.position - b.position);
    }

    /** @param {number} clientX */
    function positionFromClientX(clientX) {
        const rect = track.getBoundingClientRect();
        if (rect.width === 0) {
            return 50;
        }
        return clamp(Math.round(((clientX - rect.left) / rect.width) * 100), 0, 100);
    }

    /** @param {number} position */
    function addStopAt(position) {
        if (stops.length >= maxStops) {
            return;
        }
        const sample = stops.length > 0
            ? sampleGradient(getSortedStops(), position, dialogueHex)
            : { hex: dialogueHex, opacity: 100 };
        stops.push({ color: sample.hex.toLowerCase(), position, opacity: sample.opacity });
        selectedIndex = stops.length - 1;
        render();
        emitChange();
    }

    /** @param {number} index */
    function removeStop(index) {
        if (stops.length <= minStops || !stops[index]) {
            return;
        }
        stops.splice(index, 1);
        selectedIndex = clamp(selectedIndex >= index ? selectedIndex - 1 : selectedIndex, 0, stops.length - 1);
        render();
        emitChange();
    }

    /** @param {Partial<GradientStop>} changes */
    function updateSelected(changes) {
        const stop = stops[selectedIndex];
        if (!stop) {
            return;
        }
        Object.assign(stop, changes);
        render();
        emitChange();
    }

    function render() {
        const sorted = getSortedStops();
        barFill.style.backgroundImage = toPreviewCss(sorted, dialogueHex);

        track.replaceChildren(...stops.map((stop, index) => createMarker(stop, index)));

        const selected = stops[selectedIndex];
        controls.classList.toggle("dc-ge-disabled", !selected);
        if (selected) {
            const isDialogue = selected.color === DIALOGUE_COLOR_STOP;
            typeSelect.value = isDialogue ? DIALOGUE_COLOR_STOP : "custom";
            colorCombo.classList.toggle("displayNone", isDialogue);
            if (!isDialogue) {
                setInputColorPickerComboValue(colorCombo, selected.color);
            }
            if (document.activeElement !== positionInput.input) {
                positionInput.input.value = String(selected.position);
            }
            if (document.activeElement !== opacityInput.input) {
                opacityInput.input.value = String(selected.opacity);
            }
        }
        deleteButton.classList.toggle("disabled", stops.length <= minStops);
    }

    /**
     * @param {GradientStop} stop
     * @param {number} index
     */
    function createMarker(stop, index) {
        const marker = document.createElement('div');
        marker.className = "dc-ge-stop";
        marker.classList.toggle("selected", index === selectedIndex);
        marker.classList.toggle("dc-ge-stop-dialogue", stop.color === DIALOGUE_COLOR_STOP);
        marker.style.left = `${stop.position}%`;
        marker.style.backgroundColor = "#" + resolveStopColor(stop, dialogueHex).toHex();
        marker.tabIndex = 0;
        marker.setAttribute("role", "slider");
        marker.setAttribute("aria-label", stop.color === DIALOGUE_COLOR_STOP ? "Dialogue color stop" : `Color stop ${stop.color}`);
        marker.setAttribute("aria-valuemin", "0");
        marker.setAttribute("aria-valuemax", "100");
        marker.setAttribute("aria-valuenow", String(stop.position));
        marker.title = `${stop.color === DIALOGUE_COLOR_STOP ? "Dialogue Color" : stop.color} at ${stop.position}%`;

        marker.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            event.stopPropagation();
            selectedIndex = index;
            render();
            startDrag(event, index);
        });
        marker.addEventListener('keydown', (event) => {
            const step = event.shiftKey ? 10 : 1;
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                selectedIndex = index;
                const delta = event.key === "ArrowLeft" ? -step : step;
                updateSelected({ position: clamp(stop.position + delta, 0, 100) });
                track.querySelectorAll(".dc-ge-stop")[index]?.focus();
            }
            else if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                removeStop(index);
            }
        });
        return marker;
    }

    /**
     * @param {PointerEvent} downEvent
     * @param {number} index
     */
    function startDrag(downEvent, index) {
        const trackRect = track.getBoundingClientRect();
        let removing = false;

        /** @param {PointerEvent} event */
        const onMove = (event) => {
            const stop = stops[index];
            if (!stop) {
                return;
            }
            const outside = event.clientY < trackRect.top - DRAG_REMOVE_DISTANCE || event.clientY > trackRect.bottom + DRAG_REMOVE_DISTANCE;
            removing = outside && stops.length > minStops;
            stop.position = positionFromClientX(event.clientX);
            render();
            track.querySelectorAll(".dc-ge-stop")[index]?.classList.toggle("dc-ge-stop-removing", removing);
            if (!removing) {
                emitChange();
            }
        };
        const onUp = () => {
            suppressClickUntil = performance.now() + 300;
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            if (removing) {
                removeStop(index);
            }
            else {
                track.querySelectorAll(".dc-ge-stop")[index]?.focus();
            }
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    }

    /**
     * @param {string} text
     * @param {string} title
     */
    function createNumberInput(text, title) {
        const input = document.createElement('input');
        input.type = "number";
        input.min = "0";
        input.max = "100";
        input.step = "1";
        input.className = "text_pole textarea_compact dc-ge-number";

        const label = document.createElement('label');
        label.className = "dc-ge-field";
        label.title = title;
        label.append(`${text} `, input, "%");
        return { input, label };
    }

    /**
     * @param {string} icon
     * @param {string} text
     * @param {string} title
     * @param {() => void} onClick
     */
    function createActionButton(icon, text, title, onClick) {
        const button = document.createElement('div');
        button.className = "menu_button menu_button_icon";
        button.title = title;
        button.innerHTML = `<i class="fa-solid ${icon}"></i><span>${text}</span>`;
        button.addEventListener('click', onClick);
        return button;
    }

    render();
    return {
        element,
        setStops(newStops) {
            stops = sanitizeStops(newStops);
            selectedIndex = clamp(selectedIndex, 0, Math.max(0, stops.length - 1));
            render();
        },
        setDialogueColor(hex) {
            if (ExColor.isValidHexString(hex) && hex !== dialogueHex) {
                dialogueHex = ExColor.getHexWithHash(hex);
                render();
            }
        },
    };
}
