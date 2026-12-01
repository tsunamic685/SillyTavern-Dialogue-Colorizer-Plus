import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeCore } from "../src/settings/core.js";
import { getRevisionFileName, pruneRevisions, RevisionStore, sanitizeRevision } from "../src/settings/revisions.js";
import { describeDifferences } from "../src/style/diff.js";
import { ANIMATIONS, createLayer, EFFECTS } from "../src/style/layers.js";
import { createDefaultStyle, sanitizeStyle } from "../src/style/schema.js";

const ref = (avatarName, type = "character") => ({ type, avatarName, uid: `${type}|${avatarName}` });
const colored = (custom) => sanitizeStyle({ color: { source: "custom", custom } });
const hex = (i) => `#0000${i.toString(16).padStart(2, "0")}`;

function setup(limit = 20) {
    const files = new Map();
    const options = { limit, failing: false };
    const check = () => { if (options.failing) throw new Error("offline"); };
    const store = new RevisionStore({
        async read(name) { check(); await null; return files.get(name) ?? null; },
        async write(name, text) { check(); await null; files.set(name, text); },
        async remove(name) { check(); files.delete(name); },
        async findExisting(names) { return new Set(names.filter(name => files.has(name))); },
    }, () => options.limit);
    return { files, store, options };
}

test("file names are valid and differ", () => {
    const names = [ref("a.png"), ref("A.png"), ref("a.png", "persona"), ref("日本 (1).png"), ref("x".repeat(250))].map(getRevisionFileName);
    assert.equal(new Set(names.map(name => name.toLowerCase())).size, names.length);
    names.forEach(name => assert.match(name, /^[a-zA-Z0-9_-]{10,100}\.json$/));
    assert.equal(getRevisionFileName(ref("a.png")), names[0]);
});

test("automatic revisions are limited, kept ones never removed", async () => {
    const { store, options } = setup(3);
    await store.add(ref("a"), { style: colored("#ffffff"), name: " Mine ", note: "n" });
    for (let i = 1; i <= 6; i++) {
        await store.addAutomatic(ref("a"), colored(hex(i)), { cause: "reset" });
    }
    let list = await store.list(ref("a"));
    assert.deepEqual(list.map(({ style }) => style.color.custom), [hex(6), hex(5), hex(4), "#ffffff"]);
    assert.equal(list[3].name, "Mine");
    await store.edit(ref("a"), list[2].id, { kept: true, name: "Keep" });
    await store.addAutomatic(ref("a"), colored(hex(7)), { cause: "ai" });
    await store.addAutomatic(ref("a"), colored(hex(8)), { cause: "ai" });
    list = await store.list(ref("a"));
    assert.deepEqual(list.map(({ style }) => style.color.custom), [hex(8), hex(7), hex(6), hex(4), "#ffffff"]);
    assert.deepEqual(pruneRevisions(list, 0).map(({ name }) => name), ["Keep", "Mine"]);
    // Off: nothing is added, and nothing is removed either.
    options.limit = 0;
    await store.addAutomatic(ref("a"), colored(hex(9)), { cause: "ai" });
    await store.add(ref("a"), { style: colored("#eeeeee") });
    assert.equal((await store.list(ref("a"))).length, 6);
});

test("nothing is saved twice in a row, or if it's the default", async () => {
    const { store, files } = setup();
    await store.addAutomatic(ref("a"), createDefaultStyle(), { cause: "reset" });
    assert.equal(files.size, 0);
    await store.addAutomatic(ref("a"), colored("#111111"), { cause: "reset" });
    await store.addAutomatic(ref("a"), colored("#111111"), { cause: "copy" });
    await store.addAutomatic(ref("a"), colored("#222222"), { cause: "copy" });
    await store.addAutomatic(ref("a"), colored("#111111"), { cause: "copy" });
    assert.deepEqual((await store.list(ref("a"))).map(({ cause }) => cause), ["copy", "copy", "reset"]);
});

test("simultaneous changes don't lose anything", async () => {
    const { store } = setup();
    await Promise.all([1, 2, 3, 4, 5].map(i => store.add(ref("a"), { style: colored(hex(i)) })));
    const list = await store.list(ref("a"));
    assert.equal(new Set(list.map(({ id }) => id)).size, 5);
});

