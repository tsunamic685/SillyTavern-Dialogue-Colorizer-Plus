import { ExColor } from "../lib/ExColor.js";
import { ensureContrast, withLightness } from "../style/colors.js";
import { ColorSource, FontSource, GradientSource, OtherTextSource } from "../style/constants.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, createLayer, EFFECTS } from "../style/layers.js";
import { createSeparateBubble } from "../style/resolve.js";
import { sanitizeStyle, stylesEqual, toFontFamily } from "../style/schema.js";
import { DIALOGUE_COLOR_STOP, evenlyBandedStops, evenlySpacedStops, normalizeHex } from "../style/stops.js";
import { EXAMPLE_NAME } from "./format.js";
import { extractJson, isUnfinishedThinking } from "./json.js";
import { takeParts } from "./parts.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("../style/layers.js").LayerDefinition} LayerDefinition
 *
 * @typedef {object} StyleProposal
 * @property {CharacterStyle} style
 * @property {string} name What the AI calls the style (may be empty).
 * @property {string} reason The AI's explanation (may be empty).
 * @property {string[]} ignored What couldn't be used, for the user.
 * @property {string[]} unreadable Colors that are hard to read and weren't changed.
 * @property {string[]} adjusted Colors that were changed to stay readable, like `"#111111 → #777777"`.
 */

/** The least contrast of text colors from the AI. Looser than the WCAG's 4.5, to leave room for moods. */
const MIN_CONTRAST = 3;

/** A reply without anything that can be used. Worth trying again. */
export class UnusableReplyError extends Error { }

