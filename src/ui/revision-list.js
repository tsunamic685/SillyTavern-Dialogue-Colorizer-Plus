import { AI_PARTS, takeParts } from "../ai/parts.js";
import { REVISION_CAUSES } from "../settings/revisions.js";
import { getContext } from "../st/host.js";
import { getCharacterInfo } from "../st/character-info.js";
import { CharacterType, STCharacter } from "../st/STCharacter.js";
import { getAllPersonas } from "../st/events.js";
import { describeDifferences } from "../style/diff.js";
import { stylesEqual } from "../style/schema.js";
import { themesEqual } from "../theme/schema.js";
import { createButton, createCheckbox, createRow, h, uniqueId } from "./controls.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("../settings/revisions.js").Revision} Revision
 */

/** Most differences shown at once. */
const MAX_DIFFERENCES = 12;

/** @param {Revision} revision */
export function getRevisionLabel({ name, cause }) {
    return name || REVISION_CAUSES[cause] || "Saved by hand";
}

/** @param {number} time */
function formatTime(time) {
    return time > 0 ? new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "unknown time";
}

/** @param {STCharacter} stChar */
function getName(stChar) {
    const name = getCharacterInfo(stChar).name || stChar.avatarName;
    return stChar.type === CharacterType.PERSONA ? `${name} (persona)` : name;
}

/**
 * The revisions of a character, and a way to use those of others.
 *
 * @param {object} options
 * @param {STCharacter} options.stChar
 * @param {import("../settings/revisions.js").RevisionStore} options.revisions
 * @param {() => CharacterStyle} options.getStyle What's shown.
 * @param {() => CharacterStyle} options.getSaved
 * @param {() => CharacterStyle} options.getBase What's shown, without the previewed revision.
 * @param {() => string?} options.getPreviewed The id of the previewed revision.
 * @param {() => import("../theme/schema.js").Theme?} options.getTheme The saved theme.
 * @param {boolean} options.canHaveTheme
 * @param {(preview: { id: string, label: string, style: CharacterStyle, theme?: import("../theme/schema.js").Theme? }?) => void} options.onPreview
 * @param {() => void} options.onApply Makes the preview the style.
 * @param {(message: string, type: "error") => void} options.notify
 */
