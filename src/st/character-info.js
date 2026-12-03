import { getContext, power_user } from "./host.js";
import { CharacterType } from "./STCharacter.js";

/** @typedef {import("./STCharacter.js").STCharacter} STCharacter */

/**
 * @typedef {object} CharacterInfo
 * @property {string} name
 * @property {string} description
 * @property {string} personality
 * @property {string} scenario
 */

/**
 * Gets the card text used to describe a character or persona to the AI.
 *
 * @param {STCharacter} stChar
 * @returns {CharacterInfo}
 */
export function getCharacterInfo(stChar) {
    if (stChar.type === CharacterType.PERSONA) {
        return {
            name: power_user.personas?.[stChar.avatarName] ?? "",
            description: power_user.persona_descriptions?.[stChar.avatarName]?.description ?? "",
            personality: "",
            scenario: "",
        };
    }

    const character = getContext().characters.find(char => char.avatar === stChar.avatarName);
    return {
        name: character?.name ?? "",
        description: character?.description ?? character?.data?.description ?? "",
        personality: character?.personality ?? character?.data?.personality ?? "",
        scenario: character?.scenario ?? character?.data?.scenario ?? "",
    };
}

/**
 * @param {STCharacter} stChar
 * @returns {string} Its name, or its avatar's file name if it has none.
 */
export function getDisplayName(stChar) {
    return getCharacterInfo(stChar).name || stChar.avatarName;
}
