import { AI_PARTS, AI_STRENGTHS } from "./ai/parts.js";
import { describeModel, listModels, prepareRequest, sendRequest } from "./ai/request.js";
import { RevisionStore } from "./settings/revisions.js";
import { ThemeStore } from "./settings/themes.js";
import { SettingsStore } from "./settings/store.js";
import { registerSlashCommands } from "./slash-commands.js";
import {
    expEventSource, exp_event_type, getCurrentCharacter, getCurrentPersona, getMessageAuthor, isInGroupChat,
} from "./st/events.js";
import { eventSource, event_types, extension_settings, getContext, power_user, saveSettingsDebounced } from "./st/host.js";
import { FontLoader } from "./st/font-loader.js";
import { forgetAvatarPalette } from "./st/palettes.js";
import { CharacterType, STCharacter } from "./st/STCharacter.js";
import { keepAnimationsAligned, StyleSheets } from "./st/stylesheets.js";
import { onThemeChanged } from "./st/theme.js";
import { userFiles } from "./st/user-files.js";
import { ColorSource, GradientSource } from "./style/constants.js";
import { ANIMATIONS, createLayer } from "./style/layers.js";
import { usesOtherText } from "./style/resolve.js";
import { createDefaultStyle } from "./style/schema.js";
import { DIALOGUE_COLOR_STOP, evenlySpacedStops, normalizeHex } from "./style/stops.js";
import { addEntryButtons } from "./ui/entry-buttons.js";
import { createSettingsPanel } from "./ui/settings-panel.js";
import { openStyleEditor, refreshOpenEditor } from "./ui/style-editor.js";
import { addGlobalThemeButton } from "./ui/global-theme-editor.js";
import { ThemeLayer } from "./st/theme-layer.js";

const store = new SettingsStore(extension_settings, saveSettingsDebounced);
const revisions = new RevisionStore(userFiles, () => store.core.revisions.keep);
const fontLoader = new FontLoader(() => store.core.fonts.google);
const styleSheets = new StyleSheets(store, fontLoader);
const themes = new ThemeStore(userFiles, store, error => notify(`A theme couldn't be saved: ${error?.message ?? error}`, "error"));
const themeLayer = new ThemeLayer(store, themes);

/**
 * @param {string} message
 * @param {"error" | "warning" | "success" | "info"} type
 */
function notify(message, type) {
    toastr[type](message, "Dialogue Colorizer");
}

/**
 * @param {STCharacter} stChar
 * @param {{ style: import("./style/schema.js").CharacterStyle, request: string, image?: import("./ai/image.js").RequestImage? }} options
 * @param {Partial<import("./settings/ai.js").AiSettings>=} settings Instead of the saved ones.
 */
function prepareAiRequest(stChar, { style, request, image = null }, settings = {}) {
    return prepareRequest(stChar, { style, request, image, settings: structuredClone({ ...store.core.ai, ...settings }), fontLoader });
}

/** @param {STCharacter} stChar */
function openEditor(stChar) {
    openStyleEditor(stChar, { store, revisions, themes, styleSheets, fontLoader, themeLayer, prepareAiRequest, notify }).catch(error => {
        console.error("[XDC] The editor failed.", error);
        notify(`The editor couldn't be opened: ${error?.message ?? error}`, "error");
    });
}

/**
 * Marks whose style a message uses.
 *
 * @param {HTMLElement} message
 */
function tagMessage(message) {
    let author = null;
    try {
        author = getMessageAuthor(message);
    }
    catch (error) {
        console.warn("[XDC] Error while getting message author.", error);
    }
    // Not found is expected for system messages and messages from deleted characters/personas.
    if (author) {
        message.setAttribute("xdc-author_uid", author.uid);
    }
}

/**
 * Finds the character a slash command refers to.
 *
 * @param {string | undefined} forValue A character name, or "user"/"persona" for the current persona.
 * @returns {STCharacter}
 */
