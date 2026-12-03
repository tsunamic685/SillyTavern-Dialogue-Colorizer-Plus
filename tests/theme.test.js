import test from "node:test";
import assert from "node:assert/strict";
import { buildThemeCss, fromStTheme, sanitizeTheme, THEME_COLORS, themesEqual, toStTheme, toThemeColor } from "../src/theme/schema.js";
import { MAX_SAVED_THEMES, SettingsStore } from "../src/settings/store.js";
import { RevisionStore, sanitizeRevision } from "../src/settings/revisions.js";
import { createDefaultStyle, sanitizeStyle } from "../src/style/schema.js";

const ref = (avatarName, type = "character") => ({ type, avatarName, uid: `${type}|${avatarName}` });

/** SillyTavern's settings, as `power_user` has them. */
const settings = {
    main_text_color: "rgba(171, 198, 223, 1)", italics_text_color: "rgba(255, 255, 255, 1)", underline_text_color: "rgba(188, 231, 207, 1)",
    quote_text_color: "rgba(225, 138, 36, 1)", blur_tint_color: "rgba(23, 23, 23, 0.85)", chat_tint_color: "rgba(23, 23, 23, 0.6)",
    user_mes_blur_tint_color: "rgba(0, 0, 0, 0.3)", bot_mes_blur_tint_color: "rgba(60, 60, 60, 0.3)", shadow_color: "rgba(0, 0, 0, 1)",
    border_color: "rgba(0, 0, 0, 0.5)", blur_strength: 12, shadow_width: 3, chat_display: 1, font_scale: 1.1, chat_width: 60,
    avatar_style: 2, noShadows: true, hideChatAvatars_enabled: false,
    custom_css: ".mes { border-radius: 0; }",
};

test("themes go to and from SillyTavern's format unchanged", () => {
    const theme = fromStTheme(settings);
    assert.equal(theme.colors.text, "rgba(171, 198, 223, 1)");
    assert.equal(theme.colors.panels, "rgba(23, 23, 23, 0.85)");
    assert.deepEqual([theme.blur, theme.shadowWidth, theme.chatStyle], [12, 3, "bubbles"]);
    assert.deepEqual([theme.fontScale, theme.chatWidth, theme.avatarStyle, theme.shadows, theme.chatAvatars], [1.1, 60, "square", false, true]);
    const back = toStTheme(theme);
    for (const [key, value] of Object.entries(back)) {
        assert.equal(value, settings[key], key);
    }
    // Only what a theme sets: nothing else of SillyTavern's settings.
    assert.equal(Object.keys(back).length, THEME_COLORS.length + 9);
    assert.equal(theme.css, ".mes { border-radius: 0; }");
    assert.ok(themesEqual(fromStTheme(back), theme));
});

test("themes are repaired", () => {
    assert.equal(toThemeColor("#ff0000", "x"), "rgba(255, 0, 0, 1)");
    assert.equal(toThemeColor("rgba(300, 0, 10.4, 2)", "x"), "rgba(255, 0, 10, 1)");
    assert.equal(toThemeColor("red; }", "fallback"), "fallback");
    const theme = sanitizeTheme({ colors: { text: "nope", border: "rgb(1, 2, 3)" }, blur: 99, shadowWidth: "2", chatStyle: "huge", fontScale: 9, chatWidth: 1.4, avatarStyle: "star", shadows: "no" });
    assert.equal(theme.colors.text, "rgba(220, 220, 210, 1)");
    assert.equal(theme.colors.border, "rgba(1, 2, 3, 1)");
    assert.deepEqual([theme.blur, theme.shadowWidth, theme.chatStyle], [30, 2, "flat"]);
    assert.deepEqual([theme.fontScale, theme.chatWidth, theme.avatarStyle, theme.shadows, theme.chatAvatars], [1.5, 25, "round", true, true]);
    // Old SillyTavern themes without these settings get its defaults.
    assert.deepEqual([fromStTheme({}).fontScale, fromStTheme({}).chatWidth, fromStTheme({ noShadows: "x" }).shadows], [1, 50, true]);
    // What's missing comes from a base.
    const base = fromStTheme(settings);
    assert.deepEqual(sanitizeTheme({ blur: 5 }, base), { ...base, blur: 5 });
    for (const junk of [null, 5, "x", []]) {
        assert.equal(Object.keys(sanitizeTheme(junk).colors).length, THEME_COLORS.length);
    }
});

test("the layer sets SillyTavern's variables, and nothing can break out of it", () => {
    const css = buildThemeCss(fromStTheme(settings));
    assert.match(css, /--SmartThemeBodyColor: rgba\(171, 198, 223, 1\) !important;/);
    assert.match(css, /--SmartThemeBotMesBlurTintColor: rgba\(60, 60, 60, 0\.3\) !important;/);
    assert.match(css, /--SmartThemeCheckboxBgColorR: 171 !important;/);
    assert.match(css, /--blurStrength: 12 !important;/);
    assert.match(css, /--shadowWidth: 3 !important;/);
    assert.match(css, /--fontScale: 1\.1 !important;/);
    assert.match(css, /--sheldWidth: 60vw !important;/);
    const hostile = buildThemeCss(sanitizeTheme({ colors: { text: "red } body { display: none" } }));
    assert.doesNotMatch(hostile, /display|red/);
    assert.equal(css.split("{").length, 2);
});

