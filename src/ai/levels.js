/**
 * How smart a model is, as chosen by the user. Smarter models get more freedom and less advice.
 *
 * @typedef {object} ModelLevel
 * @property {string} label
 * @property {string} description
 * @property {boolean} simple Only describe the most useful options, and suggest colors.
 * @property {number} cardLength Longest each field of the card can be; 0 = no limit.
 * @property {boolean} structured Whether structured output is used by default.
 * @property {boolean} correctsColors Whether hard-to-read colors are corrected by default, instead of pointed out.
 */

/** @type {Record<string, ModelLevel>} */
export const MODEL_LEVELS = {
    small: {
        label: "Small", description: "For models that run on a normal computer. Fewer choices, with suggested colors and an example.",
        simple: true, cardLength: 1200, structured: true, correctsColors: true,
    },
    capable: {
        label: "Capable", description: "For medium and large models. Everything in the editor, with some advice.",
        simple: false, cardLength: 2000, structured: false, correctsColors: true,
    },
    frontier: {
        label: "Frontier", description: "For the strongest models. Everything in the editor and the complete card, without advice.",
        simple: false, cardLength: 0, structured: false, correctsColors: false,
    },
};

export const DEFAULT_LEVEL = "capable";

/** Whether hard-to-read colors are corrected. */
export const READABLE_MODES = /** @type {Record<string, string>} */ ({
    auto: "Depends on the level", on: "Correct them", off: "Point them out",
});

/**
 * Structured output helps small models most. Smarter ones keep to the format anyway, and the schema costs more than the
 * prompt with some providers.
 */
export const STRUCTURED_MODES = /** @type {Record<string, string>} */ ({
    auto: "For small models", on: "Always", off: "Never",
});

/**
 * @param {{ level: string, readable: string }} model
 * @returns {boolean}
 */
export const correctsColors = ({ level, readable }) => readable === "auto" ? MODEL_LEVELS[level].correctsColors : readable === "on";
