import test from "node:test";
import assert from "node:assert/strict";
import { ExColor } from "../src/lib/ExColor.js";
import { buildJsonSchema, createExample, describeFonts, getFormatTexts, toAiFormat } from "../src/ai/format.js";
import { extractJson } from "../src/ai/json.js";
import { parseStyleReply, toHex, UnusableReplyError } from "../src/ai/parse.js";
import { AI_PARTS, AI_STRENGTHS, takeParts } from "../src/ai/parts.js";
import { buildPrompt, fillMacros } from "../src/ai/prompt.js";
import { addImage, checkImage, createContent, describeRequest } from "../src/ai/image.js";
import { CONCERNS } from "../src/ai/concerns.js";
import { correctsColors, MODEL_LEVELS } from "../src/ai/levels.js";
import { getText, MACROS, setText, TEXTS } from "../src/ai/texts.js";
import { createDefaultAi, getModelSettings, sanitizeAi } from "../src/settings/ai.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, createLayer, EFFECTS } from "../src/style/layers.js";
import { createDefaultStyle, sanitizeStyle } from "../src/style/schema.js";
import { sanitizeCore } from "../src/settings/core.js";

const ALL = Object.keys(AI_PARTS);
const fonts = { local: ["Georgia"], google: ["Caveat", "Cinzel"] };
const findFont = (family) => fonts.local.includes(family) ? { source: "local", family } : (fonts.google.includes(family) ? { source: "google", family } : null);
const parse = (reply, parts = ALL, base = createDefaultStyle()) =>
    parseStyleReply(typeof reply === "string" ? reply : JSON.stringify(reply), { base, parts, findFont });

/** A style that's different from the default in every part. */
const everything = () => sanitizeStyle({
    color: { source: "custom", custom: "#123456" }, targets: { dialogue: false, names: true, narration: true, bubbles: true }, narrationStrength: 20, bubbleLightness: 0.4,
    otherText: { source: "custom", custom: "#222222", readable: true },
    gradient: { text: true, bubbles: true, source: "custom", stops: [{ color: "#ff0000", position: 10 }, { color: "dialogue", position: 80, opacity: 50 }], type: "radial", angle: 30, hueShift: 90, count: 5, banded: true },
    animations: [createLayer(ANIMATIONS, "pan", { bubbles: true, speed: 9 }), createLayer(ANIMATIONS, "shimmer", { color: "#00ff00" })],
    effects: [createLayer(EFFECTS, "glow", { size: 7 }), createLayer(EFFECTS, "underline", { line: "wavy" })],
    bubble: { separate: true, color: { source: "custom", custom: "#654321" }, gradient: { enabled: true, banded: true }, animations: [createLayer(BUBBLE_ANIMATIONS, "pulse")], effects: [createLayer(BUBBLE_EFFECTS, "outline", { size: 3 })] },
    font: { source: "google", family: "Caveat", size: 130, targets: { dialogue: true, names: true, other: true } },
});

test("unticked parts can't be changed, whatever the reply says", () => {
    const reply = toAiFormat(everything(), ALL);
    for (const base of [createDefaultStyle(), everything()]) {
        const target = base.color.source === "custom" ? toAiFormat(createDefaultStyle(), ALL) : reply;
        for (const part of ALL) {
            let style;
            try {
                ({ style } = parse(target, [part], base));
            }
            catch (error) {
                assert.ok(error instanceof UnusableReplyError);
                continue;
            }
            for (const other of ALL.filter(other => other !== part)) {
                // Taking only that part from the result changes nothing.
                assert.deepEqual(takeParts(base, style, [other]), sanitizeStyle(base), `${part} changed ${other}`);
            }
            assert.notDeepEqual(style, sanitizeStyle(base), part);
        }
    }
});

test("every part together covers the whole style", () => {
    assert.deepEqual(takeParts(createDefaultStyle(), everything(), ALL), everything());
    assert.deepEqual(takeParts(everything(), createDefaultStyle(), []), everything());
});

