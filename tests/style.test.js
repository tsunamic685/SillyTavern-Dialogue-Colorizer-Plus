import test from "node:test";
import assert from "node:assert/strict";
import { ExColor } from "../src/lib/ExColor.js";
import { createDefaultStyle, isDefaultStyle, sanitizeStyle } from "../src/style/schema.js";
import { evenlyBandedStops, evenlySpacedStops, sanitizeStops, toBands, toCssGradient } from "../src/style/stops.js";
import { createSeparateBubble, getOtherTextContrast, resolveColors, resolveGradientStops, resolveOtherText } from "../src/style/resolve.js";
import { describeTheme, getMessageBackground, parseCssColor } from "../src/style/theme-colors.js";
import { ensureContrast } from "../src/style/colors.js";
import { buildCharacterCss, buildOtherTextCss, buildSharedCss, curveTiming, flickerCurve, getCycle } from "../src/style/css.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, createLayer, EFFECTS, MAX_LAYERS, sanitizeLayers } from "../src/style/layers.js";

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
        animations: [{ type: "flow", speed: "" }, { type: "flow" }, { type: "toString" }, null], effects: [{ type: "glow", size: -5, color: "dialogue" }],
    });
    assert.equal(style.color.custom, "#aabbcc");
    assert.equal(style.gradient.angle, 360);
    assert.equal(style.gradient.count, 4);
    assert.equal(style.gradient.stops.length, 2);
    assert.equal(style.gradient.type, "linear");
    assert.deepEqual(style.animations, [createLayer(ANIMATIONS, "flow")]);
    assert.deepEqual(style.effects, [createLayer(EFFECTS, "glow", { size: 1 })]);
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
    assert.equal(toCssGradient(stops, { type: "linear", angle: 0, tile: "mirror" }),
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
    const colors = await resolveColors(style, { getPalette, readability: { background, showsBubbles: false, minContrast: 4.5 } });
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
    const flow = createLayer(ANIMATIONS, "flow");
    assert.ok(!(await build(style => style.animations = [flow])).css.includes("animation:"));
    const { css } = await build(style => { style.animations = [flow]; style.gradient.text = true; });
    assert.match(css, /animation: xdc-flow 4s steps\(60\) infinite/);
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

test("timing functions are shared between characters", async () => {
    const pulse = style => style.animations = [createLayer(ANIMATIONS, "pulse", { speed: 2 })];
    const { css, variables } = await build(pulse);
    assert.deepEqual([...variables.keys()], ["--xdc-eased-30"]);
    assert.ok(css.includes("var(--xdc-eased-30, ease-in-out)"));
    assert.equal(buildSharedCss([["--a", "1"], ["--a", "1"], ["--b", "2"]]).match(/--/g).length, 2);
    assert.equal(buildSharedCss([]), "");
    assert.ok(curveTiming(20000, t => t).split(",").length <= 1200);
    assert.equal((await build(pulse, 0)).variables.size, 0);
});

test("flickering loops, stays in range and can't flash quickly", () => {
    const values = Array.from({ length: 1001 }, (_, i) => flickerCurve(i / 1000));
    assert.equal(values[0], 0);
    assert.equal(values.at(-1), 0);
    assert.ok(values.every(value => value >= 0 && value <= 1));
    const dips = values.filter((value, i) => i > 0 && i < 1000 && value > 0.01 && value >= values[i - 1] && value > values[i + 1]).length;
    // Rounding to whole frames can shorten a cycle.
    for (let fps = 5; fps <= 240; fps++) {
        assert.ok(dips / getCycle(ANIMATIONS.flicker.params.speed.min, fps).seconds < 3, `${fps} FPS`);
    }
});

test("bubbles", async () => {
    const { css } = await build(style => {
        style.targets.bubbles = true;
        style.gradient.bubbles = true;
        style.animations = [createLayer(ANIMATIONS, "pan", { bubbles: true }), createLayer(ANIMATIONS, "hue")];
    });
    const rules = css.slice(css.indexOf(".bubblechat"));
    assert.match(rules, /animation: xdc-pan 8s var\(--xdc-eased-120, ease-in-out\) infinite alternate; \}/);
});

