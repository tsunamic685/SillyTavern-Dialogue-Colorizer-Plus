import test from "node:test";
import assert from "node:assert/strict";
import { migrateV1, V1_SETTINGS_KEY } from "../src/settings/migrate-v1.js";
import { SETTINGS_KEY, SettingsStore } from "../src/settings/store.js";
import { sanitizeCore } from "../src/settings/core.js";
import { createDefaultStyle, isDefaultStyle } from "../src/style/schema.js";

const charSettings = (extra = {}) => ({
    colorizeSource: "avatar_vibrant", staticColor: "#e18a24",
    colorOverrides: {}, gradientStopOverrides: {}, gradientModeOverrides: {}, animationOverrides: {}, ...extra,
});
const v1 = (extra = {}) => ({
    charColorSettings: charSettings(), personaColorSettings: charSettings(), colorizeTargets: 1,
    chatBubbleLightness: 0.15, narrationStrength: 50, effects: { glow: 0, bold: false },
    readability: { enabled: true, minContrast: 3 },
    gradient: { textEnabled: false, bubblesEnabled: false, type: "linear", angle: 90, endColorSource: "hue_shift", hueShift: 40, stopCount: 2 },
    animation: { style: "none", speed: 4, fps: 30, customFps: false, bubbles: false },
    ai: { prompt: "p", responseLength: 200 }, ...extra,
});
const ref = (avatarName, type = "character") => ({ type, avatarName, uid: `${type}|${avatarName}` });

test("only characters with overrides get a style", () => {
    const { styles, core } = migrateV1(v1({ charColorSettings: charSettings({ colorOverrides: { "a.png": "#F00" } }) }));
    assert.deepEqual(Object.keys(styles.character), ["a.png"]);
    assert.deepEqual(styles.character["a.png"].color, { source: "custom", custom: "#ff0000" });
    assert.deepEqual(styles.persona, {});
    assert.equal(core.animation.fps, 30);
    assert.deepEqual(core.readability, { enabled: true, minContrast: 3 });
    // Version 1 only asked for colors, so its prompt doesn't fit anymore.
    assert.deepEqual(Object.values(sanitizeCore(core).ai.texts).map(texts => Object.keys(texts).length), [0, 0, 0]);
});

test("the global look is copied, except the animation, and overrides win", () => {
    const { styles } = migrateV1(v1({
        colorizeTargets: 1 | 4 | 8, narrationStrength: 70, effects: { glow: 3, bold: true },
        gradient: { textEnabled: true, bubblesEnabled: true, type: "radial", angle: 45, endColorSource: "avatar_secondary", hueShift: 10, stopCount: 4 },
        animation: { style: "pulse", speed: 7, fps: 15, bubbles: true },
        charColorSettings: charSettings({
            colorizeSource: "static_color", staticColor: "#00ff00",
            gradientModeOverrides: { "a.png": "text", "b.png": "off" },
            animationOverrides: { "a.png": "flow", "c.png": "none" },
            gradientStopOverrides: { "a.png": [{ color: "#f00", position: 0 }, { color: "dialogue", position: 100 }] },
        }),
    }));
    const { "a.png": a, "b.png": b, "c.png": c } = styles.character;
    assert.deepEqual(a.targets, { dialogue: true, names: true, narration: true, bubbles: false });
    assert.equal(a.narrationStrength, 70);
    assert.deepEqual(a.effects.map(layer => [layer.type, layer.size]), [["glow", 3], ["bold", undefined]]);
    assert.deepEqual(a.color, { source: "custom", custom: "#00ff00" });
    assert.deepEqual([a.gradient.text, a.gradient.bubbles, a.gradient.source, a.gradient.type], [true, false, "custom", "radial"]);
    assert.equal(a.gradient.stops[0].color, "#ff0000");
    assert.deepEqual(a.animations.map(({ type, speed, bubbles }) => [type, speed, bubbles]), [["flow", 7, true]]);
    assert.deepEqual([b.gradient.text, b.gradient.bubbles, b.gradient.source, b.gradient.count], [false, false, "avatar", 4]);
    assert.deepEqual(b.animations, []);
    assert.deepEqual([c.gradient.text, c.gradient.bubbles, c.animations.length], [true, true, 0]);
});

