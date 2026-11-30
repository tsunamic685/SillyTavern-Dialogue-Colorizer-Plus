import { AnimationStyle, ColorSource, GradientSource, GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS } from "../style/constants.js";
import { createDefaultStyle, isDefaultStyle, stylesEqual } from "../style/schema.js";
import { resolveDialogueColor, resolveGradientStops } from "../style/resolve.js";
import { evenlySpacedStops, DIALOGUE_COLOR_STOP } from "../style/stops.js";
import { ExColor } from "../lib/ExColor.js";
import { DEFAULT_COLOR_HEX } from "../style/constants.js";
import { Popup, POPUP_TYPE } from "../st/host.js";
import { getCharacterInfo } from "../st/character-info.js";
import { getAvatarPalette } from "../st/palettes.js";
import { STCharacter } from "../st/STCharacter.js";
import { createButton, createCheckbox, createColorInput, createRange, createRow, createSelect, h, uniqueId } from "./controls.js";
import { createGradientEditor } from "./gradient-editor.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("../ai/suggest.js").ColorSuggestion} ColorSuggestion
 * @typedef {import("./controls.js").Control} Control
 */

/**
 * What the editor needs from the rest of the extension.
 *
 * @typedef {object} EditorServices
 * @property {import("../settings/store.js").SettingsStore} store
 * @property {import("../st/stylesheets.js").StyleSheets} styleSheets
 * @property {(stChar: STCharacter) => Promise<ColorSuggestion>} suggestColors
 * @property {(message: string, type: "error" | "warning" | "success" | "info") => void} notify
 */

export const ANIMATION_OPTIONS = /** @type {[string, string][]} */ ([
    [AnimationStyle.NONE, "None"],
    [AnimationStyle.PAN, "Pan (slide back and forth)"],
    [AnimationStyle.FLOW, "Flow (scroll continuously)"],
    [AnimationStyle.SHIMMER, "Shimmer"],
    [AnimationStyle.HUE, "Hue Cycle"],
    [AnimationStyle.PULSE, "Pulse (glow)"],
]);

/** The tab to show next time, so switching between characters keeps your place. */
let lastTab = "color";
/** @type {StyleEditor?} */
let openEditor = null;

/**
 * Uses an AI suggestion as a style's dialogue color and gradient. Whether the gradient is used isn't changed.
 *
 * @param {CharacterStyle} style
 * @param {{ dialogue: string, gradient: string[] }} suggestion
 */
export function applySuggestion(style, suggestion) {
    style.color = { source: ColorSource.CUSTOM, custom: suggestion.dialogue };
    if (suggestion.gradient.length > 0) {
        style.gradient.source = GradientSource.CUSTOM;
        style.gradient.stops = evenlySpacedStops([DIALOGUE_COLOR_STOP, ...suggestion.gradient]);
    }
}

/**
 * Opens the editor for a character or persona. Changes apply as they're made.
 *
 * @param {STCharacter} stChar
 * @param {EditorServices} services
 */
export async function openStyleEditor(stChar, services) {
    if (openEditor) {
        return;
    }
    openEditor = new StyleEditor(stChar, services);
    try {
        await openEditor.show();
    }
    finally {
        openEditor = null;
    }
}

/** Shows the edited character's current avatar colors, e.g. after its avatar was replaced. */
export function refreshOpenEditor() {
    openEditor?.refresh();
}

class StyleEditor {
    #stChar;
    #services;
    /** @type {CharacterStyle} */
    #style;
    /** What it looked like when the editor opened. @type {CharacterStyle} */
    #initial;
    /** @type {Control[]} */
    #controls = [];
    /** @type {[HTMLElement, () => boolean][]} */
    #conditions = [];
    #refreshVersion = 0;
    #closed = false;

    #colorInput;
    #avatarSwatch = h("span", { class: "dc-swatch" });
    #gradientEditor;
    #badge = h("span", { class: "dc-badge" });
    #previewMessage;
    #undoButton;
    #resetButton;
    #aiResult = h("div", { class: "dc-ai-result" });
    #aiBusy = false;

