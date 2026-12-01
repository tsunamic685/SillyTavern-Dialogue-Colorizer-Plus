import { ExColor } from "../lib/ExColor.js";
import { clamp, DIALOGUE_COLOR_STOP, evenlyBandedStops, evenlySpacedStops, normalizeHex, sanitizeStops, toBands } from "../style/stops.js";
import { createColorInput } from "./controls.js";

/** @typedef {import("../style/stops.js").GradientStop} GradientStop */

/** Dragging a marker further than this (px) above/below the track removes it, like in image editors. */
const DRAG_REMOVE_DISTANCE = 40;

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
 * @param {boolean} banded
 * @returns {string} A left-to-right CSS linear-gradient for previews.
 */
function toPreviewCss(sortedStops, dialogueHex, banded) {
    if (sortedStops.length === 0) {
        return "none";
    }
    const parts = (banded ? toBands(sortedStops) : sortedStops).map(stop => {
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
 * @property {(banded: boolean) => void} setBanded Whether colors are shown as bands, without transitions.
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
 * @param {string=} options.dialogueLabel What "Dialogue Color" stops are called.
 * @param {number=} options.minStops
 * @param {number=} options.maxStops
 * @returns {GradientEditor}
 */
export function createGradientEditor({ id, onChange, dialogueColorHex = "#e18a24", dialogueLabel = "Dialogue color", minStops = 2, maxStops = 10 }) {
    /** @type {GradientStop[]} Unsorted, so the selected index stays stable while dragging. */
    let stops = [];
    let selectedIndex = 0;
    let dialogueHex = dialogueColorHex;
    let banded = false;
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
    typeSelect.title = `'${dialogueLabel}' follows that color, even if it comes from the avatar.`;
    for (const [value, text] of [["custom", "Custom color"], [DIALOGUE_COLOR_STOP, dialogueLabel]]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        typeSelect.appendChild(option);
    }

    const colorInput = createColorInput({ label: "Selected gradient color", onChange: (hex) => updateSelected({ color: hex }) });
    colorInput.element.classList.add("dc-ge-color");

    const positionInput = createNumberInput("Position", "Where this color sits along the gradient.");
    const opacityInput = createNumberInput("Opacity", "How opaque this color is. Lower values let the background show through.");

    const deleteButton = document.createElement('div');
    deleteButton.className = "menu_button menu_button_icon dc-icon-button";
    deleteButton.title = "Remove the selected color.";
    deleteButton.setAttribute("aria-label", deleteButton.title);
    deleteButton.innerHTML = `<i class="fa-solid fa-trash-can"></i>`;
    deleteButton.addEventListener('click', () => removeStop(selectedIndex));

    const typeLabel = document.createElement('label');
    typeLabel.className = "dc-ge-field";
    typeLabel.append(typeSelect);

    const controls = document.createElement('div');
    controls.className = "dc-ge-controls";
    controls.append(typeLabel, colorInput.element, positionInput.label, opacityInput.label);

    // Whole-gradient actions
    const reverseButton = createActionButton("fa-right-left", "Reverse", "Flip the gradient.", () => {
        stops = stops.map(stop => ({ ...stop, position: Math.round((100 - stop.position) * 10) / 10 }));
        render();
        emitChange();
    });
    const distributeButton = createActionButton("fa-arrows-left-right-to-line", "Space evenly", "Spread the colors out evenly, keeping their order. Bands become equally wide.", () => {
        const order = stops.map((stop, index) => ({ stop, index })).sort((a, b) => a.stop.position - b.stop.position);
        const spaced = (banded ? evenlyBandedStops : evenlySpacedStops)(order.map(({ stop }) => stop.color));
        order.forEach(({ stop }, i) => stop.position = spaced[i].position);
        render();
        emitChange();
    });
    const actions = document.createElement('div');
    actions.className = "dc-button-row";
    actions.append(reverseButton, distributeButton, deleteButton);

    const hint = document.createElement('small');
    hint.className = "dc-hint";
    hint.textContent = "Click the bar to add a color, drag markers to move them.";

    const selectedLabel = document.createElement('div');
    selectedLabel.className = "dc-ge-selected-label";

    element.append(barWrap, selectedLabel, controls, actions, hint);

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
        const order = [...stops].sort((a, b) => a.position - b.position);
        barFill.style.backgroundImage = toPreviewCss(sorted, dialogueHex, banded);

        track.replaceChildren(...stops.map((stop, index) => createMarker(stop, index)));

        const selected = stops[selectedIndex];
        selectedLabel.textContent = selected ? `Selected: color ${order.indexOf(selected) + 1} of ${stops.length}` : "";
        controls.classList.toggle("dc-ge-disabled", !selected);
        if (selected) {
            const isDialogue = selected.color === DIALOGUE_COLOR_STOP;
            typeSelect.value = isDialogue ? DIALOGUE_COLOR_STOP : "custom";
            colorInput.element.classList.toggle("displayNone", isDialogue);
            if (!isDialogue) {
                colorInput.set(selected.color);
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
        marker.setAttribute("aria-current", String(index === selectedIndex));
        marker.setAttribute("aria-label", stop.color === DIALOGUE_COLOR_STOP ? `${dialogueLabel} stop` : `Color stop ${stop.color}`);
        marker.setAttribute("aria-valuemin", "0");
        marker.setAttribute("aria-valuemax", "100");
        marker.setAttribute("aria-valuenow", String(stop.position));
        marker.title = `${stop.color === DIALOGUE_COLOR_STOP ? dialogueLabel : stop.color} at ${stop.position}%`;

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
            const sanitized = sanitizeStops(newStops);
            // Its own changes come back sorted. Keeping the order means the same stop stays selected, or keeps being dragged.
            if (JSON.stringify(sanitized) === JSON.stringify(sanitizeStops(stops))) {
                return;
            }
            stops = sanitized;
            selectedIndex = clamp(selectedIndex, 0, Math.max(0, stops.length - 1));
            render();
        },
        setBanded(value) {
            if (value !== banded) {
                banded = value;
                render();
            }
        },
        setDialogueColor(hex) {
            const normalized = normalizeHex(hex);
            if (normalized && normalized !== dialogueHex) {
                dialogueHex = normalized;
                render();
            }
        },
    };
}