test("a style survives being sent to the AI and back", () => {
    const { style } = parse(toAiFormat(everything(), ALL));
    const expected = everything();
    // Whether animations also move bubbles that aren't separate isn't part of the format.
    expected.animations.forEach(layer => { if ("bubbles" in layer) { layer.bubbles = false; } });
    expected.gradient.bubbles = false;
    // What isn't in use isn't sent: options of automatic colors with custom ones, and the other way around.
    const { count, hueShift } = style.gradient;
    Object.assign(expected.gradient, { count, hueShift });
    assert.equal(expected.bubble.gradient.source, "hue");
    expected.bubble.gradient.stops = style.bubble.gradient.stops;
    assert.deepEqual(style, expected);
});

const promptOptions = (changes = {}) => {
    const ai = createDefaultAi();
    return {
        edited: ai.texts, level: "capable", info: { name: "A", description: "d".repeat(5000), personality: "", scenario: "{{theme}} here" }, sendCard: true,
        style: createDefaultStyle(), parts: ALL, strength: "auto", ownStrengths: [], concerns: ai.concerns, ownConcerns: [], request: "", theme: "THEME-TEXT",
        palette: [{ name: "avatar", hex: "#ffcc88" }, { name: "ice blue", hex: "#88ccff" }], fonts, ...changes,
    };
};

test("the format describes every option of the editor", () => {
    const texts = getFormatTexts(false);
    for (const [part, definitions] of [["effects", EFFECTS], ["animation", ANIMATIONS], ["bubbles", BUBBLE_EFFECTS], ["bubbles", BUBBLE_ANIMATIONS]]) {
        for (const [type, { params }] of Object.entries(definitions)) {
            const line = texts[part].split("\n").find(line => line.trim().startsWith(type));
            assert.ok(line, type);
            for (const key of Object.keys(params).filter(key => key !== "bubbles")) {
                assert.ok(line.includes(key), `${type}: ${key}`);
            }
        }
    }
    assert.ok(getFormatTexts(true).effects.length < texts.effects.length / 1.5);
    assert.equal(describeFonts({ local: [], google: [] }), "\"none\" (normal font)");
});

test("every level's prompt is complete, and only has what may be changed", () => {
    for (const level of Object.keys(MODEL_LEVELS)) {
        const { system, prompt } = buildPrompt(promptOptions({ level }));
        assert.ok(system.length > 10 && !system.includes("{{"), level);
        // The one in the card isn't ours.
        assert.deepEqual(prompt.match(/\{\{\w+\}\}/g), ["{{theme}}"], level);
        assert.ok(prompt.includes("THEME-TEXT") && prompt.includes("shimmer") && prompt.includes("Caveat"));
        const some = buildPrompt(promptOptions({ level, parts: ["font"] })).prompt;
        assert.ok(!some.includes("shimmer") && !some.includes("\"color\""), level);
    }
    const lengths = Object.keys(MODEL_LEVELS).map(level => buildPrompt(promptOptions({ level, info: { name: "A", description: "", personality: "", scenario: "" } })).prompt.length);
    assert.ok(lengths[0] < lengths[1], "small models get less");
    assert.ok(lengths[2] < lengths[1], "frontier models get no advice");
    assert.ok(Math.max(...lengths) < 5000, `prompts are short: ${lengths}`);
});

test("how much of the card is sent", () => {
    const length = (changes) => (buildPrompt(promptOptions(changes)).prompt.match(/d{50,}/)?.[0] ?? "").length;
    assert.deepEqual(["small", "capable", "frontier"].map(level => length({ level })), [1200, 2000, 5000]);
    assert.equal(length({ sendCard: false }), 0);
    assert.ok(buildPrompt(promptOptions({ sendCard: false })).prompt.includes("Name: A"));
    assert.ok(!buildPrompt(promptOptions({ sendCard: false })).prompt.includes("}} here"));
});