function resolveSlashCommandTarget(forValue) {
    const value = String(forValue ?? "").trim();
    if (!value) {
        if (isInGroupChat()) {
            throw new Error("In a group chat, say which character with for=Name.");
        }
        const current = getCurrentCharacter();
        if (!current) {
            throw new Error("No character is selected. Use for=Name, or for=user for your persona.");
        }
        return current;
    }

    const lower = value.toLowerCase();
    if (["user", "persona", "{{user}}"].includes(lower)) {
        const persona = getCurrentPersona();
        if (!persona) {
            throw new Error("Your current avatar isn't a saved persona.");
        }
        return persona;
    }

    const character = getContext().characters.find(char => char.name?.toLowerCase() === lower);
    if (character) {
        return STCharacter.fromAvatar(CharacterType.CHARACTER, character.avatar);
    }
    const personaAvatar = Object.keys(power_user.personas ?? {}).find(avatar => power_user.personas[avatar]?.toLowerCase() === lower);
    if (personaAvatar) {
        return STCharacter.fromAvatar(CharacterType.PERSONA, personaAvatar);
    }
    throw new Error(`Couldn't find a character or persona named '${value}'.`);
}

/** @param {STCharacter} stChar */
const gradientOf = (stChar) => store.getStyle(stChar).gradient;

