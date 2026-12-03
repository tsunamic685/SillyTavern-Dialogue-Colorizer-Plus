import { getContext, power_user } from "./host.js";

/**
 * @readonly
 */
export const CharacterType = {
    CHARACTER: "character",
    PERSONA: "persona",
    SYSTEM: "system"
};

const PRIVATE_CTOR_KEY = Symbol();
const SYSTEM_AVATAR_PATH = "img/five.png";
const AVATAR_PATHS = {
    [CharacterType.CHARACTER]: {
        thumbnail: (name) => `/thumbnail?type=avatar&file=${name}`,
        full: (name) => `/characters/${name}`,
    },
    [CharacterType.PERSONA]: {
        thumbnail: (name) => `/User Avatars/${name}`,
        full: (name) => `/User Avatars/${name}`,
    },
    [CharacterType.SYSTEM]: {
        thumbnail: () => SYSTEM_AVATAR_PATH,
        full: () => SYSTEM_AVATAR_PATH,
    },
};

/**
 * Represents a SillyTavern character, which can be a character, user persona or the system.
 * Provides a consistent way to get avatar images for any characer type.
 */
export class STCharacter {
    /** @readonly */
    static #systemChar = new STCharacter(PRIVATE_CTOR_KEY, CharacterType.SYSTEM, SYSTEM_AVATAR_PATH);
    
    #charType;
    #avatarName;

    /**
     * Private constructor; use the {@link STCharacter}.from[...] factory methods instead.
     * 
     * @param {symbol} ctorKey 
     * @param {CharacterType} charType 
     * @param {string} avatarName 
     */
    constructor(ctorKey, charType, avatarName) {
        if (ctorKey !== PRIVATE_CTOR_KEY) {
            throw new TypeError("Cannot call private constructor on STCharacter.");
        }

        this.#charType = charType;
        this.#avatarName = avatarName;
    }

    /** Gets the character type. */
    get type() {
        return this.#charType;
    }

    /** Gets the character's avatar file name. */
    get avatarName() {
        return this.#avatarName;
    }

    /** Gets the image file path of the character's avatar. */
    get avatarImageFilePath() {
        return AVATAR_PATHS[this.#charType].full(encodeURIComponent(this.#avatarName));
    }
    
    /** Gets the thumbnail image file path of the character's avatar. */
    get avatarImageThumbnailFilePath() {
        return AVATAR_PATHS[this.#charType].thumbnail(encodeURIComponent(this.#avatarName));
    }

    /** Gets a unique string identifier with the character's type and avatar name. */
    get uid() {
        return `${this.#charType}|${this.#avatarName}`;
    }

    /** Creates and returns a new image element of the character's avatar. */
    getAvatarImage() {
        return this.#getAvatar(false);
    }

    /** Creates and returns a new image element of the character's thumbnail avatar. */
    getAvatarImageThumbnail() {
        return this.#getAvatar(true);
    }

    /**
     * 
     * @param {boolean} thumbnail 
     */
    #getAvatar(thumbnail) {
        const avatarSrc = thumbnail
            ? this.avatarImageThumbnailFilePath
            : this.avatarImageFilePath;

        const avatarImage = new Image();
        avatarImage.src = avatarSrc;
        return avatarImage;
    }

    /** 
     * Gets the character representing the system. 
     * @readonly
     * */
    static get System() {
        return this.#systemChar;
    }

    /**
     * Creates a new character of the specified type with the given avatar file name.
     * 
     * @param {CharacterType} charType The character type.
     * @param {string} avatarFileName The avatar file name. This must be the name alone and not a path.
     * @returns {STCharacter}
     */
    static fromAvatar(charType, avatarFileName) {
        validateAvatarName(charType, avatarFileName);
        return new STCharacter(PRIVATE_CTOR_KEY, charType, avatarFileName);
    }

    /**
     * Same as {@linkcode STCharacter.fromAvatar()}, but returns `null` instead of throwing
     * when the avatar can't be found (e.g. a deleted character or persona).
     *
     * @param {CharacterType} charType The character type.
     * @param {string} avatarFileName The avatar file name.
     * @returns {STCharacter?}
     */
    static tryFromAvatar(charType, avatarFileName) {
        if (!avatarFileName) {
            return null;
        }
        try {
            return STCharacter.fromAvatar(charType, avatarFileName);
        }
        catch {
            return null;
        }
    }
}

/**
 * 
 * @param {CharacterType} charType 
 * @param {string} avatarFileName 
 */
function validateAvatarName(charType, avatarFileName) {
    switch (charType) {
        case CharacterType.CHARACTER: {
            if (!getContext().characters.find(char => char.avatar === avatarFileName)) {
                throw new Error(`Couldn't find '${avatarFileName}' in character list; is the character list initialized?`)
            }
            break;
        }
        case CharacterType.PERSONA: {
            if (!Object.hasOwn(power_user.personas ?? {}, avatarFileName)) {
                throw new Error(`Couldn't find '${avatarFileName}' in persona list.`)
            }
            break;
        }
        case CharacterType.SYSTEM: {
            if (avatarFileName !== SYSTEM_AVATAR_PATH) {
                throw new Error(`Invalid system character avatar name '${avatarFileName}'; expected '${SYSTEM_AVATAR_PATH}'.`);
            }
            break;
        }
        default: {
            throw new Error(`Invalid character type '${charType}'.`);
        }
    }
}