const isObject = (/** @type {any} */ value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {any} value
 * @returns {string?} `#rrggbb`. Also understands `rgb()`, and drops an alpha channel.
 */
export function toHex(value) {
    if (typeof value !== "string") {
        return null;
    }
    const text = value.trim();
    const rgb = text.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i);
    if (rgb) {
        return `#${rgb.slice(1, 4).map(channel => Math.min(255, Number(channel)).toString(16).padStart(2, "0")).join("")}`;
    }
    return normalizeHex(/^#[0-9a-f]{8}$/i.test(text) ? text.slice(0, 7) : text);
}

/** Words for "the character's own color". */
const OWN_COLOR = /^(dialogue|dialog|bubble|main|self|own|character)( ?color)?$/i;

/**
 * @param {any} value
 * @returns {string?} A hex color or {@link DIALOGUE_COLOR_STOP}.
 */
const toLayerColor = (value) => typeof value === "string" && OWN_COLOR.test(value.trim()) ? DIALOGUE_COLOR_STOP : toHex(value);

/**
 * @param {any} value Can have a unit, like `"4s"`.
 * @returns {number | undefined}
 */
function toNumber(value) {
    const number = typeof value === "string" ? parseFloat(value) : value;
    return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

/** Models often give percentages as fractions. @param {any} value */
function toPercent(value) {
    const number = toNumber(value);
    const isFraction = number !== undefined && number > 0 && number <= 1 && !(typeof value === "string" && value.includes("%"));
    return isFraction ? number * 100 : number;
}

/** @param {any} value */
const toBoolean = (value) => value === "true" ? true : (value === "false" ? false : value);

/** @param {Record<string, any>} object */
const withoutUndefined = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

/** Reads an AI's reply. Everything in it is optional, and anything that doesn't make sense is skipped. */
class ReplyReader {
    /** @type {string[]} */
    ignored = [];

    /**
     * @param {any} raw
     * @param {{ source: string, custom: string }} base
     */
    color(raw, base) {
        const value = isObject(raw) ? raw : { custom: raw };
        const text = String((isObject(raw) ? raw.source : raw) ?? "").trim().toLowerCase();
        const hex = toHex(value.custom ?? value.color ?? value.hex ?? value.value);
        if (text === ColorSource.AVATAR || text === ColorSource.NONE) {
            return { ...base, source: text };
        }
        if (hex) {
            return { source: ColorSource.CUSTOM, custom: hex };
        }
        if (raw !== undefined) {
            this.ignored.push("a color that isn't valid");
        }
        return base;
    }

    /**
     * @param {any} raw
     * @param {any} base
     * @param {string} flag What turns the gradient on.
     */
    gradient(raw, base, flag) {
        if (raw === undefined || raw === null) {
            return base;
        }
        if (raw === false || (typeof raw === "string" && /^(none|off|false)$/i.test(raw))) {
            return { ...base, [flag]: false };
        }
        const value = Array.isArray(raw) ? { stops: raw } : raw;
        if (!isObject(value)) {
            return base;
        }
        const rawStops = [value.stops, value.colors].find(list => Array.isArray(list) && list.length > 0);
        const banded = toBoolean(value.banded) ?? base.banded;
        const stops = rawStops ? this.#stops(rawStops, banded) : [];
        const source = Object.values(GradientSource).includes(value.source) ? value.source : undefined;
        const on = toBoolean(value[flag] ?? value.enabled);
        return {
            ...base,
            ...withoutUndefined({
                type: value.type, angle: toNumber(value.angle), hueShift: toNumber(value.hueShift), count: toNumber(value.count), banded,
                // New stops are meant to be seen, unless it clearly asked for automatic colors.
                source: source ?? (stops.length >= 2 ? GradientSource.CUSTOM : undefined),
                stops: stops.length >= 2 ? stops : undefined,
            }),
            // So is a gradient that was described without turning it on.
            [flag]: typeof on === "boolean" ? on : (stops.length >= 2 || source !== undefined ? true : base[flag]),
        };
    }

    /**
     * @param {any[]} raw
     * @param {boolean} banded
     */
    #stops(raw, banded) {
        const parsed = raw.map(stop => {
            const value = isObject(stop) ? stop : { color: stop };
            return { color: toLayerColor(value.color ?? value.hex ?? value.custom), position: toNumber(value.position), opacity: toPercent(value.opacity) ?? 100 };
        }).filter(stop => stop.color !== null);
        if (parsed.length < raw.length) {
            this.ignored.push("gradient colors that aren't valid");
        }
        const positions = parsed.map(stop => stop.position);
        const hasPositions = positions.every(position => position !== undefined) && new Set(positions).size > 1;
        const isFraction = hasPositions && Math.max(...positions) <= 1;
        const spaced = (banded ? evenlyBandedStops : evenlySpacedStops)(parsed.map(stop => /** @type {string} */ (stop.color)));
        return parsed.slice(0, 10).map((stop, i) => ({
            ...stop, position: hasPositions ? Number(stop.position) * (isFraction ? 100 : 1) : spaced[i].position,
        }));
    }

    /**
     * Reads lists of layers. Layers in the wrong list are moved to the right one.
     *
     * @param {any} raw
     * @param {Record<string, LayerDefinition>[]} groups
     * @returns {import("../style/layers.js").Layer[][]?} For each group, or `null` if nothing was given.
     */
    layers(raw, groups) {
        if (raw === undefined) {
            return null;
        }
        const list = Array.isArray(raw)
            ? raw
            // A single layer, or layers by their type.
            : (isObject(raw) ? (raw.type ? [raw] : Object.entries(raw).map(([type, value]) => ({ type, ...(isObject(value) ? value : {}), enabled: value !== false && value?.enabled !== false }))) : (typeof raw === "string" && !/^(none|off)$/i.test(raw) ? [raw] : []));
        const result = groups.map(() => /** @type {import("../style/layers.js").Layer[]} */ ([]));
        for (const item of list) {
            const value = isObject(item) ? item : { type: item };
            const name = String(value.type ?? value.name ?? value.effect ?? value.animation ?? "").trim();
            const key = name.toLowerCase().replace(/[^a-z]/g, "");
            const matches = (/** @type {Record<string, LayerDefinition>} */ definitions) => Object.keys(definitions).find(type =>
                type === key || definitions[type].label.toLowerCase().replace(/[^a-z]/g, "") === key);
            const group = groups.findIndex(matches);
            if (group === -1) {
                if (name && !/^none$/i.test(name)) {
                    this.ignored.push(`“${name.slice(0, 40)}”, which doesn't exist`);
                }
                continue;
            }
            const type = /** @type {string} */ (matches(groups[group]));
            result[group].push(createLayer(groups[group], type, this.#layerValues(groups[group][type], value)));
        }
        return result;
    }

    /**
     * @param {LayerDefinition} definition
     * @param {Record<string, any>} value
     */
    #layerValues({ params }, value) {
        return {
            enabled: toBoolean(value.enabled),
            ...Object.fromEntries(Object.entries(params).map(([key, param]) => {
                const raw = value[key] ?? (key === "speed" ? value.duration : undefined) ?? (key === "size" ? value.width ?? value.radius : undefined);
                switch (param.kind) {
                    case "number":
                        return [key, param.unit === "%" && param.min >= 5 ? toPercent(raw) : toNumber(raw)];
                    case "color":
                        return [key, toLayerColor(raw) ?? undefined];
                    case "boolean":
                        return [key, toBoolean(raw)];
                    default:
                        return [key, typeof raw === "string" ? raw.toLowerCase() : raw];
                }
            })),
        };
    }
}

/**
 * Turns an AI's reply into a style. Only the allowed parts can be different from the base.
 *
 * @param {string} reply
 * @param {object} options
 * @param {CharacterStyle} options.base
 * @param {string[]} options.parts
 * @param {(family: string) => { source: string, family: string }?} options.findFont Where a font can be had on this
 * device, or `null` if it can't.
 * @param {{ background: [number, number, number], showsBubbles: boolean }?=} options.on What text is shown on without
 * bubbles of its own.
 * @param {boolean=} options.correct Make the AI's text colors readable on it, instead of only pointing them out.
 * @returns {StyleProposal}
 * @throws {UnusableReplyError}
 */
export function parseStyleReply(reply, { base, parts, findFont, on = null, correct = true }) {
    const raw = extractJson(reply);
    if (!raw) {
        throw new UnusableReplyError(isUnfinishedThinking(reply)
            ? "The AI was still thinking when its reply ended. Raise the reply length in Extensions → Dialogue Colorizer → AI."
            : "The AI's reply didn't contain a JSON object.");
    }
    const reader = new ReplyReader();
    const style = structuredClone(base);

    style.color = reader.color(raw.color ?? raw.dialogue, base.color);
    if (isObject(raw.targets)) {
        for (const key of /** @type {const} */ (["dialogue", "names", "narration"])) {
            style.targets[key] = toBoolean(raw.targets[key]) ?? style.targets[key];
        }
    }
    style.narrationStrength = toPercent(raw.narrationStrength) ?? style.narrationStrength;
    readOtherText(reader, raw.otherText, style);
    style.gradient = reader.gradient(raw.gradient, base.gradient, "text");

    // Animations in the list of effects replace animations only if there's no list of their own, and the other way around.
    const animations = reader.layers(raw.animations ?? raw.animation, [ANIMATIONS, EFFECTS]);
    const effects = reader.layers(raw.effects ?? raw.effect, [EFFECTS, ANIMATIONS]);
    if (animations || effects?.[1].length) {
        style.animations = [...(animations?.[0] ?? []), ...(effects?.[1] ?? [])];
    }
    if (effects || animations?.[1].length) {
        style.effects = [...(effects?.[0] ?? []), ...(animations?.[1] ?? [])];
    }

    readBubbles(reader, raw.bubbles ?? raw.bubble, style);
    if (parts.includes("font")) {
        readFont(reader, raw.font, style, findFont);
    }

    const result = takeParts(base, sanitizeStyle(style), parts);
    if (stylesEqual(result, sanitizeStyle(base))) {
        throw new UnusableReplyError(reader.ignored.length > 0
            ? `The AI only suggested what can't be used: ${[...new Set(reader.ignored)].join(", ")}.`
            : "The AI's reply didn't change anything.");
    }
    const changed = on ? makeReadable(correct ? result : structuredClone(result), base, on) : [];
    return {
        style: result, adjusted: correct ? changed : [], unreadable: correct ? [] : changed.map(change => change.split(" ")[0]), name: toName(raw.name), reason: typeof raw.reason === "string" ? raw.reason.trim().slice(0, 400) : "", ignored: [...new Set(reader.ignored)],
    };
}

/**
 * @param {any} value
 * @returns {string} One short line; empty if it isn't a name.
 */
function toName(value) {
    const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”.]+$/g, "") : "";
    if (name === EXAMPLE_NAME) {
        return "";
    }
    return name.length > 60 ? `${name.slice(0, 59)}…` : name;
}

