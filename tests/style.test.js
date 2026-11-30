import test from "node:test";
import assert from "node:assert/strict";
import { ExColor } from "../src/lib/ExColor.js";
import { createDefaultStyle, isDefaultStyle, sanitizeStyle } from "../src/style/schema.js";
import { evenlySpacedStops, sanitizeStops, toCssGradient } from "../src/style/stops.js";
import { resolveColors, resolveGradientStops } from "../src/style/resolve.js";
import { ensureContrast } from "../src/style/colors.js";
import { buildCharacterCss, buildSharedCss, easedSteps, getCycle } from "../src/style/css.js";

const palette = { primary: ExColor.fromHex("#88ccff"), secondaries: [ExColor.fromHex("#ff8888"), ExColor.fromHex("#88ff88")] };
const getPalette = async () => palette;
const noPalette = async () => { throw new Error("The avatar shouldn't be needed."); };
const build = async (change = () => {}, fps = 15) => {
    const style = createDefaultStyle();
    change(style);
    const colors = await resolveColors(style, { getPalette });
    return buildCharacterCss({ escapedUid: "character|a.png", style, colors, fps });
};

test("the default style survives sanitizing", () => {
    assert.ok(isDefaultStyle(sanitizeStyle(createDefaultStyle())));
    for (const junk of [undefined, null, 5, "x", [], { color: 3, gradient: [], targets: "x", effects: null }]) {
        assert.ok(isDefaultStyle(sanitizeStyle(junk)), JSON.stringify(junk));
    }
});

test("sanitizing repairs values and drops unknown keys", () => {
    const style = sanitizeStyle({
        color: { source: "custom", custom: "ABC" }, extra: 1,
        gradient: { angle: 9999, count: "4", stops: [{ color: "#f00" }], type: "spiral" },
        animation: { style: "flow", speed: "" }, effects: { glow: -5, bold: "yes" },
    });
    assert.equal(style.color.custom, "#aabbcc");
    assert.equal(style.gradient.angle, 360);
    assert.equal(style.gradient.count, 4);
    assert.equal(style.gradient.stops.length, 2);
    assert.equal(style.gradient.type, "linear");
    assert.equal(style.animation.style, "flow");
    assert.equal(style.animation.speed, 4);
    assert.deepEqual(style.effects, { glow: 0, bold: false });
    assert.ok(!("extra" in style));
});

test("stops are sorted, clamped and evenly spaced", () => {
    assert.deepEqual(sanitizeStops([{ color: "#fff", position: 120 }, { color: "dialogue", position: -5, opacity: 40.4 }, { color: "nope" }]),
        [{ color: "dialogue", position: 0, opacity: 40 }, { color: "#ffffff", position: 100, opacity: 100 }]);
    assert.deepEqual(evenlySpacedStops(["a", "b", "c"]).map(stop => stop.position), [0, 50, 100]);
});