test("older formats", () => {
    const { styles } = migrateV1(v1({
        colorizeTargets: "3",
        gradient: { textEnabled: true, animate: true, endColorSource: "static_color", staticEndColors: ["#010203"] },
        animation: {},
        charColorSettings: charSettings({ colorizeSource: "char_color_override", secondaryColorOverrides: { "a.png": "#0f0" } }),
        personaColorSettings: charSettings({ colorizeSource: "disabled", gradientColorOverrides: { "p.png": ["#111", "#222"] } }),
    }));
    const a = styles.character["a.png"];
    assert.deepEqual([a.targets.dialogue, a.targets.bubbles], [true, true]);
    assert.deepEqual(a.animations, []);
    assert.equal(a.color.source, "none");
    assert.deepEqual(a.gradient.stops.map(stop => stop.color), ["dialogue", "#00ff00"]);
    assert.deepEqual(styles.persona["p.png"].gradient.stops.map(stop => stop.color), ["dialogue", "#111111", "#222222"]);
    assert.doesNotThrow(() => migrateV1(null));
    assert.doesNotThrow(() => migrateV1({ charColorSettings: 5, gradient: "x" }));
});

test("the store migrates once and leaves version 1 settings alone", () => {
    const all = { [V1_SETTINGS_KEY]: v1({ charColorSettings: charSettings({ colorOverrides: { "a.png": "#f00" } }) }) };
    const before = JSON.stringify(all[V1_SETTINGS_KEY]);
    let saves = 0;
    const store = new SettingsStore(all, () => saves++);
    assert.equal(store.migratedCount, 1);
    assert.equal(saves, 1);
    assert.equal(JSON.stringify(all[V1_SETTINGS_KEY]), before);
    store.setStyle(ref("a.png"), createDefaultStyle());

    const again = new SettingsStore(JSON.parse(JSON.stringify(all)), () => saves++);
    assert.equal(again.migratedCount, 0);
    assert.ok(!again.hasStyle(ref("a.png")));
});

test("styles are separate, and the default style isn't stored", () => {
    const all = {};
    const store = new SettingsStore(all, () => {});
    const changes = [];
    const stop = store.onStyleChanged(change => changes.push(change.character.uid));
    store.updateStyle(ref("a.png"), style => style.narrationStrength = 10);
    assert.ok(!store.hasStyle(ref("a.png", "persona")));
    assert.ok(isDefaultStyle(store.getStyle(ref("b.png"))));
    store.getStyle(ref("a.png")).narrationStrength = 20;
    assert.equal(store.getStyle(ref("a.png")).narrationStrength, 10);
    store.updateStyle(ref("a.png"), style => style.narrationStrength = 50);
    assert.ok(!store.hasStyle(ref("a.png")));
    stop();
    store.updateStyle(ref("a.png"), style => style.narrationStrength = 10);
    assert.deepEqual(changes, ["character|a.png", "character|a.png"]);
    assert.ok(!store.hasStyle(ref("toString")));
});

test("styles follow renamed, duplicated and deleted characters", () => {
    const store = new SettingsStore({}, () => {});
    store.updateStyle(ref("a.png"), style => style.narrationStrength = 30);
    store.moveStyle("character", "a.png", "b.png");
    assert.ok(!store.hasStyle(ref("a.png")));
    store.moveStyle("character", "b.png", "c.png", true);
    assert.equal(store.getStyle(ref("c.png")).narrationStrength, 30);
    store.moveStyle("character", "b.png", null);
    assert.deepEqual(store.listStyled(), [{ type: "character", avatarName: "c.png" }]);
});

test("core settings are repaired", () => {
    assert.equal(sanitizeCore({}).animation.fps, 15);
    assert.equal(sanitizeCore({ animation: { fps: 0 } }).animation.fps, 0);
    assert.equal(sanitizeCore({ animation: { fps: 17 } }).animation.fps, 15);
    assert.equal(sanitizeCore({ animation: { fps: 1000, customFps: true } }).animation.fps, 240);
    assert.equal(sanitizeCore({ readability: { minContrast: "x" } }).readability.minContrast, 4.5);
    assert.equal(sanitizeCore(null).enabled, true);
    // Privacy: nothing is loaded from Google unless the user turned it on.
    assert.equal(sanitizeCore(null).fonts.google, false);
    assert.equal(sanitizeCore({ fonts: { google: "yes" } }).fonts.google, false);
    assert.equal(sanitizeCore({ fonts: { google: true } }).fonts.google, true);
});

test("saved settings load back", () => {
    const all = {};
    const store = new SettingsStore(all, () => {});
    store.core.enabled = false;
    store.updateStyle(ref("p.png", "persona"), style => style.color = { source: "custom", custom: "#abc" });
    const reloaded = new SettingsStore({ [SETTINGS_KEY]: JSON.parse(JSON.stringify(all[SETTINGS_KEY])) }, () => {});
    assert.equal(reloaded.core.enabled, false);
    assert.equal(reloaded.getStyle(ref("p.png", "persona")).color.custom, "#aabbcc");
});