test("strengths and concerns, with the user's own", () => {
    const ownStrengths = [{ id: "own-a", label: "Mine", text: "ONLY-A-BIT" }];
    const ownConcerns = [{ id: "own-b", label: "Pink", text: "NO-PINK" }];
    const prompt = (changes) => buildPrompt(promptOptions({ ownStrengths, ownConcerns, ...changes })).prompt;
    assert.ok(prompt({}).includes(TEXTS.request.defaults.capable));
    assert.ok(prompt({ request: "Colder", strength: "subtle" }).includes("Request: Colder Make only subtle"));
    assert.ok(prompt({ strength: "own-a" }).includes("ONLY-A-BIT"));
    const { concerns } = createDefaultAi();
    assert.deepEqual(Object.keys(concerns).filter(key => concerns[key]), ["flashing", "readability"]);
    assert.ok(prompt({}).includes(CONCERNS.flashing.text) && !prompt({}).includes(CONCERNS.gpu.text) && !prompt({}).includes("NO-PINK"));
    assert.ok(prompt({ concerns: { gpu: true, "own-b": true } }).includes(`${CONCERNS.gpu.text} NO-PINK`));
    assert.ok(!prompt({ concerns: {} }).includes(CONCERNS.flashing.text));
});

test("every text can be edited, for each level", () => {
    const edited = createDefaultAi().texts;
    for (const key of Object.keys(TEXTS)) {
        for (const level of Object.keys(MODEL_LEVELS)) {
            assert.ok(TEXTS[key].defaults[level], `${key} ${level}`);
        }
        setText(edited, "small", key, `EDIT-${key}`);
        assert.equal(getText(edited, "small", key), `EDIT-${key}`);
        assert.equal(getText(edited, "capable", key), TEXTS[key].defaults.capable);
        setText(edited, "small", key, TEXTS[key].defaults.small);
    }
    // Defaults aren't stored.
    assert.deepEqual(edited, createDefaultAi().texts);
    const texts = { ...createDefaultAi().texts, capable: { main: "{{request}}|{{format}}|{{concerns}}", "format.intro": "INTRO {{fonts}}", "format.colors": "", "strength.bold": "WILD", "concern.flashing": "CALM" } };
    const { prompt } = buildPrompt(promptOptions({ edited: texts, parts: ["colors"], strength: "bold", request: "x" }));
    assert.equal(prompt, `x WILD|INTRO ${describeFonts(fonts)}|CALM ${CONCERNS.readability.text}`);
    // Leaving out the format is up to the user.
    assert.equal(buildPrompt(promptOptions({ edited: { ...texts, capable: { main: "Hi {{unknown}}" } } })).prompt, "Hi {{unknown}}");
    for (const name of [...JSON.stringify(TEXTS).matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1])) {
        assert.ok(Object.hasOwn(MACROS, name), name);
    }
    assert.equal(fillMacros("{{toString}} {{A}}", name => ({ a: "1" })[name === "tostring" ? "" : name]), "{{toString}} 1");
});

test("examples and replies of small models are understood", () => {
    for (const parts of [...ALL.map(part => [part]), ALL]) {
        try {
            parse(createExample(parts, "#ffcc88"), parts);
            assert.ok(buildPrompt(promptOptions({ level: "small", parts })).prompt.includes("ice blue #88ccff"));
        }
        catch (error) {
            // Examples of only these parts change nothing.
            assert.ok(["font", "animation"].includes(parts.join()), parts.join());
        }
    }
    const { style } = parse({ bubbles: { show: true, color: { source: "custom", custom: "#203040" } } });
    assert.deepEqual([style.bubble.separate, style.bubble.color.custom], [true, "#203040"]);
});