const slashCommandApi = {
    resolveTarget: resolveSlashCommandTarget,
    getThemesEnabled: () => store.core.themes.enabled,
    setThemesEnabled(/** @type {boolean} */ enabled) {
        store.core.themes.enabled = enabled;
        store.saveCore();
    },
    gradientModes: ["default", "off", "text", "bubbles", "both"],
    animationStyles: ["default", "none", ...Object.keys(ANIMATIONS)],
    async getDialogueColor(/** @type {STCharacter} */ stChar) {
        const colors = await styleSheets.resolveColors(stChar);
        return colors?.dialogue ? `#${colors.dialogue.toHex()}` : "";
    },
    setDialogueColor(/** @type {STCharacter} */ stChar, /** @type {string?} */ value) {
        const hex = value === null ? null : normalizeHex(value);
        if (value !== null && !hex) {
            throw new Error(`'${value}' isn't a hex color like #ff4422.`);
        }
        store.updateStyle(stChar, style => style.color = hex ? { source: ColorSource.CUSTOM, custom: hex } : createDefaultStyle().color);
    },
    setGradientColors(/** @type {STCharacter} */ stChar, /** @type {string[]?} */ colors) {
        if (colors === null) {
            const { source, stops } = createDefaultStyle().gradient;
            store.updateStyle(stChar, style => Object.assign(style.gradient, { source, stops }));
            return;
        }
        const normalized = colors.map(color => {
            const result = color.toLowerCase() === DIALOGUE_COLOR_STOP ? DIALOGUE_COLOR_STOP : normalizeHex(color);
            if (!result) {
                throw new Error(`'${color}' isn't a hex color like #ff4422 (or 'dialogue').`);
            }
            return result;
        });
        if (normalized.length < 2) {
            throw new Error("A gradient needs at least two colors. Use 'dialogue' for the dialogue color.");
        }
        store.updateStyle(stChar, style => Object.assign(style.gradient, { source: GradientSource.CUSTOM, stops: evenlySpacedStops(normalized) }));
    },
    getGradientColors(/** @type {STCharacter} */ stChar) {
        const { source, stops } = gradientOf(stChar);
        return source === GradientSource.CUSTOM ? stops.map(stop => stop.color).join(" ") : "";
    },
    setGradientMode(/** @type {STCharacter} */ stChar, /** @type {string} */ mode) {
        store.updateStyle(stChar, style => {
            style.gradient.text = mode === "text" || mode === "both";
            const forBubbles = mode === "bubbles" || mode === "both";
            style.gradient.bubbles = forBubbles;
            style.bubble.gradient.enabled = forBubbles;
        });
    },
    setAnimation(/** @type {STCharacter} */ stChar, /** @type {string} */ name) {
        store.updateStyle(stChar, style => style.animations = Object.hasOwn(ANIMATIONS, name) ? [createLayer(ANIMATIONS, name)] : []);
    },
    aiParts: Object.keys(AI_PARTS),
    aiStrengths: Object.keys(AI_STRENGTHS),
    /** Unknown names throw, so a typo can't let the AI change more than wanted. */
    async suggest(/** @type {STCharacter} */ stChar, /** @type {{ request: string, parts?: string, strength?: string, model?: string, apply: boolean }} */ { request, parts, strength, model, apply }) {
        /** @type {Partial<import("./settings/ai.js").AiSettings>} */
        const settings = {};
        if (parts) {
            settings.parts = parts.toLowerCase().split(/[\s,]+/).filter(Boolean);
            const unknown = settings.parts.find(part => !Object.hasOwn(AI_PARTS, part));
            if (unknown !== undefined || settings.parts.length === 0) {
                throw new Error(`Unknown part '${unknown ?? parts}'. Use some of: ${Object.keys(AI_PARTS).join(", ")}.`);
            }
        }
        if (strength) {
            // The user's own can be given by their name.
            const own = store.core.ai.ownStrengths.find(({ label }) => label.toLowerCase() === strength.toLowerCase());
            if (!own && !Object.hasOwn(AI_STRENGTHS, strength)) {
                throw new Error(`Unknown strength '${strength}'. Use one of: ${[...Object.keys(AI_STRENGTHS), ...store.core.ai.ownStrengths.map(({ label }) => label)].join(", ")}.`);
            }
            settings.strength = own?.id ?? strength;
        }
        if (model) {
            const wanted = model.toLowerCase();
            const found = listModels().find(({ id, name }) => id === model || name.toLowerCase() === wanted || name.toLowerCase().startsWith(`${wanted} (`));
            if (!found) {
                throw new Error(`There's no connection profile named '${model}'.`);
            }
            settings.model = found.id;
        }
        const prepared = await prepareAiRequest(stChar, { style: store.getStyle(stChar), request }, settings);
        const { style, name, reason, ignored, adjusted, unreadable } = await sendRequest(prepared);
        if (apply) {
            // Throws if it can't be saved, so nothing is lost.
            await revisions.addAutomatic(stChar, store.getStyle(stChar), { cause: "ai" });
            await revisions.addAutomatic(stChar, style, { cause: "result", name, request, model: describeModel(prepared) });
            store.setStyle(stChar, style);
        }
        return { name, reason, ignored, adjusted, unreadable, style };
    },
};

/**
 * @param {string} type
 * @param {string | undefined} avatarName
 */
function onAvatarMaybeChanged(type, avatarName) {
    if (avatarName) {
        forgetAvatarPalette(`${type}|${avatarName}`);
        styleSheets.schedule(type, 250);
        refreshOpenEditor();
    }
}

