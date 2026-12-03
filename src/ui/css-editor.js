import { askText } from "./ask.js";
import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { addAtRule, addRule, getRules, parseCss, removeDeclaration, removeRule, setDeclaration, setSelector } from "../theme/css-model.js";
import {
    describeSelector, describeThemeColor, formatLength, formatShadows, getPropertyInfo, GLOW_PRESET, listKeyframes, parseLength,
    listOutsideSites, parseShadows, PARTS, PROPERTIES, THEME_COLOR_VARIABLES, UNIT_HINTS, VARIABLES,
} from "../theme/css-values.js";
import { parseCssColor } from "../style/theme-colors.js";
import { Popup, POPUP_RESULT, POPUP_TYPE } from "../st/host.js";
import { createButton, h, uniqueId } from "./controls.js";
import { createColorPicker } from "./color-picker.js";
import { clearHighlight, getCandidates, highlightParts, pickElement } from "./element-picker.js";

/**
 * @typedef {import("../theme/css-model.js").StyleRule} StyleRule
 * @typedef {import("../theme/css-model.js").Declaration} Declaration
 * @typedef {import("../theme/css-values.js").PropertyInfo} PropertyInfo
 */

/** Fonts offered for font properties, besides those the page has loaded. */
const COMMON_FONTS = ["inherit", "sans-serif", "serif", "monospace", "cursive", "Arial", "Georgia", "Verdana", "Courier New"];
const UNITS = ["px", "em", "rem", "%", "vw", "vh"];