    /**
     * @param {STCharacter} stChar
     * @param {EditorServices} services
     */
    constructor(stChar, services) {
        this.#stChar = stChar;
        this.#services = services;
        this.#style = services.store.getStyle(stChar);
        this.#initial = structuredClone(this.#style);
        this.#aiResult.hidden = true;

        const colorId = uniqueId();
        this.#colorInput = {
            id: colorId,
            ...createColorInput({ label: "Color", id: colorId, onChange: (hex) => this.#change(style => style.color.custom = hex) }),
        };
        this.#gradientEditor = createGradientEditor({
            id: uniqueId(),
            onChange: (stops) => this.#change(style => {
                // Editing automatic colors makes them this character's own.
                style.gradient.source = GradientSource.CUSTOM;
                style.gradient.stops = stops;
            }),
        });
        this.#previewMessage = this.#createPreview();
        this.#undoButton = createButton("fa-rotate-left", "Undo changes", "Go back to how it was when you opened the editor.", () => this.#replace(this.#initial));
        this.#resetButton = createButton("fa-eraser", "Reset", "Go back to the default: the avatar's color on dialogue, and nothing else.", () => this.#replace(createDefaultStyle()));
    }

    async show() {
        const { store, styleSheets } = this.#services;
        const stopListening = store.onStyleChanged(({ character, origin }) => {
            if (character.uid === this.#stChar.uid && origin !== this) {
                this.#style = store.getStyle(this.#stChar);
                this.refresh();
            }
        });
        styleSheets.editedCharacter = this.#stChar;
        styleSheets.schedule(this.#stChar.type, 0);

        try {
            const popup = new Popup(this.#createContent(), POPUP_TYPE.TEXT, "", {
                okButton: "Done", wide: true, large: false, allowVerticalScrolling: true, leftAlign: true,
            });
            popup.dlg.classList.add("dc-editor-popup");
            this.refresh();
            await popup.show();
        }
        finally {
            this.#closed = true;
            stopListening();
            styleSheets.editedCharacter = null;
        }
    }

    //#region State

    /** @param {(style: CharacterStyle) => void} update */
    #change(update) {
        if (this.#closed) {
            return;
        }
        update(this.#style);
        this.#services.store.setStyle(this.#stChar, this.#style, this);
        this.refresh();
    }

    /** @param {CharacterStyle} style */
    #replace(style) {
        this.#style = structuredClone(style);
        this.#change(() => { });
    }

    refresh() {
        for (const control of this.#controls) {
            control.sync();
        }
        for (const [element, isVisible] of this.#conditions) {
            element.classList.toggle("displayNone", !isVisible());
        }
        this.#colorInput.set(this.#style.color.custom);

        const isDefault = isDefaultStyle(this.#style);
        this.#badge.textContent = isDefault ? "Default" : "Customized";
        this.#badge.classList.toggle("dc-badge-muted", isDefault);
        this.#resetButton.classList.toggle("disabled", isDefault);
        this.#undoButton.classList.toggle("disabled", stylesEqual(this.#style, this.#initial));
        this.#previewMessage.classList.toggle("xdc-preview-bubble", this.#style.targets.bubbles);
        this.#refreshAutomaticColors();
    }

    /** Shows the colors that come from the avatar or are calculated. */
    async #refreshAutomaticColors() {
        const version = ++this.#refreshVersion;
        const style = structuredClone(this.#style);
        const getPalette = () => getAvatarPalette(this.#stChar);
        const palette = await getPalette();
        const dialogue = await resolveDialogueColor(style, getPalette) ?? ExColor.fromHex(DEFAULT_COLOR_HEX);
        const stops = await resolveGradientStops(style, dialogue, getPalette);
        if (version !== this.#refreshVersion) {
            return;
        }
        this.#avatarSwatch.style.backgroundColor = `#${palette.primary.toHex()}`;
        this.#avatarSwatch.title = `#${palette.primary.toHex()}`;
        this.#gradientEditor.setDialogueColor(`#${dialogue.toHex()}`);
        this.#gradientEditor.setStops(stops);
    }

    //#endregion State

    //#region Content

    /**
     * @template {Control} T
     * @param {T} control
     */
    #add(control) {
        this.#controls.push(control);
        return control.element;
    }

    /**
     * Only shows an element while a condition is true.
     *
     * @template {HTMLElement} T
     * @param {T} element
     * @param {() => boolean} isVisible
     */
    #when(element, isVisible) {
        this.#conditions.push([element, isVisible]);
        return element;
    }

    /** @param {...(Node | string)} content */
    #hint(...content) {
        return h("small", { class: "dc-hint" }, ...content);
    }

    /** @param {...(Node | string)} content */
    #warning(...content) {
        return h("small", { class: "dc-hint dc-hint-warn" }, ...content);
    }

    #createPreview() {
        // Styled by the real style sheets, using the same rules as chat messages.
        return h("div", { class: "xdc-preview-mes", "xdc-author_uid": this.#stChar.uid },
            h("div", { class: "xdc-preview-name" }, getCharacterInfo(this.#stChar).name || this.#stChar.avatarName),
            h("div", { class: "xdc-preview-text" },
                h("q", {}, "“Did you hear that? Something's moving out there.”"), " ",
                h("em", {}, "A floorboard creaks near the door."), " ",
                h("q", {}, "“Stay behind me, and keep the lantern low.”")));
    }

    #createContent() {
        const tabs = /** @type {[string, string, string, HTMLElement][]} */ ([
            ["color", "fa-droplet", "Color", this.#createColorTab()],
            ["gradient", "fa-fill-drip", "Gradient", this.#createGradientTab()],
            ["animation", "fa-film", "Animation", this.#createAnimationTab()],
            ["effects", "fa-star", "Effects", this.#createEffectsTab()],
            ["ai", "fa-wand-magic-sparkles", "AI", this.#createAiTab()],
        ]);
        const tabList = h("div", { class: "dc-tabs", role: "tablist" });
        /** @type {Map<string, HTMLElement>} */
        const buttons = new Map();
        const select = (/** @type {string} */ selected) => {
            lastTab = selected;
            for (const [id, , , panel] of tabs) {
                const button = /** @type {HTMLElement} */ (buttons.get(id));
                button.setAttribute("aria-selected", String(id === selected));
                button.tabIndex = id === selected ? 0 : -1;
                panel.hidden = id !== selected;
            }
        };
        for (const [id, icon, text, panel] of tabs) {
            const buttonId = uniqueId();
            panel.id = uniqueId();
            panel.setAttribute("role", "tabpanel");
            panel.setAttribute("aria-labelledby", buttonId);
            const button = h("button", { id: buttonId, type: "button", class: "dc-tab", role: "tab", "aria-controls": panel.id },
                h("i", { class: `fa-solid ${icon}` }), h("span", {}, text));
            button.addEventListener("click", () => select(id));
            buttons.set(id, button);
            tabList.append(button);
        }
        tabList.addEventListener("keydown", (event) => {
            const ids = tabs.map(([id]) => id);
            const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (offset) {
                event.preventDefault();
                const next = ids[(ids.indexOf(lastTab) + offset + ids.length) % ids.length];
                select(next);
                buttons.get(next)?.focus();
            }
        });
        select(buttons.has(lastTab) ? lastTab : "color");

        const avatar = this.#stChar.getAvatarImageThumbnail();
        avatar.className = "dc-editor-avatar";
        avatar.alt = "";
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        return h("div", { class: "dc-editor" },
            h("div", { class: "dc-editor-header" },
                avatar, h("h3", { class: "dc-editor-title" }, name), this.#badge,
                h("div", { class: "dc-button-row dc-editor-actions" }, this.#createCopySelect(), this.#undoButton, this.#resetButton)),
            h("div", { class: "dc-preview" }, this.#previewMessage),
            tabList,
            ...tabs.map(([, , , panel]) => panel));
    }

    /** Without global settings, this is how a look is reused. */
    #createCopySelect() {
        const { store } = this.#services;
        const options = store.listStyled()
            .map(({ type, avatarName }) => STCharacter.tryFromAvatar(type, avatarName))
            .filter(char => char !== null && char.uid !== this.#stChar.uid)
            .map(char => ({ char, name: getCharacterInfo(char).name || char.avatarName }))
            .sort((a, b) => a.name.localeCompare(b.name));
        const select = h("select", { class: "text_pole dc-copy-select", title: "Copy the whole style of another character or persona.", "aria-label": "Copy style from" },
            h("option", { value: "" }, "Copy from…"),
            ...options.map(({ char, name }, i) => h("option", { value: String(i) }, char.type === "persona" ? `${name} (persona)` : name)));
        select.disabled = options.length === 0;
        select.addEventListener("change", () => {
            const option = options[Number(select.value)];
            if (select.value !== "" && option) {
                this.#replace(store.getStyle(option.char));
            }
            select.value = "";
        });
        return select;
    }

    /**
     * @param {(style: CharacterStyle) => any} get
     * @param {(style: CharacterStyle, value: any) => void} set
     */
    #bind(get, set) {
        return {
            get: () => get(this.#style),
            set: (/** @type {any} */ value) => this.#change(style => set(style, value)),
        };
    }

    /** @param {...Node} content */
    #panel(...content) {
        return h("div", { class: "dc-tab-panel" }, ...content);
    }

    #createColorTab() {
        const isColored = () => this.#style.color.source !== ColorSource.NONE;
        const target = (/** @type {keyof CharacterStyle["targets"]} */ key, /** @type {string} */ label, /** @type {string} */ title) =>
            this.#add(createCheckbox({ label, title, chip: true, ...this.#bind(s => s.targets[key], (s, v) => s.targets[key] = v) }));

        return this.#panel(
            this.#add(createSelect({
                label: "Color", title: "Where the dialogue color comes from.",
                options: [[ColorSource.AVATAR, "From avatar"], [ColorSource.CUSTOM, "Custom color"], [ColorSource.NONE, "Theme colors (off)"]],
                get: () => this.#style.color.source,
                set: (value) => this.#changeColorSource(value),
            })),
            this.#when(createRow("Avatar color", "The color picked from the avatar.", "", this.#avatarSwatch), () => this.#style.color.source === ColorSource.AVATAR),
            this.#when(createRow("Custom color", "", this.#colorInput.id, this.#colorInput.element), () => this.#style.color.source === ColorSource.CUSTOM),
            this.#when(this.#warning("This character isn't colored, so nothing else here has an effect."), () => !isColored()),
            h("div", { class: "dc-row" }, h("label", {}, "Apply to"), h("div", { class: "dc-chips" },
                target("dialogue", "Dialogue", "Text in quotation marks."),
                target("names", "Name", "The name above each message."),
                target("narration", "Narration", "Tints italic text outside quotes with a faded version of the character's color."),
                target("bubbles", "Bubbles", "Message backgrounds. Only works with the 'Bubbles' chat style."))),
            this.#when(this.#add(createRange({
                label: "Narration tint", title: "How much of the character's color is mixed into narration. 0% keeps your theme's italics color.",
                min: 0, max: 100, step: 5, format: v => `${v}%`, ...this.#bind(s => s.narrationStrength, (s, v) => s.narrationStrength = v),
            })), () => this.#style.targets.narration),
            this.#when(this.#add(createRange({
                label: "Bubble lightness", title: "0% is black, 100% is white.",
                min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%`, ...this.#bind(s => s.bubbleLightness, (s, v) => s.bubbleLightness = v),
            })), () => this.#style.targets.bubbles),
            this.#when(this.#warning("Bubbles only show in chats with the ", h("b", {}, "Bubbles"), " chat style (User Settings → Chat Style)."),
                () => this.#style.targets.bubbles && !document.body.classList.contains("bubblechat")),
        );
    }

    /** @param {string} source */
    async #changeColorSource(source) {
        if (source === ColorSource.CUSTOM && this.#style.color.source === ColorSource.AVATAR && this.#style.color.custom === DEFAULT_COLOR_HEX) {
            // Start from the color it already has.
            const { primary } = await getAvatarPalette(this.#stChar);
            this.#change(style => style.color = { source, custom: `#${primary.toHex()}` });
            return;
        }
        this.#change(style => style.color.source = source);
    }

    #createGradientTab() {
        const gradient = () => this.#style.gradient;
        const isUsed = () => gradient().text || gradient().bubbles;
        const isAutomatic = () => gradient().source !== GradientSource.CUSTOM;

        const options = h("div", { class: "dc-group-body" },
            this.#add(createSelect({
                label: "Colors", options: [[GradientSource.HUE, "Shift the hue"], [GradientSource.AVATAR, "From avatar"], [GradientSource.CUSTOM, "Custom"]],
                ...this.#bind(s => s.gradient.source, (s, v) => s.gradient.source = v),
            })),
            this.#when(this.#add(createRange({
                label: "Hue shift", title: "How far to rotate the hue for each following color.",
                min: -180, max: 180, step: 5, format: v => `${v > 0 ? "+" : ""}${v}°`, ...this.#bind(s => s.gradient.hueShift, (s, v) => s.gradient.hueShift = v),
            })), isAutomatic),
            this.#when(this.#hint("Avatars without other distinct colors use this hue shift instead."), () => gradient().source === GradientSource.AVATAR),
            this.#when(this.#add(createRange({
                label: "Color count", title: "How many colors automatic gradients use, including the dialogue color.",
                min: MIN_GRADIENT_COLORS, max: MAX_GRADIENT_COLORS, step: 1, format: String, ...this.#bind(s => s.gradient.count, (s, v) => s.gradient.count = v),
            })), isAutomatic),
            this.#gradientEditor.element,
            this.#when(this.#hint("These colors are automatic. Editing them switches to a custom gradient."), isAutomatic),
            this.#add(createSelect({
                label: "Shape", options: [[GradientType.LINEAR, "Linear"], [GradientType.RADIAL, "Radial (from center)"], [GradientType.CONIC, "Conic (around center)"]],
                ...this.#bind(s => s.gradient.type, (s, v) => s.gradient.type = v),
            })),
            this.#when(this.#add(createRange({
                label: "Angle", title: "Linear: the direction (90° is left to right). Conic: where the first color starts.",
                min: 0, max: 360, step: 5, format: v => `${v}°`, ...this.#bind(s => s.gradient.angle, (s, v) => s.gradient.angle = v),
            })), () => gradient().type !== GradientType.RADIAL),
        );
        return this.#panel(
            h("div", { class: "dc-row" }, h("label", {}, "Use for"), h("div", { class: "dc-chips" },
                this.#add(createCheckbox({ label: "Text", title: "Colored dialogue and names.", chip: true, ...this.#bind(s => s.gradient.text, (s, v) => s.gradient.text = v) })),
                this.#add(createCheckbox({ label: "Bubbles", title: "Message backgrounds.", chip: true, ...this.#bind(s => s.gradient.bubbles, (s, v) => s.gradient.bubbles = v) })))),
            this.#when(this.#warning("Turn on ", h("b", {}, "Color → Bubbles"), " to see bubble gradients."), () => gradient().bubbles && !this.#style.targets.bubbles),
            this.#when(this.#hint("Choose where to use a gradient to set it up."), () => !isUsed()),
            this.#when(options, isUsed),
        );
    }

    #createAnimationTab() {
        const movesGradient = () => this.#style.animation.style === AnimationStyle.PAN || this.#style.animation.style === AnimationStyle.FLOW;
        return this.#panel(
            this.#add(createSelect({
                label: "Animation", title: "Turned off automatically if your system asks for reduced motion.",
                options: ANIMATION_OPTIONS, ...this.#bind(s => s.animation.style, (s, v) => s.animation.style = v),
            })),
            this.#when(this.#warning("This animation moves a gradient. Turn on ", h("b", {}, "Gradient → Text"), " to see it."),
                () => movesGradient() && !this.#style.gradient.text && !(this.#style.gradient.bubbles && this.#style.animation.bubbles)),
            this.#when(this.#add(createRange({
                label: "Duration", title: "Seconds per cycle. Lower is faster. Rounded slightly to fit the frame rate.",
                min: 1, max: 20, step: 0.5, format: v => `${v}s`, ...this.#bind(s => s.animation.speed, (s, v) => s.animation.speed = v),
            })), () => this.#style.animation.style !== AnimationStyle.NONE),
            this.#when(this.#add(createCheckbox({
                label: "Animate bubble gradients too", title: "At half speed.",
                ...this.#bind(s => s.animation.bubbles, (s, v) => s.animation.bubbles = v),
            })), () => movesGradient() && this.#style.targets.bubbles && this.#style.gradient.bubbles),
            this.#hint("The frame rate limit is in Extensions → Dialogue Colorizer."),
        );
    }

    #createEffectsTab() {
        return this.#panel(
            this.#add(createRange({
                label: "Glow", title: "A soft glow around colored text, in the character's color.",
                min: 0, max: 10, step: 1, format: v => v === 0 ? "Off" : `${v}px`, ...this.#bind(s => s.effects.glow, (s, v) => s.effects.glow = v),
            })),
            this.#add(createCheckbox({ label: "Bold dialogue", ...this.#bind(s => s.effects.bold, (s, v) => s.effects.bold = v) })),
        );
    }

    #createAiTab() {
        const button = createButton("fa-wand-magic-sparkles", "Suggest colors",
            "Ask your connected AI to suggest colors. Nothing changes until you press Apply.", () => this.#suggest(button));
        return this.#panel(
            this.#hint("Sends the name, description, personality and scenario (or the persona description) to the API you're connected to. Nothing changes until you press ", h("b", {}, "Apply"), "."),
            h("div", { class: "dc-button-row" }, button),
            this.#aiResult,
        );
    }

    /** @param {HTMLElement} button */
    async #suggest(button) {
        if (this.#aiBusy) {
            return;
        }
        this.#aiBusy = true;
        const icon = /** @type {HTMLElement} */ (button.querySelector("i"));
        const text = /** @type {HTMLElement} */ (button.querySelector("span"));
        button.classList.add("disabled");
        icon.className = "fa-solid fa-spinner fa-spin";
        text.textContent = "Asking AI…";
        try {
            this.#showSuggestion(await this.#services.suggestColors(this.#stChar));
        }
        catch (error) {
            console.error("[XDC] AI color suggestion failed.", error);
            this.#services.notify(`Couldn't get a color suggestion: ${error?.message ?? error}`, "error");
        }
        finally {
            this.#aiBusy = false;
            button.classList.remove("disabled");
            icon.className = "fa-solid fa-wand-magic-sparkles";
            text.textContent = "Suggest colors";
        }
    }

    /** @param {ColorSuggestion} suggestion */
    #showSuggestion(suggestion) {
        const colors = [suggestion.dialogue, ...suggestion.gradient];
        const dismiss = () => {
            this.#aiResult.replaceChildren();
            this.#aiResult.hidden = true;
        };
        const swatches = colors.map(hex => {
            const swatch = h("span", { class: "dc-swatch", title: hex });
            swatch.style.backgroundColor = hex;
            return swatch;
        });
        this.#aiResult.replaceChildren(
            h("div", { class: "dc-swatches" }, ...swatches, h("code", {}, colors.join(" → "))),
            ...(suggestion.reason ? [this.#hint(suggestion.reason)] : []),
            h("div", { class: "dc-button-row" },
                createButton("fa-check", "Apply", "Use these as the color and gradient colors.", () => {
                    this.#change(style => applySuggestion(style, suggestion));
                    dismiss();
                }),
                createButton("fa-xmark", "Dismiss", "", dismiss)),
        );
        this.#aiResult.hidden = false;
    }

    //#endregion Content
}