/** Any value that fits a schema. */
const sample = (schema, pick = 0) => {
    if (schema.anyOf) {
        return sample(schema.anyOf[pick % schema.anyOf.length], pick);
    }
    if (schema.enum) {
        return schema.enum[pick % schema.enum.length];
    }
    switch (schema.type) {
        case "object":
            return Object.fromEntries(Object.entries(schema.properties).map(([key, child]) => [key, sample(child, pick)]));
        case "array":
            return schema.items.anyOf ? schema.items.anyOf.map((_, i) => sample(schema.items, i)) : [sample(schema.items, pick), sample(schema.items, pick)];
        case "string":
            return "#88ccff";
        default:
            return schema.type === "number" ? 20 : true;
    }
};

test("whatever fits the schema is understood", () => {
    for (const simple of [false, true]) {
        for (const parts of [...ALL.map(part => [part]), ALL]) {
            const schema = buildJsonSchema(parts, fonts, simple);
            const value = { ...sample(schema), reason: "x" };
            if (value.font) {
                value.font = { ...value.font, source: "google", family: "Caveat" };
            }
            const { style, ignored } = parse(value, parts);
            assert.deepEqual(ignored, [], parts.join());
            if (parts.includes("effects")) {
                assert.equal(style.effects.length, simple ? 4 : Object.keys(EFFECTS).length);
            }
            if (parts.includes("colors")) {
                assert.equal(style.color.custom, "#88ccff");
            }
        }
    }
    assert.deepEqual(buildJsonSchema(["font"], { local: [], google: [] }).properties.font.properties.source.enum, ["none"]);
});

test("nothing in the schema is optional, and it has no ranges", () => {
    // Gemini left out the color itself while it was optional, and rejected larger schemas with ranges.
    const walk = (node) => {
        if (node.type === "object") {
            assert.deepEqual(node.required, Object.keys(node.properties));
            assert.equal(node.additionalProperties, false);
            Object.values(node.properties).forEach(walk);
        }
        for (const key of ["minimum", "maximum", "maxItems"]) {
            assert.ok(!(key in node), key);
        }
        [...(node.anyOf ?? []), ...(node.items ? [node.items] : [])].forEach(walk);
    };
    walk(buildJsonSchema(ALL, fonts));
    walk(buildJsonSchema(ALL, fonts, true));
    assert.ok(JSON.stringify(buildJsonSchema(ALL, fonts, true)).length < JSON.stringify(buildJsonSchema(ALL, fonts)).length / 2);
});

test("JSON is found in all kinds of replies", () => {
    const value = { reason: "x", color: { custom: "#fff" } };
    const json = JSON.stringify(value);
    for (const reply of [
        json, `Sure! Here it is:\n\`\`\`json\n${json}\n\`\`\`\nEnjoy!`, `<think>Maybe {"a": 1}?</think>${json}`, `thinking {"a":1}</think>\n${json}`,
        "{reason: 'x', color: {custom: '#fff'}}", "{\"reason\": \"x\", \"color\": {\"custom\": \"#fff\",},}",
        "{\n// the reason\n\"reason\": \"x\", /* color */ \"color\": {\"custom\": \"#fff\"}}", "{“reason”: “x”, “color”: {“custom”: “#fff”}}",
        `{"a": 1}\n${json}`, "{\"reason\": \"x\", \"color\": {\"custom\": \"#fff\"}", "{\"reason\": \"x\", \"color\": {\"custom\": \"#fff",
    ]) {
        assert.deepEqual(extractJson(reply), value, reply);
    }
    assert.deepEqual(extractJson("{\"reason\": \"x\", \"color\": {\"custom\": \"#fff\"}, \"effects\": [{\"type\": \"glow\", \"size\":"), { ...value, effects: [{ type: "glow" }] });
    assert.deepEqual(extractJson("{\"reason\": \"has } and { and \\\" in it\"}"), { reason: "has } and { and \" in it" });
    assert.equal(extractJson("<think>Maybe {\"color\": \"#fff\"} or"), null);
    assert.throws(() => parse("<think>Maybe {\"color\": \"#fff\"} or"), /still thinking/);
    assert.throws(() => parse("<think>a</think>No."), /JSON/);
    // The answer, in a tag that's not for it.
    assert.deepEqual(extractJson(`<think>\n${json}`), value);
    assert.deepEqual(extractJson(`<think> ${json} </think>`), value);
    assert.deepEqual(extractJson(`<think> {"a": 1} </think> ${json}`), value);
    for (const reply of ["", "No.", "{", "[1, 2]", undefined, "}{"]) {
        assert.ok(!extractJson(reply) || Object.keys(extractJson(reply)).length === 0, String(reply));
    }
});

