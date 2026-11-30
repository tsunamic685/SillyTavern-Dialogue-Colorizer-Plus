import { extension_settings } from "../../../extensions.js";
import { ByRef } from "./ByRef.js";

/** @template TSettings */
export class STExtensionSettingsWrapper {
    #settings;

    /**
     * 
     * @param {TSettings} settings
     */
    constructor(settings) {
        if (settings === null || settings === undefined) {
            throw new Error("Settings object is null or undefined; pass in a valid settings object.");
        }

        this.#settings = settings;
    }

    get settings() {
        return this.#settings;
    }

    /**
     * Gets the value of the specified key.
     * 
     * @param {keyof TSettings} key 
     * @returns {TSettings[keyof TSettings]}
     */
    get(key) {
        return this.#settings[key];
    }

    /**
     * Sets a setting to the specified value.
     * 
     * @param {keyof TSettings} key
     * @param {TSettings[keyof TSettings]} value
     */
    set(key, value) {
        this.#settings[key] = value;
    }

    /**
     * Deletes the specified setting.
     * 
     * @param {keyof TSettings} key
     */
    delete(key) {
        delete this.#settings[key];
    }

    /**
     * Create a new settings wrapper by using a {@linkcode ByRef} to initialize the wrapped settings object.
     * 
     * @template TSettings
     * @param {ByRef<TSettings>} refSettings A reference passed-by-reference to a settings object.
     * @param {TSettings=} defaultSettings A default settings object to initialize the passed settings with, if necessary.
     */
    static safeWrap(refSettings, defaultSettings) {
        if (!(refSettings instanceof ByRef)) {
            throw new TypeError("STExtensionSettingsWrapper.safeWrap() requires a ByRef.");
        }

        const savedSettings = refSettings.ref;
        refSettings.ref = Object.assign({}, defaultSettings ?? {}, savedSettings);
        return new this(refSettings.ref);
    }

    /**
     * Wraps the extension settings object for the specified extension.
     * 
     * @template TSettings
     * @param {string} extensionName The name of the extension to wrap the settings of.
     * @param {TSettings=} defaultSettings A default settings object to initialize the extension's settings with, if necessary.
     */
    static wrapSettingsForExtension(extensionName, defaultSettings) {
        /** @type {extension_settings[extensionName]} */
        const byRefSettings = ByRef.createKeyAccessor(extension_settings, extensionName);
        return this.safeWrap(byRefSettings, defaultSettings);
    }
}

/**
 * @param {any} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Recursively fills in any keys missing from `target` with (cloned) values from `defaults`.
 * Existing values in `target` are never overwritten. Mutates and returns `target`.
 *
 * @param {Record<string, any>} target
 * @param {Record<string, any>} defaults
 */
function fillMissingDefaults(target, defaults) {
    for (const [key, defaultValue] of Object.entries(defaults)) {
        if (!(key in target) || target[key] === undefined) {
            target[key] = structuredClone(defaultValue);
        }
        else if (isPlainObject(defaultValue) && isPlainObject(target[key])) {
            fillMissingDefaults(target[key], defaultValue);
        }
    }
    return target;
}

/**
 * Ensures the settings dictionary for the specified extension is initialized and then returns it.
 * Missing keys (including keys of nested objects added in newer versions) are filled from `defaultSettings`.
 * 
 * @template TSettings
 * @param {string} extensionName 
 * @param {TSettings=} defaultSettings 
 * @returns {TSettings}
 */
export function initializeSettings(extensionName, defaultSettings) {
    const savedSettings = isPlainObject(extension_settings[extensionName]) ? extension_settings[extensionName] : {};
    extension_settings[extensionName] = fillMissingDefaults(savedSettings, defaultSettings ?? {});
    return extension_settings[extensionName];
}