function registerEvents() {
    const { CHARACTER, PERSONA } = CharacterType;
    /**
     * @param {string | undefined} eventType Missing in SillyTavern versions without that event.
     * @param {(...args: any[]) => void} handler
     */
    const on = (eventType, handler) => {
        if (eventType) {
            eventSource.on(eventType, handler);
        }
    };

    store.onStyleChanged(({ character }) => styleSheets.schedule(character.type));

    // Fonts that a theme imports may make fallbacks unnecessary, or necessary again.
    fontLoader.theme.onChanged(() => {
        styleSheets.schedule(undefined, 250);
        refreshOpenEditor();
    });
    // Readable colors and other text depend on the theme.
    onThemeChanged(() => {
        if (store.core.readability.enabled || store.listStyled().some(character => usesOtherText(store.getStyle(character)))) {
            styleSheets.schedule(undefined, 250);
        }
        // Its readability notice.
        refreshOpenEditor();
    });
    store.onCoreChanged(() => {
        styleSheets.schedule();
        refreshOpenEditor();
    });

    on(event_types.CHAT_CHANGED, () => {
        styleSheets.schedule(CHARACTER);
        // Its theme, or the global one again. Its fonts are noticed when its CSS is shown.
        themeLayer.update();
        fontLoader.theme.refresh();
        // A docked editor stays open, and says whether the character's theme is shown.
        refreshOpenEditor();
    });
    // Members can be added to/removed from a group without the chat changing.
    on(event_types.GROUP_UPDATED, () => styleSheets.schedule(CHARACTER, 250));
    on(event_types.CHARACTER_EDITED, (event) => onAvatarMaybeChanged(CHARACTER, event?.detail?.character?.avatar));
    on(event_types.PERSONA_UPDATED, (avatarId) => onAvatarMaybeChanged(PERSONA, avatarId));

    // Styles belong to avatar files, so they have to follow them.
    /** @param {Parameters<SettingsStore["moveStyle"]>} args */
    const move = (...args) => {
        store.moveStyle(...args);
        themes.move(...args);
        revisions.move(...args).catch(error => {
            console.error("[XDC] The revisions couldn't be moved.", error);
            notify(`The revisions of ${args[1]} couldn't be ${args[2] === null ? "deleted" : "moved"}: ${error?.message ?? error}`, "error");
        });
    };
    on(event_types.CHARACTER_RENAMED, (oldAvatar, newAvatar) => {
        move(CHARACTER, oldAvatar, newAvatar);
        styleSheets.schedule(CHARACTER, 250);
    });
    on(event_types.CHARACTER_DUPLICATED, ({ oldAvatar, newAvatar }) => move(CHARACTER, oldAvatar, newAvatar, true));
    on(event_types.CHARACTER_DELETED, ({ character }) => move(CHARACTER, character?.avatar, null));
    on(event_types.PERSONA_CREATED, ({ avatarId, duplicatedFromAvatarId }) => {
        if (duplicatedFromAvatarId) {
            move(PERSONA, duplicatedFromAvatarId, avatarId, true);
        }
    });
    on(event_types.PERSONA_DELETED, ({ avatarId }) => move(PERSONA, avatarId, null));

    expEventSource.on(exp_event_type.MESSAGE_ADDED, tagMessage);
    expEventSource.on(exp_event_type.CHAR_CARD_CHANGED, () => styleSheets.schedule(CHARACTER, 250));
    // New personas would otherwise stay uncolored until the page was reloaded.
    expEventSource.on(exp_event_type.PERSONA_ADDED, () => styleSheets.schedule(PERSONA, 250));

    eventSource.once(event_types.APP_READY, () => {
        styleSheets.schedule(undefined, 0);
        themeLayer.update();
        // Characters' themes are in files; the current chat's is shown when they're read.
        themes.load().catch(error => {
            console.error("[XDC] The themes couldn't be read.", error);
            notify(`The characters' themes couldn't be read: ${error?.message ?? error}`, "error");
        }).finally(() => themeLayer.update());
        if (store.migratedCount > 0) {
            notify(`Copied the settings of ${store.migratedCount} customized character(s)/persona(s). Each one now has its own style, opened with the palette button on its card.`, "info");
        }
    });
}

jQuery(() => {
    document.getElementById("extensions_settings2")?.append(createSettingsPanel(store));
    addEntryButtons(openEditor, notify);
    addGlobalThemeButton(themeLayer, notify);
    keepAnimationsAligned(styleSheets);
    try {
        registerSlashCommands(slashCommandApi);
    }
    catch (error) {
        console.error("[XDC] Failed to register slash commands.", error);
    }
    registerEvents();

    // Tag any messages that were rendered before the extension finished loading.
    document.querySelectorAll("#chat > .mes").forEach(mes => tagMessage(/** @type {HTMLElement} */ (mes)));
    styleSheets.schedule(undefined, 0);
});