/** @returns {string[]} The families of fonts the page knows, for suggestions. */
function listFontFamilies() {
    const families = new Set();
    try {
        document.fonts.forEach(face => families.add(face.family.replace(/^["']|["']$/g, "")));
    }
    catch {
        // Not available, or not allowed.
    }
    return [...new Set([...families].sort((a, b) => a.localeCompare(b))), ...COMMON_FONTS];
}

/**
 * A text field that reports its value when it's left, or Enter is pressed.
 *
 * @param {string} value
 * @param {(value: string) => void} onCommit
 * @param {Record<string, any>=} props
 */
function createTextField(value, onCommit, props = {}) {
    const input = h("input", { type: "text", class: "text_pole dc-css-text", value, spellcheck: false, ...props });
    input.addEventListener("change", () => onCommit(input.value.trim()));
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            input.blur();
        }
    });
    return input;
}

/**
 * A color, which can be one of the theme's, so it follows the theme.
 *
 * @param {string} value
 * @param {(value: string) => void} onCommit
 */
function createColorValue(value, onCommit) {
    const themeLabel = describeThemeColor(value);
    const select = h("select", { class: "text_pole dc-css-color-source" },
        h("option", { value: "" }, "Custom"),
        ...THEME_COLOR_VARIABLES.map(color => h("option", { value: color.value }, `Theme: ${color.label}`)));
    select.value = themeLabel ? value.replace(/\s+/g, "") : "";
    const parsed = parseCssColor(value);
    const picker = createColorPicker(rgba => {
        text.value = rgba;
        onCommit(rgba);
    });
    if (parsed) {
        picker.set(`rgba(${parsed.rgb.join(", ")}, ${parsed.alpha})`);
    }
    const text = createTextField(value, onCommit);
    const custom = h("span", { class: "dc-css-color-custom" }, picker.element, text);
    custom.hidden = !!themeLabel;
    select.addEventListener("change", () => {
        custom.hidden = select.value !== "";
        const next = select.value || "rgba(255, 255, 255, 1)";
        if (!select.value) {
            text.value = next;
            picker.set(next);
        }
        onCommit(next);
    });
    return h("span", { class: "dc-css-color" }, select, custom);
}

/**
 * @param {string} value
 * @param {(value: string) => void} onCommit
 * @param {string[]} suggestions
 */
function createSuggestedText(value, onCommit, suggestions) {
    const listId = uniqueId();
    return h("span", { class: "dc-css-value" },
        createTextField(value, onCommit, { list: listId }),
        h("datalist", { id: listId }, ...suggestions.map(option => h("option", { value: option }))));
}

/**
 * @param {string} value
 * @param {(value: string) => void} onCommit
 */
function createLengthValue(value, onCommit) {
    const length = parseLength(value);
    if (!length) {
        return createTextField(value, onCommit);
    }
    const number = h("input", { type: "number", class: "text_pole dc-css-number", value: String(length.number), step: length.unit === "px" || length.unit === "%" ? "1" : "0.05" });
    const unit = h("select", { class: "text_pole dc-css-unit" }, ...UNITS.map(name => h("option", { value: name, title: UNIT_HINTS[name] }, name)));
    unit.value = length.unit;
    unit.title = UNIT_HINTS[unit.value] ?? "";
    const commit = () => {
        unit.title = UNIT_HINTS[unit.value] ?? "";
        const parsed = Number(number.value);
        if (Number.isFinite(parsed)) {
            onCommit(formatLength({ number: parsed, unit: unit.value }));
        }
    };
    number.addEventListener("input", commit);
    unit.addEventListener("change", commit);
    return h("span", { class: "dc-css-length" }, number, unit);
}

/**
 * Each shadow or glow on its own row.
 *
 * @param {string} value
 * @param {PropertyInfo} info
 * @param {(value: string) => void} onCommit
 */
function createShadowValue(value, info, onCommit) {
    const shadows = parseShadows(value);
    if (!shadows) {
        return createTextField(value, onCommit);
    }
    const withSpread = !!info.inset;
    const list = h("div", { class: "dc-css-shadows" });
    const commit = () => onCommit(formatShadows(shadows, withSpread));
    const render = () => {
        list.replaceChildren(...shadows.map((shadow, i) => {
            const lengthInput = (/** @type {"x" | "y" | "blur" | "spread"} */ key, /** @type {string} */ title) => {
                const input = h("input", { type: "number", class: "text_pole dc-css-number", title, value: String(shadow[key].number), step: "1", ...(key === "blur" ? { min: "0" } : {}) });
                input.addEventListener("input", () => {
                    const parsed = Number(input.value);
                    if (Number.isFinite(parsed)) {
                        shadow[key] = { number: parsed, unit: shadow[key].unit };
                        commit();
                    }
                });
                return h("label", { class: "dc-css-shadow-field" }, h("small", {}, title), input);
            };
            const inset = h("input", { type: "checkbox", checked: shadow.inset });
            inset.addEventListener("change", () => {
                shadow.inset = inset.checked;
                commit();
            });
            return h("div", { class: "dc-css-shadow" },
                lengthInput("x", "Right"), lengthInput("y", "Down"), lengthInput("blur", "Blur"),
                ...(withSpread ? [lengthInput("spread", "Size"), h("label", { class: "checkbox_label", title: "Inside the box" }, inset, h("span", {}, "Inside"))] : []),
                createColorValue(shadow.color, color => {
                    shadow.color = color;
                    commit();
                }),
                createButton("fa-xmark", "", "Remove this one", () => {
                    shadows.splice(i, 1);
                    commit();
                    render();
                }));
        }));
    };
    render();
    const add = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ blur) => {
        const px = (/** @type {number} */ number) => ({ number, unit: "px" });
        shadows.push({ x: px(x), y: px(y), blur: px(blur), spread: px(0), color: shadows.at(-1)?.color ?? "var(--SmartThemeQuoteColor)", inset: false });
        commit();
        render();
    };
    return h("div", { class: "dc-css-shadow-editor" }, list,
        h("div", { class: "dc-button-row" },
            createButton("fa-sun", "Add glow", "A glow all around.", () => add(0, 0, 8)),
            createButton("fa-clone", "Add shadow", "A shadow to one side.", () => add(2, 2, 4))));
}

/**
 * @param {string} value
 * @param {(value: string) => void} onCommit
 */