/**
 * @param {ReplyReader} reader
 * @param {any} raw `{ color: "theme" | "#rrggbb", readable }`.
 * @param {CharacterStyle} style Changed in place.
 */
function readOtherText(reader, raw, style) {
    if (!isObject(raw)) {
        return;
    }
    const color = raw.color ?? raw.custom;
    if (typeof color === "string" && /^(theme|none|default)$/i.test(color.trim())) {
        style.otherText.source = OtherTextSource.THEME;
    }
    else if (color !== undefined) {
        const hex = toHex(color);
        if (hex) {
            style.otherText.source = OtherTextSource.CUSTOM;
            style.otherText.custom = hex;
        }
        else {
            reader.ignored.push("an other text color that isn't valid");
        }
    }
    style.otherText.readable = toBoolean(raw.readable) ?? style.otherText.readable;
}

/**
 * Makes text colors readable that the AI changed.
 *
 * @param {CharacterStyle} style Changed in place.
 * @param {CharacterStyle} base
 * @param {{ background: [number, number, number], showsBubbles: boolean }} on
 * @returns {string[]}
 */
export function makeReadable(style, base, on) {
    const { bubble, color } = style;
    /** @type {ExColor} */
    let background = ExColor.fromRgb(on.background);
    if (on.showsBubbles && style.targets.bubbles) {
        if (bubble.separate && bubble.color.source === ColorSource.CUSTOM) {
            background = ExColor.fromHex(bubble.color.custom);
        }
        else if (!bubble.separate && color.source === ColorSource.CUSTOM) {
            // Follows the text, with another lightness.
            background = withLightness(ExColor.fromHex(color.custom), style.bubbleLightness);
        }
    }
    const { r, g, b } = background.toRgb();
    /** @type {string[]} */
    const adjusted = [];
    const adjust = (/** @type {string} */ hex) => {
        const readable = `#${ensureContrast(ExColor.fromHex(hex), [r, g, b], MIN_CONTRAST).toHex()}`;
        if (readable !== hex) {
            adjusted.push(`${hex} → ${readable}`);
        }
        return readable;
    };
    if (style.color.source === ColorSource.CUSTOM && style.color.custom !== base.color.custom) {
        style.color.custom = adjust(style.color.custom);
    }
    if (style.gradient.source === GradientSource.CUSTOM) {
        const known = new Set(base.gradient.stops.map(stop => stop.color));
        for (const stop of style.gradient.stops) {
            if (stop.color !== DIALOGUE_COLOR_STOP && !known.has(stop.color)) {
                stop.color = adjust(stop.color);
            }
        }
    }
    return [...new Set(adjusted)];
}