export function createRevisionList({ stChar, revisions, getStyle, getSaved, getBase, getPreviewed, getTheme, canHaveTheme, onPreview, onApply, notify }) {
    /** What can be restored: the parts of a style, and the theme. */
    const partNames = { ...AI_PARTS, ...(canHaveTheme ? { theme: "Theme" } : {}) };
    /** Whose revisions are shown. */
    let source = stChar;
    /** @type {STCharacter[]} */
    let others = [];
    /** @type {Revision[]} */
    let list = [];
    /** Deleted ones stay in the list until the editor closes, to undo that. @type {Set<string>} */
    const deleted = new Set();
    /** Whose name is being edited. @type {string?} */
    let editing = null;
    // The theme is only restored when asked: older revisions record a character without a theme, and restoring their
    // colors shouldn't remove it. Revisions saved because the theme changed turn it on, until the user sets it.
    let parts = Object.keys(partNames).filter(key => key !== "theme");
    let themeChipSet = false;
    let state = "loading";
    let version = 0;

    const name = h("input", { type: "text", class: "text_pole", id: uniqueId(), maxLength: 80, placeholder: "Optional" });
    const note = h("input", { type: "text", class: "text_pole", id: uniqueId(), maxLength: 2000, placeholder: "Optional" });
    const items = h("div", { class: "dc-revisions" });
    const sourceSelect = h("select", { class: "text_pole", id: uniqueId() });
    sourceSelect.addEventListener("change", () => {
        showRevisionsOf(others.find(({ uid }) => uid === sourceSelect.value) ?? stChar);
        onPreview(null);
        load();
    });

    /** @param {STCharacter} character */
    function showRevisionsOf(character) {
        if (character.uid !== source.uid) {
            source = character;
            list = [];
            deleted.clear();
            editing = null;
        }
        sourceSelect.value = source.uid;
    }

    /**
     * @param {() => Promise<any>} action
     * @param {string} failure
     */
    async function attempt(action, failure) {
        try {
            await action();
            return true;
        }
        catch (error) {
            console.error(`[XDC] ${failure}`, error);
            notify(`${failure} ${error?.message ?? error}`, "error");
            return false;
        }
    }

    async function load() {
        const current = ++version;
        state = "loading";
        refresh();
        try {
            const loaded = await revisions.list(source);
            if (current === version) {
                // Deleted ones can still be brought back.
                list = [...loaded, ...list.filter(({ id }) => deleted.has(id) && !loaded.some(other => other.id === id))].sort((a, b) => b.time - a.time);
                state = "loaded";
            }
        }
        catch (error) {
            console.error("[XDC] The revisions couldn't be loaded.", error);
            if (current === version) {
                state = `The revisions couldn't be loaded, and nothing was changed. ${error?.message ?? error}`;
            }
        }
        if (current === version) {
            refresh();
        }
    }

    function refresh() {
        // Typing would be interrupted.
        if (editing === null) {
            render();
        }
    }
    async function loadOthers() {
        const characters = getContext().characters.map(({ avatar }) => STCharacter.tryFromAvatar(CharacterType.CHARACTER, avatar));
        const candidates = /** @type {STCharacter[]} */ ([...characters, ...getAllPersonas()].filter(char => char !== null && char.uid !== stChar.uid));
        try {
            others = (await revisions.findWithRevisions(candidates)).sort((a, b) => getName(a).localeCompare(getName(b)));
        }
        catch (error) {
            console.warn("[XDC] Couldn't find out who else has revisions.", error);
        }
        sourceSelect.replaceChildren(h("option", { value: stChar.uid }, `${getName(stChar)} (this one)`),
            ...others.map(char => h("option", { value: char.uid }, getName(char))));
        sourceSelect.value = source.uid;
        sourceRow.classList.toggle("displayNone", others.length === 0);
    }

    /** @param {Revision} revision */
    const getResult = (revision) => takeParts(getBase(), revision.style, parts);

    /**
     * @param {Revision} revision
     * @returns {import("../theme/schema.js").Theme? | undefined} What the theme would become; `undefined` if it stays.
     */
    const getThemeResult = (revision) => parts.includes("theme") ? revision.theme : undefined;

    /** @param {Revision} revision */
    function preview(revision) {
        if (canHaveTheme && !themeChipSet && revision.theme !== undefined && (revision.cause === "theme") !== parts.includes("theme")) {
            parts = revision.cause === "theme" ? [...parts, "theme"] : parts.filter(key => key !== "theme");
            partChips.forEach(chip => chip.sync());
        }
        const theme = getThemeResult(revision);
        onPreview({ id: revision.id, label: getRevisionLabel(revision), style: getResult(revision), ...(theme !== undefined ? { theme } : {}) });
    }

    /**
     * @param {Revision} revision
     * @returns {string[]}
     */
    function describeThemeChange(revision) {
        const theme = getThemeResult(revision);
        const current = getTheme();
        if (theme === undefined || (theme === null && current === null) || (theme && current && themesEqual(theme, current))) {
            return [];
        }
        return [theme === null ? "Theme: removed" : (current === null ? "Theme: added" : "Theme: changed")];
    }

    /** @param {Revision} revision */
    function createEditForm(revision) {
        const nameInput = h("input", { type: "text", class: "text_pole", id: uniqueId(), maxLength: 80, value: revision.name, placeholder: REVISION_CAUSES[revision.cause] ?? "Optional" });
        const noteInput = h("input", { type: "text", class: "text_pole", id: uniqueId(), maxLength: 2000, value: revision.note });
        const save = async () => {
            // A name given by the user means it's wanted.
            const name = nameInput.value.trim();
            const changes = { name, note: noteInput.value, kept: revision.kept || (name !== "" && name !== revision.name) };
            if (await attempt(() => revisions.edit(source, revision.id, changes), "The revision couldn't be changed.")) {
                editing = null;
                await load();
            }
        };
        for (const input of [nameInput, noteInput]) {
            input.addEventListener("keydown", (event) => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    save();
                }
            });
        }
        return h("div", { class: "dc-group-body" },
            createRow("Name", "", nameInput.id, nameInput),
            createRow("Note", "", noteInput.id, noteInput),
            h("div", { class: "dc-button-row" },
                createButton("fa-check", "Save", "", save),
                createButton("fa-xmark", "Cancel", "", () => {
                    editing = null;
                    render();
                })));
    }

    /** @param {Revision} revision */
    function createDifferences(revision) {
        const differences = [...describeDifferences(getBase(), getResult(revision)), ...describeThemeChange(revision)];
        if (differences.length === 0) {
            return h("small", { class: "dc-hint" }, "Nothing would change.");
        }
        const more = differences.length - MAX_DIFFERENCES;
        return h("div", {}, h("small", { class: "dc-hint" }, "Restoring it changes:"),
            h("ul", { class: "dc-differences" }, ...differences.slice(0, MAX_DIFFERENCES).map(text => h("li", {}, text)),
                ...(more > 0 ? [h("li", {}, `and ${more} more`)] : [])));
    }

    /** @param {Revision} revision */
    function createItem(revision) {
        const { id, time, kept, cause, request, model } = revision;
        const label = getRevisionLabel(revision);
        if (deleted.has(id)) {
            return h("div", { class: "dc-revision dc-revision-deleted" },
                h("span", { class: "dc-hint" }, `Deleted: ${label}`),
                createButton("fa-rotate-left", "Undo", "Bring this revision back.", async () => {
                    if (await attempt(() => revisions.add(source, revision), "The revision couldn't be brought back.")) {
                        deleted.delete(id);
                        await load();
                    }
                }));
        }
        const isPreviewed = getPreviewed() === id;
        const theme = getTheme();
        const sameTheme = !canHaveTheme || revision.theme === undefined || (revision.theme === null ? theme === null : !!theme && themesEqual(revision.theme, theme));
        const isCurrent = stylesEqual(getSaved(), revision.style) && sameTheme;
        const actions = [
            createButton(isPreviewed ? "fa-eye-slash" : "fa-eye", isPreviewed ? "Stop preview" : "Preview", "Show it in the chat without saving it.",
                () => isPreviewed ? onPreview(null) : preview(revision)),
            createButton("fa-clock-rotate-left", "Restore", "Use it. The current style is saved as a revision first.", () => {
                if (!isPreviewed) {
                    preview(revision);
                }
                onApply();
            }),
            ...(kept ? [] : [createButton("fa-thumbtack", "", "Keep it. Otherwise it's removed once there are too many automatic ones.", async () => {
                if (await attempt(() => revisions.edit(source, id, { kept: true }), "The revision couldn't be changed.")) {
                    await load();
                }
            })]),
            createButton("fa-pen", "", "Change the name and note.", () => {
                editing = id;
                render();
                items.querySelector(".dc-revision input")?.focus();
            }),
            createButton("fa-trash-can", "", "Delete it. Can be undone until you close the editor.", async () => {
                if (isPreviewed) {
                    onPreview(null);
                }
                if (await attempt(() => revisions.remove(source, id), "The revision couldn't be deleted.")) {
                    deleted.add(id);
                    render();
                }
            }),
        ];
        const item = h("div", { class: "dc-revision" },
            h("div", { class: "dc-ai-versions" },
                h("b", {}, label),
                ...(isCurrent ? [h("span", { class: "dc-badge" }, "Current")] : []),
                h("span", { class: "dc-hint" }, [formatTime(time), ...(revision.name && cause ? [REVISION_CAUSES[cause]] : []), kept ? "kept" : "automatic"].join(" · "))),
            ...(request ? [h("small", { class: "dc-hint" }, h("b", {}, "Request: "), request)] : []),
            ...(model ? [h("small", { class: "dc-hint" }, h("b", {}, "Model: "), model)] : []),
            ...(revision.note ? [h("div", {}, revision.note)] : []),
            ...(editing === id ? [createEditForm(revision)] : [
                ...(isPreviewed ? [createDifferences(revision)] : []),
                h("div", { class: "dc-button-row" }, ...actions),
            ]));
        item.classList.toggle("dc-revision-previewed", isPreviewed);
        return item;
    }

    function render() {
        if (state === "loading" && list.length === 0) {
            items.replaceChildren(h("small", { class: "dc-hint" }, h("i", { class: "fa-solid fa-spinner fa-spin" }), " Loading…"));
        }
        else if (state !== "loading" && state !== "loaded") {
            items.replaceChildren(h("small", { class: "dc-hint dc-hint-warn" }, state),
                h("div", { class: "dc-button-row" }, createButton("fa-rotate-right", "Try again", "", load)));
        }
        else if (list.length === 0) {
            items.replaceChildren(h("small", { class: "dc-hint" }, "No revisions yet."));
        }
        else {
            items.replaceChildren(...list.map(createItem));
        }
    }

    const save = createButton("fa-floppy-disk", "Save revision", "Save the style that's shown. It's kept until you delete it.", async () => {
        if (await attempt(() => revisions.add(stChar, { style: getStyle(), name: name.value, note: note.value, kept: true }), "The revision couldn't be saved.")) {
            name.value = "";
            note.value = "";
            showRevisionsOf(stChar);
            await load();
        }
    });
    for (const input of [name, note]) {
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                save.click();
            }
        });
    }

    const partChips = Object.entries(partNames).map(([key, label]) => createCheckbox({
        label, chip: true, get: () => parts.includes(key),
        set: (value) => {
            themeChipSet ||= key === "theme";
            parts = Object.keys(partNames).filter(other => other === key ? value : parts.includes(other));
            const previewed = list.find(({ id }) => id === getPreviewed());
            if (previewed) {
                preview(previewed);
            }
            else {
                render();
            }
        },
    }));
    const sourceRow = createRow("Revisions of", "Revisions of other characters can be used too, like presets.", sourceSelect.id, sourceSelect);
    sourceRow.classList.add("displayNone");

    return {
        element: h("div", { class: "dc-group-body" },
            h("div", { class: "dc-group" },
                createRow("Name", "", name.id, name),
                createRow("Note", "", note.id, note),
                h("div", { class: "dc-button-row" }, save)),
            sourceRow,
            h("div", { class: "dc-row", title: "Everything else stays as it is." }, h("label", {}, "Restore"), h("div", { class: "dc-chips" }, ...partChips.map(chip => chip.element))),
            items),
        open() {
            load();
            loadOthers();
        },
        /** Loads the list again, e.g. after something was saved automatically. */
        reload: load,
        refresh,
    };
}