test("colors in other notations", () => {
    assert.deepEqual(["#FFF", "ff0000", "rgb(1, 2, 3)", "rgba(255 0 0 / 50%)", "#11223344", "red", 5, null].map(toHex),
        ["#ffffff", "#ff0000", "#010203", "#ff0000", "#112233", null, null, null]);
    assert.deepEqual(parse({ color: "#abc" }).style.color, { source: "custom", custom: "#aabbcc" });
    assert.equal(parse({ color: "none" }).style.color.source, "none");
    assert.equal(parse({ dialogue: "#abc" }).style.color.custom, "#aabbcc");
});

test("gradients in other notations", () => {
    const list = parse({ gradient: ["dialogue", "#f00", "rgb(0,0,255)"] }).style.gradient;
    assert.deepEqual([list.text, list.source, list.stops.map(stop => stop.position)], [true, "custom", [0, 50, 100]]);
    const fractions = parse({ gradient: { stops: [{ color: "#f00", position: 0, opacity: 0.5 }, { color: "#00f", position: 0.4 }] } }).style.gradient;
    assert.deepEqual(fractions.stops.map(stop => [stop.position, stop.opacity]), [[0, 50], [40, 100]]);
    assert.equal(parse({ gradient: { source: "hue", hueShift: "60°" } }).style.gradient.text, true);
    assert.equal(parse({ gradient: false, color: "#fff" }).style.gradient.text, false);
    const { style, ignored } = parse({ gradient: ["#f00", "nope", "#00f"] });
    assert.equal(style.gradient.stops.length, 2);
    assert.equal(ignored.length, 1);
});

test("layers in other notations", () => {
    const types = (layers) => layers.map(layer => layer.type);
    assert.deepEqual(types(parse({ effects: ["glow", "Letter spacing"] }).style.effects), ["glow", "spacing"]);
    assert.deepEqual(types(parse({ effects: { glow: { size: 4 }, bold: true, neon: false } }).style.effects.filter(layer => layer.enabled)), ["glow", "bold"]);
    assert.deepEqual(types(parse({ animations: { type: "Hue Cycle", speed: "6s" } }).style.animations), ["hue"]);
    const mixed = parse({ effects: ["glow", "shimmer"] }).style;
    assert.deepEqual([types(mixed.effects), types(mixed.animations)], [["glow"], ["shimmer"]]);
    const [shadow] = parse({ effects: [{ type: "shadow", opacity: 0.5, x: "3px", color: "main", blur: 999 }] }).style.effects;
    assert.deepEqual([shadow.opacity, shadow.x, shadow.color, shadow.blur], [50, 3, "dialogue", 10]);
    const { ignored } = parse({ effects: ["glow", { type: "explosion" }] });
    assert.match(ignored[0], /explosion/);
    // An empty list removes them, leaving it out doesn't.
    assert.deepEqual(parse({ effects: [] }, ALL, everything()).style.effects, []);
    assert.equal(parse({ color: "#fff" }, ALL, everything()).style.effects.length, 2);
    // Never faster than what's safe.
    assert.equal(parse({ animations: [{ type: "flicker", speed: 0.05 }] }).style.animations[0].speed, 2);
});

