import { getContext } from "./st/host.js";

/**
 * @typedef {import("./st/STCharacter.js").STCharacter} STCharacter
 */

/**
 * The parts of the extension the slash commands need, passed in by index.js to avoid circular imports.
 *
 * @typedef {object} SlashCommandApi
 * @property {(forValue: string | undefined) => STCharacter} resolveTarget Throws with a user-readable message if not found.
 * @property {(stChar: STCharacter) => Promise<string>} getDialogueColor The effective color as `#rrggbb`, or "" if uncolored.
 * @property {(stChar: STCharacter, hex: string?) => void} setDialogueColor `null` clears the override.
 * @property {(stChar: STCharacter, colors: string[]?) => void} setGradientColors `null` clears the override.
 * @property {(stChar: STCharacter) => string} getGradientColors Space-separated override colors, or "" if none.
 * @property {(stChar: STCharacter, mode: string) => void} setGradientMode
 * @property {(stChar: STCharacter, style: string) => void} setAnimation
 * @property {(stChar: STCharacter, options: { request: string, parts?: string, strength?: string, model?: string, apply: boolean }) => Promise<any>} suggest
 * @property {string[]} aiParts
 * @property {string[]} aiStrengths
 * @property {string[]} gradientModes
 * @property {string[]} animationStyles
 * @property {() => boolean} getThemesEnabled
 * @property {(enabled: boolean) => void} setThemesEnabled
 */

const RESET_WORDS = ["reset", "default", "none", "clear"];

/**
 * @param {string} message
 */
function warn(message) {
    if (typeof toastr !== "undefined") {
        toastr.warning(message, "Dialogue Colorizer");
    }
    console.warn(`[XDC] ${message}`);
}

/**
 * Registers `/dc-color`, `/dc-gradient`, `/dc-suggest` and `/dc-themes`. Does nothing on SillyTavern versions without
 * the slash command parser.
 *
 * @param {SlashCommandApi} api
 */
