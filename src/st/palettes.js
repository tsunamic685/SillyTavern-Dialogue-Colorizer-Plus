import "../lib/Vibrant.min.js";
import { ExColor } from "../lib/ExColor.js";
import { makeBetterContrast } from "../style/colors.js";
import { createFallbackPalette } from "../style/resolve.js";

/**
 * @typedef {import("./STCharacter.js").STCharacter} STCharacter
 * @typedef {import("../style/resolve.js").AvatarPalette} AvatarPalette
 */

/** @type {VibrantConstructor} */
const Vibrant = window["Vibrant"];

/** @type {Map<string, Promise<AvatarPalette>>} */
const cache = new Map();

/**
 * Gets (and caches) the colors of a character's avatar.
 * The *promise* is cached so concurrent updates don't analyze the same avatar several times.
 *
 * @param {STCharacter} stChar
 * @returns {Promise<AvatarPalette>}
 */
export function getAvatarPalette(stChar) {
    let palette = cache.get(stChar.uid);
    if (!palette) {
        palette = analyzeAvatar(stChar).catch(error => {
            // Don't cache failures (e.g. avatar not uploaded yet); try again on the next update.
            cache.delete(stChar.uid);
            console.warn(`[XDC] Couldn't extract colors from the avatar of '${stChar.uid}', using the default color.`, error);
            return createFallbackPalette();
        });
        cache.set(stChar.uid, palette);
    }
    return palette;
}

/**
 * Call when an avatar image may have been replaced.
 *
 * @param {string} uid
 */
export function forgetAvatarPalette(uid) {
    cache.delete(uid);
}

/**
 * @param {STCharacter} stChar
 * @returns {Promise<AvatarPalette>}
 */
async function analyzeAvatar(stChar) {
    const image = stChar.getAvatarImageThumbnail();
    await image.decode();
    const swatches = new Vibrant(image, 96, 6).swatches();

    const primarySwatch = swatches.Vibrant ?? swatches.Muted;
    const fallback = createFallbackPalette();
    const primary = primarySwatch ? ExColor.fromRgb(makeBetterContrast(primarySwatch.getRgb())) : fallback.primary;

    /** @type {ExColor[]} */
    const secondaries = [];
    const seen = new Set([primary.toHex()]);
    for (const key of /** @type {const} */ (["LightVibrant", "DarkVibrant", "Muted", "LightMuted", "DarkMuted", "Vibrant"])) {
        const swatch = swatches[key];
        if (!swatch || swatch === primarySwatch) {
            continue;
        }
        const candidate = ExColor.fromRgb(makeBetterContrast(swatch.getRgb()));
        if (!seen.has(candidate.toHex())) {
            seen.add(candidate.toHex());
            secondaries.push(candidate);
        }
    }
    return { primary, secondaries };
}