/**
 * @param {ReplyReader} reader
 * @param {any} raw
 * @param {CharacterStyle} style Changed in place.
 */
function readBubbles(reader, raw, style) {
    if (!isObject(raw)) {
        return;
    }
    style.targets.bubbles = toBoolean(raw.show ?? raw.enabled) ?? style.targets.bubbles;
    style.bubbleLightness = toNumber(raw.lightness) ?? style.bubbleLightness;
    const describesOwn = raw.color !== undefined || raw.animations !== undefined || raw.effects !== undefined;
    // Its own colors only make sense separately.
    const separate = toBoolean(raw.separate) ?? (describesOwn || style.bubble.separate);
    if (separate !== true) {
        style.bubble.separate = false;
        const enabled = toBoolean(isObject(raw.gradient) ? raw.gradient.enabled : raw.gradient);
        style.gradient.bubbles = typeof enabled === "boolean" ? enabled : style.gradient.bubbles;
        return;
    }
    const bubble = style.bubble.separate ? style.bubble : createSeparateBubble(style);
    const animations = reader.layers(raw.animations, [BUBBLE_ANIMATIONS, BUBBLE_EFFECTS]);
    const effects = reader.layers(raw.effects, [BUBBLE_EFFECTS, BUBBLE_ANIMATIONS]);
    style.bubble = {
        separate: true,
        color: reader.color(raw.color, bubble.color),
        gradient: reader.gradient(raw.gradient, bubble.gradient, "enabled"),
        animations: animations || effects?.[1].length ? [...(animations?.[0] ?? []), ...(effects?.[1] ?? [])] : bubble.animations,
        effects: effects || animations?.[1].length ? [...(effects?.[0] ?? []), ...(animations?.[1] ?? [])] : bubble.effects,
    };
}

/**
 * @param {ReplyReader} reader
 * @param {any} raw
 * @param {CharacterStyle} style Changed in place.
 * @param {(family: string) => { source: string, family: string }?} findFont
 */
function readFont(reader, raw, style, findFont) {
    const value = typeof raw === "string" ? { family: raw } : raw;
    if (!isObject(value)) {
        return;
    }
    const before = structuredClone(style.font);
    const size = toNumber(value.size);
    style.font.size = size === undefined ? style.font.size : (size <= 3 ? size * 100 : size);
    if (isObject(value.targets)) {
        for (const key of /** @type {const} */ (["dialogue", "names", "other"])) {
            style.font.targets[key] = toBoolean(value.targets[key]) ?? style.font.targets[key];
        }
    }
    if (value.source === FontSource.NONE || /^(none|default|theme|normal)$/i.test(String(value.family ?? ""))) {
        Object.assign(style.font, { source: FontSource.NONE, family: "", fallback: "" });
        return;
    }
    const family = toFontFamily(value.family ?? value.name);
    if (!family || family === style.font.family) {
        return;
    }
    const found = findFont(family);
    if (found) {
        Object.assign(style.font, { ...found, fallback: "" });
    }
    else {
        // Its size and targets were meant for that font.
        style.font = before;
        reader.ignored.push(`the font “${family}”, which isn't available here`);
    }
}