function createNumberValue(value, onCommit) {
    const number = Number(value);
    if (value.trim() === "" || !Number.isFinite(number) || number < 0 || number > 1) {
        return createTextField(value, onCommit);
    }
    const input = h("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(number) });
    const display = h("span", { class: "dc-range-value" }, `${Math.round(number * 100)}%`);
    input.addEventListener("input", () => {
        display.textContent = `${Math.round(Number(input.value) * 100)}%`;
        onCommit(input.value);
    });
    return h("span", { class: "dc-range-row" }, input, display);
}

/**
 * @param {Declaration} declaration
 * @param {PropertyInfo} info
 * @param {string[]} keyframes
 * @param {(value: string) => void} onCommit
 */
function createValueEditor(declaration, info, keyframes, onCommit) {
    const { value } = declaration;
    switch (info.kind) {
        case "color":
            return describeThemeColor(value) || parseCssColor(value) ? createColorValue(value, onCommit) : createTextField(value, onCommit);
        case "length":
            return createLengthValue(value, onCommit);
        case "shadow":
            return createShadowValue(value, info, onCommit);
        case "number":
            return createNumberValue(value, onCommit);
        case "select": {
            const options = [...new Set([...(info.options ?? []), value])];
            const select = h("select", { class: "text_pole" }, ...options.map(option => h("option", { value: option }, option)));
            select.value = value;
            select.addEventListener("change", () => onCommit(select.value));
            return select;
        }
        case "font":
            return createSuggestedText(value, onCommit, listFontFamilies());
        case "animation":
            return createSuggestedText(value, onCommit, keyframes.map(name => `${name} 5s ease-in-out infinite`));
        default:
            return createTextField(value, onCommit);
    }
}

/**
 * Edits CSS with controls, part by part, or as code. Edits from the controls change only their own text.
 *
 * @param {object} options
 * @param {() => string} options.get
 * @param {(css: string) => void} options.set
 * @returns {{ element: HTMLElement, refresh: () => void }}
 */
export function createCssEditor({ get, set }) {
    let css = get();
    let view = "visual";
    /** Rules whose cards are open, by their selector. @type {Set<string>} */
    const open = new Set();

    const update = (/** @type {string} */ next, /** @type {boolean} */ rerender) => {
        css = next;
        set(next);
        if (rerender) {
            render();
        }
        else {
            renderNotes(parseCss(css));
        }
    };

    const visual = h("div", { class: "dc-css-visual" });
    const code = h("textarea", { class: "text_pole dc-prompt-area dc-css-code", rows: 16, spellcheck: false, placeholder: "No CSS yet." });
    let codeTimer = 0;
    /** Typing is shown after a pause; leaving the box, like to press Save, shows it at once. */
    const flushCode = () => {
        if (codeTimer) {
            clearTimeout(codeTimer);
            codeTimer = 0;
            if (code.value !== css) {
                update(code.value, false);
            }
        }
    };
    code.addEventListener("input", () => {
        clearTimeout(codeTimer);
        codeTimer = window.setTimeout(flushCode, 400);
    });
    code.addEventListener("blur", flushCode);
    const codeView = h("div", { class: "dc-css-code-view" },
        h("small", { class: "dc-hint" }, "The same CSS as code. Changes show right away; what the controls don't understand is only edited here."),
        code);
    const notes = h("div", { class: "dc-css-notes" });

    const switchButton = (/** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ label) => {
        const button = h("button", { type: "button", class: "dc-part" }, h("i", { class: `fa-solid ${icon}` }), h("span", {}, label));
        button.addEventListener("click", () => {
            clearTimeout(codeTimer);
            if (view === "code" && code.value !== css) {
                update(code.value, false);
            }
            view = id;
            render();
        });
        return button;
    };
    const visualButton = switchButton("visual", "fa-sliders", "Visual");
    const codeButton = switchButton("code", "fa-code", "Code");

    /** @param {string} selector */
    function openOrAddRule(selector) {
        const existing = getRules(parseCss(css)).find(rule => rule.selector === selector.replace(/\s+/g, " ").trim());
        open.add(existing?.selector ?? selector.trim());
        if (existing) {
            render();
            return;
        }
        update(addRule(css, selector).text, true);
    }

    const partSelect = h("select", { class: "text_pole dc-css-add-part" });
    partSelect.addEventListener("change", () => {
        const selector = partSelect.value;
        partSelect.value = "";
        if (selector) {
            openOrAddRule(selector);
        }
    });

    async function pick() {
        const element = await pickElement();
        if (!element) {
            return;
        }
        const candidates = getCandidates(element);
        if (candidates.length === 0) {
            return;
        }
        let chosen = candidates[0].selector;
        if (candidates.length > 1) {
            const name = uniqueId();
            const list = h("div", { class: "dc-css-candidates" }, ...candidates.map((candidate, i) => {
                const radio = h("input", { type: "radio", name, value: candidate.selector, checked: i === 0 });
                radio.addEventListener("change", () => chosen = candidate.selector);
                return h("label", { class: "checkbox_label" }, radio,
                    h("span", {}, ...(candidate.label !== candidate.selector ? [h("b", {}, candidate.label), " "] : []),
                        h("code", {}, candidate.selector), h("small", { class: "dc-hint" }, ` · ${candidate.count} on the page`)));
            }));
            const popup = new Popup(h("div", { class: "dc-editor" }, h("h3", {}, "Which part?"), h("small", { class: "dc-hint" }, "What you clicked, and what it's in."), list),
                POPUP_TYPE.CONFIRM, "", { okButton: "Style it", cancelButton: "Cancel" });
            popup.dlg.classList.add("dc-candidates-popup", PROTECTED_CLASS);
            if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) {
                return;
            }
        }
        openOrAddRule(chosen);
    }

    /**
     * @param {StyleRule} rule
     * @param {number} ruleIndex
     * @param {string[]} keyframes
     */
    function createRuleCard(rule, ruleIndex, keyframes) {
        const label = describeSelector(rule.selector);
        const isRoot = rule.selector === ":root";
        const details = h("details", { class: "dc-css-rule", open: open.has(rule.selector) });
        details.addEventListener("toggle", () => {
            if (details.open) {
                open.add(rule.selector);
                // Shown for a moment, as phones have no hovering.
                if (!isRoot) {
                    highlightParts(rule.selector, 1500);
                }
            }
            else {
                open.delete(rule.selector);
            }
        });

        const remove = createButton("fa-trash-can", "", "Remove this part's style", (event) => {
            event?.preventDefault?.();
            open.delete(rule.selector);
            update(removeRule(css, ruleIndex), true);
        });
        const summary = h("summary", {},
            h("span", { class: "dc-css-rule-title" }, label ?? rule.selector),
            label ? h("code", { class: "dc-css-selector" }, rule.selector) : null,
            h("small", { class: "dc-hint" }, rule.nested ? "edited as code" : `${rule.declarations.filter(d => d.property).length} set`),
            remove);
        if (!isRoot) {
            summary.addEventListener("pointerenter", () => {
                const count = highlightParts(rule.selector);
                summary.title = count < 0 ? "Not a valid selector." : (count === 0 ? "None on the page right now." : `Outlined on the page: ${count}.`);
            });
            summary.addEventListener("pointerleave", () => clearHighlight());
        }

        if (rule.nested) {
            details.append(summary, h("small", { class: "dc-hint" }, "It has rules inside it, which only the code view edits."));
            return details;
        }

        const selectorField = createTextField(rule.selector, (selector) => {
            if (selector && selector !== rule.selector) {
                open.delete(rule.selector);
                open.add(selector);
                update(setSelector(css, ruleIndex, selector), true);
            }
        }, { title: "Which elements it applies to, as a CSS selector." });

        /** @type {Map<string, number>} */
        const seen = new Map();
        const rows = rule.declarations.map((declaration, declarationIndex) => {
            if (!declaration.property) {
                return h("div", { class: "dc-css-row dc-css-invalid" },
                    h("small", { class: "dc-hint dc-hint-warn" }, "Not valid CSS, so browsers ignore it: ", h("code", {}, css.slice(declaration.start, declaration.end).slice(0, 80))),
                    createButton("fa-xmark", "", "Remove it", () => update(removeDeclaration(css, ruleIndex, declarationIndex), true)));
            }
            const key = declaration.property.startsWith("--") ? declaration.property : declaration.property.toLowerCase();
            const nth = seen.get(key) ?? 0;
            seen.set(key, nth + 1);
            const info = getPropertyInfo(declaration.property);
            let important = declaration.important;
            let value = declaration.value;
            const commit = () => update(setDeclaration(css, ruleIndex, declaration.property, value, { important, nth }), false);
            const force = h("input", { type: "checkbox", checked: important });
            force.addEventListener("change", () => {
                important = force.checked;
                commit();
            });
            return h("div", { class: "dc-css-row" },
                h("label", { class: "dc-css-property", title: declaration.property }, info.label),
                h("div", { class: "dc-css-editor-value" }, createValueEditor(declaration, info, keyframes, (next) => {
                    value = next;
                    commit();
                })),
                h("label", { class: "dc-chip dc-css-force", title: "!important: wins over SillyTavern's own styles, even more specific ones." }, force, h("span", {}, "Force")),
                createButton("fa-xmark", "", "Remove", () => update(removeDeclaration(css, ruleIndex, declarationIndex), true)),
                info.hint ? h("small", { class: "dc-hint dc-css-hint" }, info.hint) : null);
        });

        const present = new Set(rule.declarations.map(declaration => declaration.property.toLowerCase()));
        const offered = (isRoot ? [...VARIABLES, ...PROPERTIES] : PROPERTIES).filter(info => !present.has(info.name.toLowerCase()));
        const groups = [...new Set(offered.map(info => info.group))];
        const addSelect = h("select", { class: "text_pole dc-css-add" },
            h("option", { value: "" }, "Add…"),
            ...groups.map(group => h("optgroup", { label: group }, ...offered.filter(info => info.group === group).map(info => h("option", { value: info.name, title: info.hint ?? "" }, info.label)))),
            h("option", { value: "?" }, "Other property…"));
        addSelect.addEventListener("change", async () => {
            let property = addSelect.value;
            addSelect.value = "";
            if (property === "?") {
                const name = await askText("Property", "The name of a CSS property, like text-decoration, or a variable like --my-color.", "");
                property = typeof name === "string" ? name.trim() : "";
                if (!/^(--)?[a-zA-Z_-][\w-]*$/.test(property)) {
                    return;
                }
            }
            if (property) {
                const info = getPropertyInfo(property);
                update(setDeclaration(css, ruleIndex, property, info.example || "initial"), true);
            }
        });

        const extras = [];
        if (!/:hover/.test(rule.selector) && !rule.selector.includes(",") && !isRoot) {
            extras.push(createButton("fa-arrow-pointer", "Hovered look", "Style it differently while the pointer is over it.", () => openOrAddRule(`${rule.selector}:hover`)));
        }
        if (!isRoot) {
            extras.push(createButton("fa-wand-magic-sparkles", "Pulsing glow", "A glow in its text color that comes and goes.", () => {
                // Keyframes go after the rules, so the rule keeps its index.
                const withKeyframes = keyframes.includes(GLOW_PRESET.name) ? css : addAtRule(css, GLOW_PRESET.keyframes);
                update(setDeclaration(withKeyframes, ruleIndex, "animation", GLOW_PRESET.value), true);
            }));
        }

        details.append(summary, h("div", { class: "dc-group-body" },
            h("div", { class: "dc-row", title: "Which elements it applies to, as a CSS selector." }, h("label", {}, "Applies to"), selectorField),
            ...(isRoot ? [h("small", { class: "dc-hint" }, PARTS[0].hint ?? "")] : []),
            ...rows,
            h("div", { class: "dc-button-row" }, addSelect, ...extras)));
        return details;
    }

    function renderNotes(/** @type {import("../theme/css-model.js").CssItem[]} */ items) {
        const atRules = items.filter(item => item.kind === "at");
        const junk = items.filter(item => item.kind === "junk").length;
        const sites = listOutsideSites(css);
        const describeAt = (/** @type {any} */ item) => item.name === "import" ? "a font or style sheet (@import)" : `@${item.name} ${item.prelude}`.trim();
        notes.replaceChildren(
            ...(atRules.length > 0 ? [h("small", { class: "dc-hint" }, "Also in the code: ", [...new Set(atRules.map(describeAt))].join(", "), ".")] : []),
            ...(junk > 0 ? [h("small", { class: "dc-hint dc-hint-warn" }, `${junk} part${junk > 1 ? "s" : ""} of the code ${junk > 1 ? "aren't" : "isn't"} valid CSS, so browsers ignore ${junk > 1 ? "them" : "it"}.`)] : []),
            ...(sites.length > 0 ? [h("small", { class: "dc-hint" }, "Loads files from other sites, which can see your IP address: ", sites.join(", "), ".")] : []));
    }

    function render() {
        visualButton.setAttribute("aria-pressed", String(view === "visual"));
        codeButton.setAttribute("aria-pressed", String(view === "code"));
        visual.hidden = view !== "visual";
        codeView.hidden = view !== "code";
        const items = parseCss(css);
        renderNotes(items);
        if (view === "code") {
            if (document.activeElement !== code) {
                code.value = css;
            }
            return;
        }
        // The hovered card is replaced, so it can't end its outline.
        clearHighlight();
        const rules = getRules(items);
        const keyframes = listKeyframes(items);
        const used = new Set(rules.map(rule => rule.selector));
        partSelect.replaceChildren(h("option", { value: "" }, "Style a part…"),
            ...PARTS.filter(part => !used.has(part.selector)).map(part => h("option", { value: part.selector }, part.label)));
        visual.replaceChildren(
            h("div", { class: "dc-button-row" }, partSelect,
                createButton("fa-crosshairs", "Pick from page", "Click any part of SillyTavern to style it.", () => pick())),
            ...(rules.length === 0 ? [h("small", { class: "dc-hint" }, "No parts are styled yet. Choose one, or pick it on the page.")] : []),
            ...rules.map((rule, i) => createRuleCard(rule, i, keyframes)));
    }

    render();
    return {
        element: h("div", { class: "dc-css-editor" },
            h("div", { class: "dc-parts", role: "group", "aria-label": "How to edit the CSS" }, visualButton, codeButton),
            visual, codeView, notes),
        refresh() {
            const next = get();
            if (next !== css) {
                // Changed elsewhere, like by Undo: that wins over typing that isn't shown yet.
                clearTimeout(codeTimer);
                codeTimer = 0;
                css = next;
                code.value = css;
                render();
            }
        },
    };
}