test("character themes are stored with the character, and follow it", () => {
    const all = {};
    const store = new SettingsStore(all, () => {});
    const theme = fromStTheme(settings);
    let changes = 0;
    store.onThemeChanged(() => changes++);
    assert.equal(store.getTheme(ref("a.png")), null);
    store.setTheme(ref("a.png"), theme);
    assert.deepEqual(store.getTheme(ref("a.png")), theme);
    // Personas have none.
    store.setTheme(ref("p.png", "persona"), theme);
    assert.equal(store.getTheme(ref("p.png", "persona")), null);
    assert.equal(changes, 1);

    // A character without a style still keeps its theme when renamed.
    store.moveStyle("character", "a.png", "b.png");
    assert.equal(store.getTheme(ref("a.png")), null);
    assert.deepEqual(store.getTheme(ref("b.png")), theme);
    store.moveStyle("character", "b.png", "c.png", true);
    assert.deepEqual(store.getTheme(ref("b.png")), theme);
    store.moveStyle("character", "c.png", null);
    assert.equal(store.getTheme(ref("c.png")), null);

    const reloaded = new SettingsStore(JSON.parse(JSON.stringify(all)), () => {});
    assert.deepEqual(reloaded.getTheme(ref("b.png")), theme);
    store.setTheme(ref("b.png"), null);
    assert.equal(store.getTheme(ref("b.png")), null);
    // Defaults: themes are shown.
    assert.equal(store.core.themes.enabled, true);
});

test("revisions keep the theme, and old ones say nothing about it", async () => {
    const files = new Map();
    const revisions = new RevisionStore({
        async read(name) { return files.get(name) ?? null; },
        async write(name, text) { files.set(name, text); },
        async remove(name) { files.delete(name); },
        async findExisting(names) { return new Set(names.filter(name => files.has(name))); },
    }, () => 20);
    const theme = fromStTheme(settings);
    // A default style with a theme is still worth keeping.
    await revisions.addAutomatic(ref("a"), createDefaultStyle(), { cause: "theme", theme });
    await revisions.addAutomatic(ref("a"), createDefaultStyle(), { cause: "theme", theme });
    await revisions.addAutomatic(ref("a"), createDefaultStyle(), { cause: "reset", theme: null });
    const list = await revisions.list(ref("a"));
    assert.deepEqual(list.map(({ cause }) => cause), ["theme"]);
    assert.deepEqual(list[0].theme, theme);

    await revisions.addAutomatic(ref("a"), sanitizeStyle({ narrationStrength: 10 }), { cause: "reset", theme: null });
    assert.equal((await revisions.list(ref("a")))[0].theme, null);
    assert.equal(Object.hasOwn(/** @type {object} */ (sanitizeRevision({ style: {} })), "theme"), false);
});

test("themes can be kept by name, apart from characters and SillyTavern's themes", () => {
    const all = {};
    const store = new SettingsStore(all, () => {});
    const theme = fromStTheme(settings);
    assert.deepEqual(store.listSavedThemes(), []);
    assert.ok(store.setSavedTheme("  Neon   night ", theme));
    assert.deepEqual(store.listSavedThemes(), ["Neon night"]);
    assert.deepEqual(store.getSavedTheme("Neon night"), theme);
    assert.equal(store.setSavedTheme("   ", theme), false);
    // A copy: changing what was given or returned changes nothing saved.
    store.getSavedTheme("Neon night").blur = 0;
    assert.equal(store.getSavedTheme("Neon night")?.blur, theme.blur);
    for (let i = 1; i < MAX_SAVED_THEMES; i++) {
        assert.ok(store.setSavedTheme(`T${i}`, theme));
    }
    assert.equal(store.setSavedTheme("One too many", theme), false);
    // Replacing one is still possible when full.
    assert.ok(store.setSavedTheme("T1", { ...theme, blur: 3 }));
    store.setSavedTheme("Neon night", null);
    assert.equal(store.getSavedTheme("Neon night"), null);
    // They're reloaded, repaired.
    const reloaded = new SettingsStore(JSON.parse(JSON.stringify(all)), () => {});
    assert.equal(reloaded.getSavedTheme("T1")?.blur, 3);
    assert.equal(reloaded.listSavedThemes().length, MAX_SAVED_THEMES - 1);
});

test("an imported theme file keeps the current values of what it lacks", () => {
    const current = sanitizeTheme({ chatStyle: "bubbles", shadowWidth: 4, chatAvatars: false, css: ".a {}" });
    const imported = fromStTheme({ main_text_color: "rgb(1, 2, 3)", custom_css: ".b {}" }, current);
    assert.equal(imported.colors.text, "rgba(1, 2, 3, 1)");
    assert.equal(imported.colors.quotes, current.colors.quotes);
    assert.deepEqual([imported.chatStyle, imported.shadowWidth, imported.chatAvatars, imported.css], ["bubbles", 4, false, ".b {}"]);
});

test("saved themes are matched without copying them, and renames tell the theme layer", () => {
    const store = new SettingsStore({}, () => {});
    const theme = fromStTheme(settings);
    const version = store.savedThemesVersion;
    store.setSavedTheme("A", theme);
    assert.ok(store.savedThemesVersion > version);
    assert.ok(store.isSavedTheme("A", JSON.stringify(sanitizeTheme(theme))));
    assert.equal(store.isSavedTheme("A", JSON.stringify({ ...theme, blur: 1 })), false);
    assert.equal(store.isSavedTheme("B", JSON.stringify(theme)), false);

    /** @type {string[]} */
    const told = [];
    store.onThemeChanged(character => told.push(character.avatarName));
    store.setTheme(ref("a.png"), theme);
    told.length = 0;
    store.moveStyle("character", "a.png", "b.png");
    assert.deepEqual(told, ["a.png", "b.png"]);
    told.length = 0;
    // Nothing to move: nobody is told.
    store.moveStyle("character", "x.png", "y.png");
    assert.deepEqual(told, []);
});