export function registerSlashCommands(api) {
    const context = getContext();
    const { SlashCommandParser, SlashCommand, SlashCommandNamedArgument, SlashCommandArgument, ARGUMENT_TYPE } = context;
    if (!SlashCommandParser || !SlashCommand || !SlashCommandNamedArgument || !SlashCommandArgument || !ARGUMENT_TYPE) {
        console.info("[XDC] Slash command API not available; skipping slash commands.");
        return;
    }

    const forArgument = () => SlashCommandNamedArgument.fromProps({
        name: "for",
        description: "Character name, or 'user' for your current persona. Defaults to the current character in a one-on-one chat.",
        typeList: [ARGUMENT_TYPE.STRING],
        isRequired: false,
        // Autocomplete for character names, where supported.
        ...(context.SlashCommandEnumValue ? {
            enumProvider: () => [...getContext().characters.map(char => char.name), "user"]
                .map(name => new context.SlashCommandEnumValue(name)),
        } : {}),
    });

    /**
     * Wraps a callback so errors show as a warning toast instead of breaking the script with a stack trace.
     *
     * @param {(args: Record<string, any>, value: string) => Promise<string> | string} callback
     */
    const safe = (callback) => async (args, value) => {
        try {
            return await callback(args, String(value ?? "").trim());
        }
        catch (error) {
            warn(error?.message ?? String(error));
            return "";
        }
    };

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: "dc-color",
        aliases: ["dialoguecolor"],
        helpString: `
            <div>Sets or gets a character's dialogue color (Dialogue Colorizer).</div>
            <div>Pass a hex color to set it, <code>reset</code> to go back to the default, or nothing to get the current color.</div>
            <div><strong>Examples:</strong>
                <ul>
                    <li><pre><code>/dc-color #ff4422</code></pre></li>
                    <li><pre><code>/dc-color for=user #8040c0</code></pre></li>
                    <li><pre><code>/dc-color for=Alice reset</code></pre></li>
                </ul>
            </div>`,
        namedArgumentList: [forArgument()],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: "A hex color like #ff4422, or 'reset'.",
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
            }),
        ],
        returns: "The character's current dialogue color as #rrggbb.",
        callback: safe(async (args, value) => {
            const stChar = api.resolveTarget(args.for);
            if (value) {
                api.setDialogueColor(stChar, RESET_WORDS.includes(value.toLowerCase()) ? null : value);
            }
            return await api.getDialogueColor(stChar);
        }),
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: "dc-themes",
        helpString: `
            <div>Turns characters' themes on or off (Dialogue Colorizer). Off shows your global theme everywhere, which is the way back if a character's theme makes the interface hard to use.</div>
            <div>Pass <code>on</code>, <code>off</code> or <code>toggle</code>, or nothing to get whether they're on.</div>
            <div><strong>Example:</strong> <pre><code>/dc-themes off</code></pre></div>`,
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: "on, off or toggle.",
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
                enumList: ["on", "off", "toggle"],
            }),
        ],
        returns: "'on' or 'off'.",
        callback: safe((_args, value) => {
            const word = value.toLowerCase();
            if (word) {
                if (!["on", "off", "toggle"].includes(word)) {
                    throw new Error(`Use on, off or toggle, not '${value}'.`);
                }
                api.setThemesEnabled(word === "toggle" ? !api.getThemesEnabled() : word === "on");
            }
            return api.getThemesEnabled() ? "on" : "off";
        }),
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: "dc-gradient",
        aliases: ["dialoguegradient"],
        helpString: `
            <div>Sets or gets a character's gradient (Dialogue Colorizer).</div>
            <div>Pass colors separated by spaces to set an evenly spaced gradient (use <code>dialogue</code> for the dialogue color), <code>reset</code> to go back to the automatic gradient, or nothing to get the current colors.</div>
            <div><strong>Examples:</strong>
                <ul>
                    <li><pre><code>/dc-gradient dialogue #22aaff #ffcc00</code></pre></li>
                    <li><pre><code>/dc-gradient for=Alice mode=text animation=flow</code></pre></li>
                    <li><pre><code>/dc-gradient for=user reset</code></pre></li>
                </ul>
            </div>`,
        namedArgumentList: [
            forArgument(),
            SlashCommandNamedArgument.fromProps({
                name: "mode",
                description: "Where this character uses gradients (default = off).",
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: api.gradientModes,
                forceEnum: true,
            }),
            SlashCommandNamedArgument.fromProps({
                name: "animation",
                description: "Animation for this character, replacing any it has (default = none).",
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: api.animationStyles,
                forceEnum: true,
            }),
        ],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: "Colors separated by spaces, or 'reset'.",
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
            }),
        ],
        returns: "The character's own gradient colors, separated by spaces (empty if its gradient is automatic).",
        callback: safe((args, value) => {
            const stChar = api.resolveTarget(args.for);
            if (args.mode) {
                if (!api.gradientModes.includes(args.mode)) {
                    throw new Error(`Unknown mode '${args.mode}'. Use one of: ${api.gradientModes.join(", ")}.`);
                }
                api.setGradientMode(stChar, args.mode);
            }
            if (args.animation) {
                if (!api.animationStyles.includes(args.animation)) {
                    throw new Error(`Unknown animation '${args.animation}'. Use one of: ${api.animationStyles.join(", ")}.`);
                }
                api.setAnimation(stChar, args.animation);
            }
            if (value) {
                const colors = value.split(/[\s,]+/).filter(Boolean);
                api.setGradientColors(stChar, colors.length === 1 && RESET_WORDS.includes(colors[0].toLowerCase()) ? null : colors);
            }
            return api.getGradientColors(stChar);
        }),
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: "dc-suggest",
        helpString: `
            <div>Asks an AI to design or revise a character's style (Dialogue Colorizer).</div>
            <div>Say what you want, or nothing to let the AI design a style from the character's description. Returns the result as JSON. Add <code>apply=true</code> to use it straight away.</div>
            <div>Without <code>parts</code>, <code>strength</code> and <code>model</code>, the choices in the editor's AI tab are used.</div>
            <div><strong>Examples:</strong>
                <ul>
                    <li><pre><code>/dc-suggest for=Alice apply=true</code></pre></li>
                    <li><pre><code>/dc-suggest parts=colors,gradient strength=subtle make it colder</code></pre></li>
                </ul>
            </div>`,
        namedArgumentList: [
            forArgument(),
            SlashCommandNamedArgument.fromProps({
                name: "parts",
                description: `What the AI may change, separated by commas: ${api.aiParts.join(", ")}.`,
                typeList: [ARGUMENT_TYPE.STRING],
            }),
            SlashCommandNamedArgument.fromProps({
                name: "strength",
                description: "How much the AI is asked to change (auto = the AI decides).",
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: api.aiStrengths,
            }),
            SlashCommandNamedArgument.fromProps({
                name: "model",
                description: "Name of a connection profile.",
                typeList: [ARGUMENT_TYPE.STRING],
            }),
            SlashCommandNamedArgument.fromProps({
                name: "apply",
                description: "Use the style.",
                typeList: [ARGUMENT_TYPE.BOOLEAN],
                defaultValue: "false",
                enumList: ["true", "false"],
            }),
        ],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: "What to change.",
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
            }),
        ],
        returns: "JSON: {\"name\": \"...\", \"reason\": \"...\", \"ignored\": [...], \"adjusted\": [...], \"unreadable\": [...], \"style\": {...}}.",
        callback: safe(async (args, value) => {
            const stChar = api.resolveTarget(args.for);
            const { parts, strength, model } = args;
            return JSON.stringify(await api.suggest(stChar, { request: value, parts, strength, model, apply: String(args.apply).toLowerCase() === "true" }));
        }),
    }));
}