test("fonts are only used if they're available", () => {
    assert.deepEqual(Object.values(parse({ font: { source: "google", family: "Georgia" } }).style.font).slice(0, 2), ["local", "Georgia"]);
    assert.equal(parse({ font: "Cinzel" }).style.font.source, "google");
    const { style, ignored } = parse({ color: "#fff", font: { source: "google", family: "Papyrus" } });
    assert.equal(style.font.source, "none");
    assert.match(ignored[0], /Papyrus/);
    // Its size isn't kept without it.
    assert.equal(parse({ color: "#fff", font: { source: "google", family: "Papyrus", size: 140 } }).style.font.size, 100);
    assert.equal(parse({ font: { source: "none" } }, ALL, everything()).style.font.source, "none");
    assert.equal(parse({ font: { family: "Caveat", size: 1.2 } }).style.font.size, 120);
    assert.throws(() => parse({ font: { family: "x\"; } body { color: red" } }), UnusableReplyError);
});

test("bubbles", () => {
    const own = parse({ bubbles: { show: true, color: "#202040", effects: ["outline"], animations: ["shimmer"] } }).style;
    assert.deepEqual([own.targets.bubbles, own.bubble.separate, own.bubble.color.custom, own.bubble.effects[0].type, own.bubble.animations[0].type], [true, true, "#202040", "outline", "shimmer"]);
    const linked = parse({ bubbles: { show: true, lightness: 0.3, gradient: { enabled: true } } }).style;
    assert.deepEqual([linked.bubble.separate, linked.bubbleLightness, linked.gradient.bubbles], [false, 0.3, true]);
});

test("text colors from the AI are made readable", () => {
    const dark = /** @type {[number, number, number]} */ ([23, 23, 23]);
    const read = (reply, base = createDefaultStyle(), showsBubbles = true) => parseStyleReply(JSON.stringify(reply), { base, parts: ALL, findFont, on: { background: dark, showsBubbles } });
    const contrast = (hex, background) => ExColor.contrastRatio(ExColor.hex2rgb(hex), background);
    const { style, adjusted } = read({ color: "#171717", gradient: ["dialogue", "#000080", "#ffffff"] });
    assert.ok(contrast(style.color.custom, dark) >= 3);
    assert.ok(style.gradient.stops.slice(1).every(stop => contrast(stop.color, dark) >= 3));
    assert.equal(style.gradient.stops[2].color, "#ffffff");
    assert.equal(adjusted.length, 2);
    assert.deepEqual(read({ color: "#ff8800" }).adjusted, []);
    // Colors that the user chose aren't touched.
    const base = sanitizeStyle({ color: { source: "custom", custom: "#111111" } });
    assert.equal(read({ effects: ["bold"] }, base).style.color.custom, "#111111");
    // Text is on the bubble, if it has its own color.
    const onBubble = read({ color: "#f0f0f0", bubbles: { show: true, color: "#ffffff" } }).style;
    assert.ok(contrast(onBubble.color.custom, [255, 255, 255]) >= 3);
    // Unless the theme doesn't show bubbles.
    assert.equal(read({ color: "#f0f0f0", bubbles: { show: true, color: "#ffffff" } }, createDefaultStyle(), false).style.color.custom, "#f0f0f0");
    // Bubbles that follow the text.
    const followed = read({ color: "#203080", bubbles: { show: true, lightness: 0.9 } }).style;
    assert.deepEqual(read({ color: "#203080", bubbles: { show: true, lightness: 0.9 } }).adjusted, []);
    assert.equal(followed.color.custom, "#203080");
});

test("smart models' colors are only pointed out", () => {
    const on = { background: /** @type {[number, number, number]} */ ([23, 23, 23]), showsBubbles: true };
    const read = (correct) => parseStyleReply(JSON.stringify({ color: "#171717" }), { base: createDefaultStyle(), parts: ALL, findFont, on, correct });
    assert.deepEqual([read(false).style.color.custom, read(false).unreadable, read(false).adjusted], ["#171717", ["#171717"], []]);
    assert.deepEqual([read(true).unreadable.length, read(true).adjusted.length], [0, 1]);
    assert.deepEqual(["small", "capable", "frontier"].map(level => correctsColors({ level, readable: "auto" })), [true, true, false]);
    assert.equal(correctsColors({ level: "frontier", readable: "on" }), true);
    assert.equal(correctsColors({ level: "small", readable: "off" }), false);
});