test("bands", async () => {
    assert.deepEqual(evenlyBandedStops(["a", "b"]).map(stop => stop.position), [25, 75]);
    // Evenly banded stops make equally wide bands, and every stop is inside its own band.
    for (const count of [2, 3, 4, 5, 6]) {
        const bands = toBands(evenlyBandedStops(Array(count).fill("#fff")));
        for (let i = 0; i < count; i++) {
            assert.ok(Math.abs(bands[2 * i + 1].position - bands[2 * i].position - 100 / count) < 0.15);
        }
    }
    const stops = [{ color: ExColor.fromHex("#ff0000"), position: 0, opacity: 100 }, { color: ExColor.fromHex("#0000ff"), position: 100, opacity: 100 }];
    const options = { type: "linear", angle: 90, banded: true };
    assert.equal(toCssGradient(stops, options), "linear-gradient(90deg, #ff0000 0%, #ff0000 50%, #0000ff 50%, #0000ff 100%)");
    assert.equal(toCssGradient(stops, { ...options, tile: "repeat" }),
        "linear-gradient(90deg, #ff0000 0%, #ff0000 25%, #0000ff 25%, #0000ff 50%, #ff0000 50%, #ff0000 75%, #0000ff 75%, #0000ff 100%)");

    const { css } = await build(style => { style.gradient.text = true; style.gradient.banded = true; style.gradient.count = 4; });
    assert.equal(css.match(/--character-gradient: ([^;]+)/)[1].split("#").length - 1, 8);
    assert.match(css, /25%, #\w+ 25%/);
});

test("effects stack in order", async () => {
    const effects = [createLayer(EFFECTS, "outline"), createLayer(EFFECTS, "glow", { size: 5, color: "#ff0000" }), createLayer(EFFECTS, "shadow", { enabled: false })];
    const filter = css => css.match(/filter: ([^;]+);/)?.[1];
    const a = filter((await build(style => style.effects = effects)).css);
    assert.equal(a.match(/drop-shadow/g).length, 5);
    assert.ok(a.indexOf("#000000") < a.indexOf("0px 0px 5px #ff0000"));
    const b = filter((await build(style => style.effects = [...effects].reverse())).css);
    assert.ok(b.indexOf("#000000") > b.indexOf("0px 0px 5px #ff0000"));

    const { css } = await build(style => style.effects = ["bold", "spacing", "underline"].map(type => createLayer(EFFECTS, type)));
    assert.match(css, /font-weight: 700/);
    assert.match(css, /letter-spacing: 1px/);
    assert.match(css, /underline solid 1px var\(--character-color\)/);
    assert.ok(!css.includes("filter:"));
});

test("animations are combined instead of replacing each other", async () => {
    const { css } = await build(style => {
        style.gradient.text = true;
        style.effects = [createLayer(EFFECTS, "glow")];
        style.animations = Object.keys(ANIMATIONS).map(type => createLayer(ANIMATIONS, type));
    });
    const animation = css.match(/animation: (xdc-[^;]+);/)[1];
    for (const type of Object.keys(ANIMATIONS)) {
        assert.ok(animation.includes(`xdc-${type} `), type);
    }
    const filter = css.slice(css.indexOf("@media")).match(/filter: ([^;]+);/)[1];
    assert.match(filter, /drop-shadow\(0px 0px 3px[\s\S]*--xdc-pulse[\s\S]*hue-rotate\(var\(--xdc-hue\)\)/);
    assert.match(css, /background-position: var\(--xdc-shimmer\) 0, calc\(var\(--xdc-pan\) \+ var\(--xdc-flow\)\) 50%/);
    assert.match(css, /opacity: calc\(1 - var\(--xdc-flicker\) \* 0.5\)/);
    assert.equal(css.match(/background-image: ([\s\S]*?);/)[1].match(/linear-gradient/g).length, 2);
});

test("words fading in while streaming stay visible in clipped text", async () => {
    assert.match((await build(style => style.gradient.text = true)).css, /q \.text_segment \{ animation: none; \}/);
    assert.match((await build(style => style.animations = [createLayer(ANIMATIONS, "shimmer")])).css, /q \.text_segment \{ animation: none; \}/);
    assert.ok(!(await build()).css.includes("text_segment"));
});

test("layers: every type has valid defaults, and lists are limited", () => {
    for (const definitions of [EFFECTS, ANIMATIONS]) {
        for (const type of Object.keys(definitions)) {
            const layer = createLayer(definitions, type);
            assert.deepEqual(sanitizeLayers(definitions, [layer]), [layer]);
        }
    }
    assert.equal(sanitizeLayers(EFFECTS, Array(20).fill({ type: "shadow" })).length, MAX_LAYERS);
    assert.equal(sanitizeLayers(EFFECTS, Array(20).fill({ type: "bold" })).length, 1);
    assert.deepEqual(sanitizeLayers(EFFECTS, { type: "bold" }), []);
});

test("styles of the first alpha are converted", () => {
    const style = sanitizeStyle({ animation: { style: "pan", speed: 7, bubbles: true }, effects: { glow: 3, bold: true } });
    assert.deepEqual(style.animations, [createLayer(ANIMATIONS, "pan", { speed: 7, bubbles: true })]);
    assert.deepEqual(style.effects, [createLayer(EFFECTS, "glow", { size: 3 }), createLayer(EFFECTS, "bold")]);
    assert.deepEqual(sanitizeStyle(style), style);
    assert.deepEqual(sanitizeStyle({ animation: { style: "none" }, effects: { glow: 0, bold: false } }), createDefaultStyle());
});

test("separating bubbles doesn't change how they look", async () => {
    const colorsOf = async (style) => {
        const { bubble, bubbleStops } = await resolveColors(style, { getPalette });
        return [bubble, ...bubbleStops.map(stop => stop.color)].map(color => Object.values(color.toRgb()).slice(0, 3));
    };
    for (const color of [{ source: "avatar", custom: "#123456" }, { source: "custom", custom: "#55aaff" }]) {
        for (const source of ["hue", "avatar", "custom"]) {
            for (const banded of [false, true]) {
                const style = createDefaultStyle();
                style.color = color;
                style.targets.bubbles = true;
                Object.assign(style.gradient, { bubbles: true, source, banded, count: 3 });
                style.animations = [createLayer(ANIMATIONS, "pan", { bubbles: true, speed: 3 }), createLayer(ANIMATIONS, "flow"), createLayer(ANIMATIONS, "hue")];
                const separate = sanitizeStyle({ ...style, bubble: createSeparateBubble(style) });
                assert.ok(separate.bubble.separate && separate.bubble.gradient.enabled);
                assert.deepEqual(separate.bubble.animations, [{ type: "pan", enabled: true, speed: 6 }]);
                const [a, b] = [await colorsOf(style), await colorsOf(separate)];
                assert.equal(a.length, b.length);
                a.forEach((rgb, i) => rgb.forEach((channel, j) => assert.ok(Math.abs(channel - b[i][j]) <= 2, `${color.source} ${source}: ${a} / ${b}`)));
                const animation = css => css.slice(css.indexOf(".bubblechat")).match(/animation: (xdc-[^;]+);/)[1];
                const cssOf = async (style) => buildCharacterCss({ escapedUid: "a", style, colors: await resolveColors(style, { getPalette }), fps: 15 }).css;
                assert.equal(animation(await cssOf(style)), animation(await cssOf(separate)));
            }
        }
    }
});

test("separate bubbles are independent of the text", async () => {
    const separate = style => {
        style.targets.bubbles = true;
        Object.assign(style.bubble, {
            separate: true, color: { source: "custom", custom: "#203040" },
            animations: ["flow", "shimmer", "pulse"].map(type => createLayer(BUBBLE_ANIMATIONS, type)),
            effects: ["glow", "outline", "shadow"].map(type => createLayer(BUBBLE_EFFECTS, type)),
        });
        style.bubble.gradient.enabled = true;
    };
    const { css } = await build(separate);
    assert.match(css, /--character-color: #88ccff/);
    assert.match(css, /--character-bubble-color: #203040/);
    const bubble = css.slice(css.indexOf(".bubblechat"));
    assert.ok(!css.slice(0, css.indexOf(".bubblechat")).includes("animation:"));
    assert.match(bubble, /animation: xdc-flow [^,]+, xdc-shimmer [^,]+, xdc-pulse /);
    assert.equal(bubble.match(/box-shadow: ([^;]+) !important/)[1], "0 0 8px var(--character-bubble-color), inset 0 0 0 1px #ffffff, 2px 3px 6px #000000");
    assert.match(bubble, /background-position: var\(--xdc-shimmer\) 0, calc/);

    // Text that isn't colored doesn't turn off bubbles, and the other way around.
    const off = await build(style => { separate(style); style.color.source = "none"; });
    assert.ok(!off.css.includes("--character-color:") && !off.css.includes(" q {") && off.css.includes("#203040"));
    assert.ok(!(await build(style => { separate(style); style.targets.bubbles = false; })).css.includes(".bubblechat"));
    const none = createDefaultStyle();
    none.color.source = "none";
    none.targets.bubbles = true;
    assert.equal(await resolveColors(none, { getPalette }), null);
});

test("bubble layers have valid defaults", () => {
    for (const definitions of [BUBBLE_EFFECTS, BUBBLE_ANIMATIONS]) {
        for (const type of Object.keys(definitions)) {
            const layer = createLayer(definitions, type);
            assert.deepEqual(sanitizeLayers(definitions, [layer]), [layer]);
        }
    }
});

test("options of effects and animations", async () => {
    const cssOf = async (key, type, values, change = () => {}) =>
        (await build(style => { style.gradient.text = true; style[key] = [createLayer(key === "effects" ? EFFECTS : ANIMATIONS, type, values)]; change(style); })).css;
    assert.match(await cssOf("effects", "glow", { opacity: 40, color: "#ff0000" }), /drop-shadow\(0px 0px 3px color-mix\(in srgb, #ff0000 40%, transparent\)\)/);
    assert.match(await cssOf("effects", "glow", {}), /drop-shadow\(0px 0px 3px var\(--character-color\)\)/);
    assert.match(await cssOf("effects", "neon", { brightness: 50 }), /brightness\(1.5\)/);
    assert.match(await cssOf("effects", "underline", { distance: 0.5, opacity: 50 }), /color-mix\(in srgb, var\(--character-color\) 50%, transparent\); text-underline-offset: 0.5em/);
    assert.match(await cssOf("effects", "bold", { weight: 300 }), /font-weight: 300/);
    assert.match(await cssOf("effects", "spacing", { words: 4 }), /word-spacing: 4px/);
    assert.match(await cssOf("animations", "flow", { direction: "left" }), /xdc-flow 4s steps\(60\) infinite reverse/);
    assert.match(await cssOf("animations", "shimmer", { color: "#00ff00", strength: 100, width: 40, angle: 60 }), /linear-gradient\(60deg, transparent 30%, #00ff00 50%, transparent 70%\)/);
    assert.match(await cssOf("animations", "shimmer", { color: "dialogue" }), /color-mix\(in srgb, var\(--character-color\) 75%, transparent\) 50%/);
    assert.match(await cssOf("animations", "hue", { range: 90 }), /hue-rotate\(calc\(var\(--xdc-hue\) \* 0.25\)\)/);
    assert.match(await cssOf("animations", "hue", { range: 90 }), /xdc-hue 4s var\(--xdc-eased-60, ease-in-out\) infinite alternate/);
    assert.match(await cssOf("animations", "pulse", { color: "#ff0000", size: 1, brightness: 0 }), /--xdc-pulse\) \* 1em\) color-mix\(in srgb, #ff0000 calc/);
});

test("options stay within what's safe", () => {
    // Flickering can't be made faster by any option.
    assert.equal(createLayer(ANIMATIONS, "flicker", { speed: 0.1 }).speed, 2);
    for (const definitions of [EFFECTS, ANIMATIONS, BUBBLE_EFFECTS, BUBBLE_ANIMATIONS]) {
        for (const { params } of Object.values(definitions)) {
            for (const [key, param] of Object.entries(params)) {
                if (param.kind === "number") {
                    assert.ok(param.default >= param.min && param.default <= param.max, key);
                    const steps = (param.default - param.min) / param.step;
                    assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${key}: the default isn't reachable with the slider`);
                }
            }
        }
    }
});

test("the background of messages is what's really visible", () => {
    const color = (value) => parseCssColor(value);
    const theme = {
        chatStyle: "flat", text: color("#dddddd"), italics: color("rgba(255, 255, 255, 0.5)"), quotes: color("#e18a24"), underline: color("#bce7cf"), border: color("rgba(0,0,0,.5)"),
        panels: color("rgba(0, 0, 0, 0.8)"), chat: color("rgba(0, 0, 0, 0)"), userMessage: color("rgba(0, 0, 255, 0.5)"), characterMessage: color("rgba(255, 0, 0, 1)"), wallpaper: color("rgb(200, 200, 200)"),
    };
    // Without a tint it's the wallpaper.
    assert.deepEqual(getMessageBackground(theme, false), [200, 200, 200]);
    assert.deepEqual(getMessageBackground({ ...theme, chat: color("rgba(0, 0, 0, 0.5)") }, false), [100, 100, 100]);
    assert.deepEqual(getMessageBackground({ ...theme, chatStyle: "bubbles" }, true), [100, 100, 228]);
    assert.deepEqual(getMessageBackground({ ...theme, chatStyle: "bubbles" }, false), [255, 0, 0]);
    // Without one, it's the page: the color of panels, on white.
    assert.deepEqual(getMessageBackground({ ...theme, wallpaper: null }, false), [51, 51, 51]);
    assert.deepEqual(getMessageBackground({ ...theme, wallpaper: color("rgba(0, 0, 0, 0)") }, false), [51, 51, 51]);
    assert.ok(!describeTheme({ ...theme, wallpaper: color("rgba(0, 0, 0, 0)") }, false).includes("wallpaper"));

    assert.match(describeTheme(theme, false), /about #c8c8c8 \(light\), with 100% of a wallpaper/);
    assert.match(describeTheme({ ...theme, chat: color("#171717") }, false), /about #171717 \(dark\)\. They have no bubbles/);
    assert.match(describeTheme(theme, false), /spoken lines without a style #e18a24/);
    assert.deepEqual(parseCssColor("rgba(1, 2, 3, 50%)"), { rgb: [1, 2, 3], alpha: 0.5 });
    assert.equal(parseCssColor("red"), null);
});

test("readability considers the character's own bubbles", async () => {
    const style = createDefaultStyle();
    style.targets.bubbles = true;
    Object.assign(style.bubble, { separate: true, color: { source: "custom", custom: "#ffffff" } });
    const background = /** @type {[number, number, number]} */ ([20, 20, 20]);
    const contrastOnWhite = async (showsBubbles) => {
        const { r, g, b } = (await resolveColors(style, { getPalette, readability: { background, showsBubbles, minContrast: 4.5 } })).dialogue.toRgb();
        return ExColor.contrastRatio([r, g, b], [255, 255, 255]);
    };
    assert.ok(await contrastOnWhite(true) >= 4.5);
    assert.ok(await contrastOnWhite(false) < 4.5);
});

test("only clipped text is kept from jumping while scrolling", async () => {
    const css = async (change) => (await build(change)).css;
    const shimmer = (style) => style.animations = [createLayer(ANIMATIONS, "shimmer")];
    assert.ok(!(await css()).includes("translate(0)"));
    assert.ok(!(await css(style => style.animations = [createLayer(ANIMATIONS, "pulse")])).includes("translate(0)"));
    const rule = async (change) => (await css(change)).match(/([^{}]*)\{ transform: translate\(0\); \}/)?.[1] ?? "";
    assert.ok((await rule(shimmer)).includes("mes_text") && !(await rule(shimmer)).includes("name_text"));
    assert.ok((await rule(style => { shimmer(style); style.targets.names = true; })).includes("name_text"));
    assert.ok(!(await rule(style => { shimmer(style); style.targets = { ...style.targets, names: true, dialogue: false }; })).includes("mes_text"));
});

test("other text keeps the theme's colors unless it's changed", () => {
    const theme = {
        text: { rgb: [220, 220, 210], alpha: 1 }, italics: { rgb: [145, 145, 145], alpha: 1 },
        quotes: { rgb: [225, 138, 36], alpha: 1 }, underline: { rgb: [188, 231, 207], alpha: 0.5 }, shadow: { rgb: [0, 0, 0], alpha: 0.5 },
    };
    const contrast = (color, background) => {
        const { r, g, b } = color.toRgb();
        return ExColor.contrastRatio([r, g, b], background);
    };
    const light = [235, 225, 200];
    const dark = [20, 20, 30];
    const style = (otherText) => sanitizeStyle({ otherText });
    const options = (background) => ({ theme, background, minContrast: 4.5 });

    assert.equal(resolveOtherText(style({}), options(light)), null);
    assert.equal(buildOtherTextCss("character|a.png", null), "");
    // The theme's light text is hard to read on light bubbles, and fine on dark ones.
    assert.ok(getOtherTextContrast(style({}), theme, light) < 3);
    assert.ok(getOtherTextContrast(style({}), theme, dark) > 4.5);
    assert.ok(getOtherTextContrast(style({ source: "custom", custom: "#202020" }), theme, light) < 3, "italics count too");

    const readable = resolveOtherText(style({ readable: true }), options(light));
    for (const key of ["text", "italics", "quotes", "underline"]) {
        assert.ok(contrast(readable[key], light) >= 4.5, key);
    }
    // Dark text on light bubbles loses the dark shadow, light text on dark ones keeps it.
    assert.equal(readable.shadow.toHex(), "ebe1c8");
    assert.match(buildOtherTextCss("character|a.png", readable), /--SmartThemeShadowColor: #ebe1c8;/);
    // Only as much as needed: already readable colors stay.
    const onDark = resolveOtherText(style({ readable: true }), options(dark));
    assert.deepEqual([onDark.text.toHex(), onDark.shadow], ["dcdcd2", null]);
    assert.doesNotMatch(buildOtherTextCss("character|a.png", onDark), /Shadow/);
    const custom = resolveOtherText(style({ source: "custom", custom: "#303030" }), options(light));
    // The rest keeps the theme's colors, as they're shown: transparent ones on the background.
    assert.deepEqual([custom.text.toHex(), custom.italics.toHex(), custom.underline.toHex()], ["303030", "919191", "d4e4cc"]);
    const css = buildOtherTextCss("character|a.png", custom);
    assert.ok(css.includes('[xdc-author_uid="character|a.png"]'));
    assert.match(css, /--SmartThemeBodyColor: #303030;/);
    assert.match(css, /--SmartThemeEmColor: #919191;/);

    assert.deepEqual(style({ source: "x", custom: "red", readable: "yes" }).otherText, createDefaultStyle().otherText);
});
