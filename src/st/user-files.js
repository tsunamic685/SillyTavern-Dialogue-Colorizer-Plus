import { getContext } from "./host.js";

const FOLDER = "/user/files/";

/** Files that probably exist. @type {Set<string>} */
const known = new Set();

/**
 * @param {string} endpoint
 * @param {any} body
 */
async function post(endpoint, body) {
    const response = await fetch(`/api/files/${endpoint}`, { method: "POST", headers: getContext().getRequestHeaders(), body: JSON.stringify(body) });
    if (!response.ok && response.status !== 404) {
        throw new Error(`SillyTavern's server answered with ${response.status} (${response.statusText}).`);
    }
    return response;
}

/** @param {string} text */
function toBase64(text) {
    let binary = "";
    for (const byte of new TextEncoder().encode(text)) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary);
}

/**
 * Files in SillyTavern's user data, so they're the same on every device.
 *
 * @type {import("../settings/revisions.js").RevisionFiles}
 */
export const userFiles = {
    async read(name) {
        // Browsers log an error for files that don't exist.
        if (!known.has(name)) {
            const exists = await post("verify", { urls: [`${FOLDER}${name}`] });
            if (exists.ok && (await exists.json())[`${FOLDER}${name}`] === false) {
                return null;
            }
        }
        const response = await fetch(`${FOLDER}${name}`, { cache: "no-store" });
        if (response.status === 404) {
            return null;
        }
        // Anything else mustn't look like there are no revisions, or they'd be overwritten.
        if (!response.ok) {
            throw new Error(`SillyTavern's server answered with ${response.status} (${response.statusText}).`);
        }
        known.add(name);
        return response.text();
    },
    async write(name, text) {
        const response = await post("upload", { name, data: toBase64(text) });
        if (!response.ok) {
            throw new Error("This version of SillyTavern can't store files.");
        }
        known.add(name);
    },
    async remove(name) {
        known.delete(name);
        await post("delete", { path: `${FOLDER}${name}` });
    },
    async findExisting(names) {
        const response = await post("verify", { urls: names.map(name => `${FOLDER}${name}`) });
        const found = response.ok ? await response.json() : {};
        return new Set(names.filter(name => found[`${FOLDER}${name}`]));
    },
};