test("unusable replies", () => {
    for (const reply of ["I can't do that.", "{}", "{\"reason\": \"nothing\"}", { color: "reddish" }, { effects: ["explosion"] }, { enabled: false, core: { fonts: { google: true } }, fps: 60 }, "[]", { targets: 5, gradient: 7, effects: 3, animations: null, bubbles: "x", font: 5 }]) {
        assert.throws(() => parse(reply), UnusableReplyError, JSON.stringify(reply));
    }
});

test("random replies never break a style", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const junk = (depth = 0) => [null, true, -1, 1e9, "x", "", "#12", NaN, [], {}, "dialogue", ...(depth < 2 ? [[junk(depth + 1), junk(depth + 1)], { type: junk(depth + 1), stops: junk(depth + 1), color: junk(depth + 1), gradient: junk(depth + 1) }] : [])][Math.floor(random() * (depth < 2 ? 13 : 11))];
    for (let i = 0; i < 3000; i++) {
        const reply = Object.fromEntries(["color", "targets", "narrationStrength", "gradient", "animations", "effects", "bubbles", "font", "reason", "__proto__"].map(key => [key, junk()]));
        try {
            const { style } = parse(reply);
            assert.deepEqual(sanitizeStyle(style), style);
        }
        catch (error) {
            assert.ok(error instanceof UnusableReplyError, `${error.stack} ${JSON.stringify(reply)}`);
        }
    }
});

test("AI settings are repaired", () => {
    const defaults = createDefaultAi();
    for (const raw of [undefined, null, 5, {}, { models: 5, texts: "x", concerns: [], ownConcerns: {} }]) {
        assert.deepEqual(sanitizeAi(raw), defaults);
    }
    assert.deepEqual(sanitizeCore({}).ai, defaults);
    // Safe by default.
    assert.deepEqual([defaults.webSearch, defaults.structured, defaults.sendCard, defaults.previewFirst], [false, "auto", true, false]);

    const ai = sanitizeAi({
        parts: ["font", "x"], strength: "toString", maxTokens: 5, webSearch: "yes", structured: true,
        models: { a: { level: "frontier", readable: "x" }, b: { level: "genius" }, c: 5 },
        ownConcerns: [{ id: "own-1", label: " ", text: 5 }, { id: "flashing", label: "x", text: "y" }, { id: "own-1" }, null], concerns: { flashing: false, "own-1": true, junk: true },
        texts: { small: { main: "x", junk: "y", system: 5, request: TEXTS.request.defaults.small }, other: { main: "x" } },
    });
    assert.deepEqual([ai.parts, ai.strength, ai.maxTokens, ai.webSearch], [["font"], "auto", 200, false]);
    assert.deepEqual(ai.models, { a: { level: "frontier", readable: "auto" }, b: { level: "capable", readable: "auto" } });
    assert.deepEqual(ai.ownConcerns, [{ id: "own-1", label: "Unnamed", text: "" }]);
    assert.deepEqual(ai.concerns, { ...defaults.concerns, flashing: false, "own-1": true });
    assert.deepEqual(ai.texts, { small: { main: "x" }, capable: {}, frontier: {} });
    assert.deepEqual(sanitizeAi(ai), ai);

    // The prompt of alpha.6 is taken over, older ones asked for another format.
    assert.equal(sanitizeAi({ prompt: "a {{format}}" }).texts.capable.main, "a {{format}}");
    assert.deepEqual(sanitizeAi({ prompt: "old" }).texts, defaults.texts);
    assert.deepEqual(getModelSettings(defaults, "toString"), { level: "capable", readable: "auto" });
});