test("gradients", () => {
    const stops = [{ color: ExColor.fromHex("#ff0000"), position: 0, opacity: 100 }, { color: ExColor.fromHex("#0000ff"), position: 100, opacity: 50 }];
    assert.equal(toCssGradient(stops, { type: "linear", angle: 90 }), "linear-gradient(90deg, #ff0000 0%, rgba(0, 0, 255, 0.5) 100%)");
    assert.equal(toCssGradient(stops, { type: "linear", angle: 0, mirror: true }),
        "linear-gradient(0deg, #ff0000 0%, rgba(0, 0, 255, 0.5) 50%, rgba(0, 0, 255, 0.5) 50%, #ff0000 100%)");
    assert.match(toCssGradient(stops, { type: "conic", angle: 5 }), /^conic-gradient\(from 5deg/);
});

test("gradient colors follow their source", async () => {
    const style = createDefaultStyle();
    const colorsOf = async () => (await resolveGradientStops(style, palette.primary, getPalette)).map(stop => stop.color);
    style.gradient.count = 3;
    assert.equal((await colorsOf()).length, 3);
    style.gradient.source = "avatar";
    assert.deepEqual(await colorsOf(), ["dialogue", "#ff8888", "#88ff88"]);
    style.gradient.source = "custom";
    assert.deepEqual(await colorsOf(), style.gradient.stops.map(stop => stop.color));
});

test("color sources", async () => {
    const style = createDefaultStyle();
    assert.equal((await resolveColors(style, { getPalette })).dialogue.toHex(), "88ccff");
    style.color = { source: "custom", custom: "#123456" };
    assert.equal((await resolveColors(style, { getPalette: noPalette })).dialogue.toHex(), "123456");
    style.color.source = "none";
    assert.equal(await resolveColors(style, { getPalette: noPalette }), null);
});

test("readability adjusts text but not bubbles", async () => {
    const style = createDefaultStyle();
    style.color = { source: "custom", custom: "#101030" };
    const background = /** @type {[number, number, number]} */ ([20, 20, 20]);
    const colors = await resolveColors(style, { getPalette, readability: { background, minContrast: 4.5 } });
    const { r, g, b } = colors.dialogue.toRgb();
    assert.ok(ExColor.contrastRatio([r, g, b], background) >= 4.5);
    assert.equal(ensureContrast(ExColor.fromHex("#ffffff"), background, 4.5).toHex(), "ffffff");
    // Impossible ratios end at white instead of looping.
    assert.equal(ensureContrast(ExColor.fromHex("#777777"), [120, 120, 120], 21).toHex().length, 6);
});

test("the default style only colors dialogue", async () => {
    const { css } = await build();
    assert.match(css, /--character-color: #88ccff/);
    assert.match(css, / q \{/);
    for (const unwanted of ["animation:", "background-clip", "font-weight", "color-mix", ".name_text", "filter:", "background-color"]) {
        assert.ok(!css.includes(unwanted), unwanted);
    }
});

test("gradient animations need a gradient", async () => {
    assert.ok(!(await build(style => style.animation.style = "flow")).css.includes("animation:"));
    const { css } = await build(style => { style.animation.style = "flow"; style.gradient.text = true; });
    assert.match(css, /animation: xdc-gradient-flow 4s steps\(60\) infinite/);
    assert.match(css, /prefers-reduced-motion/);
});

test("cycles are whole frames for every speed, so characters stay in sync", () => {
    for (const fps of [10, 15, 20, 30, 60, 37]) {
        for (let speed = 1; speed <= 20; speed += 0.5) {
            const { steps, seconds } = getCycle(speed, fps);
            assert.equal(steps % 5, 0);
            assert.ok(Math.abs(seconds / steps - 1 / fps) < 1e-9);
            assert.ok(Math.abs(seconds - speed) <= 2.5 / fps + 1e-9 || steps === 5);
        }
    }
    assert.deepEqual(getCycle(4, 0), { steps: 0, seconds: 4 });
});

test("eased steps are shared per step count", async () => {
    const pulse = style => { style.animation.style = "pulse"; style.animation.speed = 2; };
    const { css, easedStepCounts } = await build(pulse);
    assert.deepEqual([...easedStepCounts], [30]);
    assert.ok(css.includes("var(--xdc-eased-30, ease-in-out)"));
    assert.match(buildSharedCss([30, 30, 60]), /--xdc-eased-30: linear\([\s\S]*--xdc-eased-60: linear\(/);
    assert.equal(buildSharedCss([]), "");
    assert.ok(easedSteps(20000).split(",").length <= 1200);
    assert.equal((await build(pulse, 0)).easedStepCounts.size, 0);
});

test("bubbles", async () => {
    const { css } = await build(style => {
        style.targets.bubbles = true;
        Object.assign(style.gradient, { bubbles: true });
        Object.assign(style.animation, { style: "pan", bubbles: true });
    });
    assert.match(css, /\.bubblechat \.mes/);
    assert.match(css, /xdc-gradient-pan 8s var\(--xdc-eased-120/);
});