test("failures are reported, and damaged files aren't overwritten", async () => {
    const { store, files, options } = setup();
    await store.add(ref("a"), { style: colored("#111111") });
    options.failing = true;
    await assert.rejects(store.addAutomatic(ref("a"), colored("#222222"), { cause: "ai" }), /offline/);
    options.failing = false;
    assert.equal((await store.list(ref("a"))).length, 1);
    for (const damaged of ["<html>", "{}", "null"]) {
        files.set(getRevisionFileName(ref("a")), damaged);
        await assert.rejects(store.add(ref("a"), { style: colored("#222222") }));
        assert.equal(files.get(getRevisionFileName(ref("a"))), damaged);
    }
});

test("revisions follow their character", async () => {
    const { store, files } = setup();
    await store.add(ref("a"), { style: colored("#111111") });
    await store.move("character", "a", "b", true);
    assert.equal((await store.list(ref("b"))).length, 1);
    assert.equal((await store.list(ref("a"))).length, 1);
    await store.move("character", "a", "c");
    assert.deepEqual(await store.list(ref("a")), []);
    assert.deepEqual((await store.findWithRevisions([ref("a"), ref("b"), ref("c"), ref("b", "persona")])).map(({ uid }) => uid), ["character|b", "character|c"]);
    await store.move("character", "c", null);
    await store.move("character", "missing", "d");
    await store.move("character", undefined, null);
    assert.equal(files.size, 1);
    const [{ id }] = await store.list(ref("b"));
    await store.remove(ref("b"), id);
    assert.equal(files.size, 0);
});

test("revisions are sanitized", () => {
    assert.equal(sanitizeRevision(null), null);
    assert.equal(sanitizeRevision({ style: "x" }), null);
    const revision = sanitizeRevision({ style: { color: { source: "custom", custom: "red;}" } }, cause: "constructor", time: "x", kept: "no", name: 5 });
    assert.deepEqual([revision.cause, revision.time, revision.kept, revision.name], ["", 0, true, ""]);
    assert.equal(revision.style.color.custom, createDefaultStyle().color.custom);
    assert.equal(sanitizeRevision({ style: {}, cause: "ai" }).kept, false);
});

test("the limit is a core setting", () => {
    assert.equal(sanitizeCore({}).revisions.keep, 20);
    assert.equal(sanitizeCore({ revisions: { keep: -4 } }).revisions.keep, 0);
    assert.equal(sanitizeCore({ revisions: { keep: 9999 } }).revisions.keep, 200);
});

test("differences are described", () => {
    const from = createDefaultStyle();
    assert.deepEqual(describeDifferences(from, createDefaultStyle()), []);
    const to = sanitizeStyle({
        ...from, color: { source: "custom", custom: "#ff0000" }, targets: { ...from.targets, names: true },
        effects: [createLayer(EFFECTS, "glow", { size: 5 }), createLayer(EFFECTS, "glow")], animations: [createLayer(ANIMATIONS, "pulse")],
    });
    assert.deepEqual(describeDifferences(from, to), [
        "Color: from avatar → #ff0000", "Colored: dialogue → dialogue, names", "Added animation: Pulse", "Added effect: Glow", "Added effect: Glow",
    ]);
    const changed = structuredClone(to);
    changed.effects[0].size = 7;
    changed.effects[1].enabled = false;
    changed.animations = [];
    assert.deepEqual(describeDifferences(to, changed), ["Removed animation: Pulse", "Glow, size: 5px → 7px", "Glow: on → off"]);
});

test("every difference is described", () => {
    // Anything that's added to the schema has to be added here too.
    const base = createDefaultStyle();
    const visit = (value, path) => {
        for (const [key, child] of Object.entries(value)) {
            if (Array.isArray(child)) continue;
            if (child !== null && typeof child === "object") { visit(child, [...path, key]); continue; }
            const style = structuredClone(base);
            style.font = { ...style.font, source: "local", family: "Arial", fallback: "Arimo" };
            const options = { source: ["custom", "avatar", "google", "none"], type: ["conic"] }[key];
            const reference = structuredClone(style);
            for (const s of [reference, style]) { if (key === "custom") path.reduce((o, k) => o[k], s).source = "custom"; }
            const target = path.reduce((o, k) => o[k], style);
            target[key] = typeof child === "boolean" ? !child : typeof child === "number" ? child + 1 : options ? options.find(o => o !== target[key]) : "#123456";
            if (key === "bubbleLightness") target[key] = 0.5;
            assert.ok(describeDifferences(reference, style).length > 0, [...path, key].join("."));
        }
    };
    visit(base, []);
});