test("images are described in the prompt, and never required", () => {
    const prompt = (changes) => buildPrompt(promptOptions(changes)).prompt;
    const { preview, own } = { preview: TEXTS["image.preview"].defaults.capable, own: TEXTS["image.own"].defaults.capable };
    assert.ok(!prompt({}).includes(preview) && !prompt({}).includes(own));
    assert.ok(prompt({ image: "preview" }).includes(`${TEXTS.request.defaults.capable} ${preview}`));
    assert.ok(prompt({ image: "own" }).includes(`Request: ${own}`));
    assert.ok(prompt({ image: "own", request: "Only its colors." }).includes(`Request: Only its colors. ${own}`));
    // Edited prompts get it too, as it's part of the request.
    assert.ok(prompt({ image: "own", edited: { capable: { main: "{{request}}" } } }).includes(own));
    assert.equal(sanitizeAi({}).sendImage, false);
    assert.equal(sanitizeAi({ sendImage: "yes" }).sendImage, false);
});

test("images in requests", () => {
    const image = { url: "data:image/png;base64,AAAA", detail: "high" };
    assert.equal(createContent("hi", null), "hi");
    const messages = [{ role: "system", content: "s" }, { role: "user", content: "a" }, { role: "user", content: "b" }, { role: "assistant", content: "c" }];
    assert.equal(addImage(messages, image), true);
    assert.deepEqual(messages[2].content, [{ type: "text", text: "b" }, { type: "image_url", image_url: image }]);
    assert.equal(messages[1].content, "a");
    assert.equal(addImage("text", image), false);
    assert.equal(addImage([{ role: "system", content: "s" }], image), false);
    const { text, images } = describeRequest({ messages });
    assert.ok(!text.includes("AAAA") && text.includes("image below"));
    assert.deepEqual(images, [image.url]);
});

test("images are only changed where it's necessary", () => {
    const large = `data:image/png;base64,${"A".repeat(3 * 1024 * 1024)}`;
    assert.deepEqual(checkImage("data:image/png;base64,AA", "openrouter"), { scale: false, convert: false });
    assert.deepEqual(checkImage("data:image/gif;base64,AA", "openai"), { scale: false, convert: true });
    assert.deepEqual(checkImage("data:image/svg+xml;utf8,AA", "openai"), { scale: false, convert: true });
    assert.deepEqual(checkImage(large, "openai"), { scale: false, convert: false });
    assert.deepEqual(checkImage(large, "openrouter"), { scale: true, convert: false });
});

test("the AI names its styles", () => {
    const name = (value) => parse({ color: "#ff0000", name: value }).name;
    assert.equal(name("Frozen Ink"), "Frozen Ink");
    assert.equal(name("  \"Frozen\n Ink.\" "), "Frozen Ink");
    assert.equal(name("x".repeat(100)).length, 60);
    assert.deepEqual([name(undefined), name(5), name({ a: 1 }), name("Morning Light")], ["", "", "", ""]);
    // A name alone isn't a style.
    assert.throws(() => parse({ name: "Nothing" }));
    assert.ok(buildPrompt(promptOptions({ level: "frontier" })).prompt.includes("\"name\""));
    assert.ok(buildJsonSchema(ALL, fonts).required.includes("name"));
});

test("other text from the AI", () => {
    const { style } = parse({ otherText: { color: "#112233", readable: true } });
    assert.deepEqual(style.otherText, { source: "custom", custom: "#112233", readable: true });
    const base = style;
    assert.deepEqual(parse({ otherText: { color: "theme" } }, ALL, base).style.otherText, { source: "theme", custom: "#112233", readable: true });
    assert.deepEqual(parse({ otherText: { readable: "false" } }, ALL, base).style.otherText, { ...base.otherText, readable: false });
    const invalid = parse({ otherText: { color: "dark-ish" }, color: { source: "custom", custom: "#445566" } }, ALL, base);
    assert.deepEqual(invalid.style.otherText, base.otherText);
    assert.ok(invalid.ignored.some(text => text.includes("other text")));
    // Only with the colors.
    assert.throws(() => parse({ otherText: { color: "#000000" } }, ["font"]), UnusableReplyError);
});
