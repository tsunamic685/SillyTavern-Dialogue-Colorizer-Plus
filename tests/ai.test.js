import test from "node:test";
import assert from "node:assert/strict";
import { ExColor } from "../src/lib/ExColor.js";
import { describeFormat, toAiFormat } from "../src/ai/format.js";
import { extractJson } from "../src/ai/json.js";
import { parseStyleReply, toHex, UnusableReplyError } from "../src/ai/parse.js";
import { AI_PARTS, AI_STRENGTHS, takeParts } from "../src/ai/parts.js";
import { buildStylePrompt, DEFAULT_REQUEST, DEFAULT_STYLE_PROMPT } from "../src/ai/prompt.js";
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
    assert.deepEqual(style, expected);
});

test("the format describes every option of the editor", () => {
    const text = describeFormat(ALL, fonts);
    for (const definitions of [EFFECTS, ANIMATIONS, BUBBLE_EFFECTS, BUBBLE_ANIMATIONS]) {
        for (const [type, { params }] of Object.entries(definitions)) {
            const line = text.split("\n").find(line => line.includes(`{"type": "${type}"`));
            assert.ok(line, type);
        }
    }
    for (const line of Object.entries({ ...EFFECTS, ...ANIMATIONS })) {
        for (const key of Object.keys(line[1].params).filter(key => key !== "bubbles")) {
            assert.ok(text.includes(`"${key}":`), key);
        }
    }
    const some = describeFormat(["font"], { local: [], google: [] });
    assert.ok(!some.includes("\"color\"") && !some.includes("shimmer") && !some.includes("\"google\""));
});

test("prompts", () => {
    const options = { info: { name: "A", description: "d".repeat(5000), personality: "", scenario: "{{name}}" }, style: createDefaultStyle(), parts: ["colors"], strength: "auto", request: "", theme: "THEME-TEXT", fonts };
    const prompt = buildStylePrompt(DEFAULT_STYLE_PROMPT, options);
    assert.ok(!/\{\{(?!name)/.test(prompt) && prompt.length < 6000);
    assert.ok(prompt.includes(`Request: ${DEFAULT_REQUEST}\n`) && prompt.includes("THEME-TEXT"));
    assert.ok(!Object.values(AI_STRENGTHS).some(({ instruction }) => instruction && prompt.includes(instruction)));
    assert.ok(buildStylePrompt("{{request}}", { ...options, request: "Colder", strength: "subtle" }).startsWith("Colder Make only subtle"));
    assert.equal(buildStylePrompt("{{unknown}} {{toString}}", options), "{{unknown}} {{toString}}");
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
    assert.deepEqual(sanitizeCore({}).ai, { prompt: "", maxTokens: 2000, model: "", parts: ALL, strength: "auto" });
    assert.deepEqual(sanitizeCore({ ai: { parts: ["font", "x"], strength: "toString", maxTokens: 5, prompt: "old" } }).ai, { prompt: "", maxTokens: 200, model: "", parts: ["font"], strength: "auto" });
    assert.equal(sanitizeCore({ ai: { prompt: "a {{format}}", strength: "bold" } }).ai.prompt, "a {{format}}");
});
