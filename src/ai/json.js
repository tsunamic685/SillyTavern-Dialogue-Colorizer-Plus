/**
 * Closes anything that's still open, as replies can be cut off.
 *
 * @param {string} text
 */
function closeOpen(text) {
    /** @type {string[]} */
    const open = [];
    let inString = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (inString) {
            if (char === "\\") {
                i++;
            }
            else if (char === "\"") {
                inString = false;
            }
        }
        else if (char === "\"") {
            inString = true;
        }
        else if (char === "{" || char === "[") {
            open.push(char === "{" ? "}" : "]");
        }
        else if (char === "}" || char === "]") {
            open.pop();
        }
    }
    const closed = text + (inString ? "\"" : "");
    // A key or value that was cut off can't be completed, so leave it out.
    return closed.replace(/,?\s*("[^"]*"\s*:?\s*|[\w.+-]+)?$/, match => /^\s*[,:]?\s*("[^"]*"\s*:|"[^"]*"|[\w.+-]+)?\s*$/.test(match) && open.length > 0 && /:\s*$|,\s*$/.test(match) ? "" : match)
        + open.reverse().join("");
}

/**
 * Fixes mistakes that models commonly make.
 *
 * @param {string} text
 */
function repair(text) {
    let fixed = text
        .replace(/[“”]/g, "\"")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/,\s*\/\/[^\n"]*$/gm, ",");
    if (!fixed.includes("\"")) {
        fixed = fixed.replaceAll("'", "\"");
    }
    return fixed
        .replace(/([{,]\s*)([A-Za-z_]\w*)(\s*:)/g, "$1\"$2\"$3")
        .replace(/:\s*True\b/g, ": true").replace(/:\s*False\b/g, ": false").replace(/:\s*None\b/g, ": null")
        .replace(/,(\s*[}\]])/g, "$1");
}

/**
 * @param {string} text
 * @returns {Record<string, any>?}
 */
function tryParse(text) {
    for (const candidate of [text, repair(text), repair(closeOpen(text)), repair(closeOpen(repair(text)))]) {
        try {
            const value = JSON.parse(candidate);
            if (value !== null && typeof value === "object" && !Array.isArray(value)) {
                return value;
            }
        }
        catch {
            // Try the next one.
        }
    }
    return null;
}

/** Models that are told not to think sometimes put their answer in the tag. Actual thinking starts with words. */
const ANSWER_IN_THINKING = /^\s*<think(?:ing)?>\s*(?:```(?:json)?\s*)?\{/i;

/**
 * Whether a reply ended while the model was still thinking.
 *
 * @param {string} reply
 */
export function isUnfinishedThinking(reply) {
    const text = String(reply ?? "");
    const start = text.toLowerCase().lastIndexOf("<think");
    return start !== -1 && !/<\/think(?:ing)?>/i.test(text.slice(start)) && !ANSWER_IN_THINKING.test(text);
}

/**
 * Finds the JSON object in an AI's reply, also if there's other text around it, or it isn't quite valid.
 *
 * @param {string} reply
 * @returns {Record<string, any>?}
 */
export function extractJson(reply) {
    const raw = String(reply ?? "");
    const text = raw
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, "")
        // Some templates start the thinking for the model, so only its end is in the reply.
        .replace(/^[\s\S]*<\/think(?:ing)?>/i, "")
        // What's in unfinished thinking isn't an answer.
        .replace(/<think(?:ing)?>[\s\S]*$/i, "");

    return findObject(text) ?? (ANSWER_IN_THINKING.test(raw) ? findObject(raw.replace(/<\/?think(?:ing)?>/gi, "")) : null);
}

/**
 * @param {string} text
 * @returns {Record<string, any>?}
 */
function findObject(text) {
    /** @type {Record<string, any>?} */
    let best = null;
    for (let start = text.indexOf("{"); start !== -1;) {
        // The matching end, if there is one.
        let depth = 0;
        let end = -1;
        let inString = false;
        for (let i = start; i < text.length; i++) {
            const char = text[i];
            if (inString) {
                if (char === "\\") {
                    i++;
                }
                else if (char === "\"") {
                    inString = false;
                }
            }
            else if (char === "\"") {
                inString = true;
            }
            else if (char === "{") {
                depth++;
            }
            else if (char === "}" && --depth === 0) {
                end = i + 1;
                break;
            }
        }
        const value = tryParse(end === -1 ? text.slice(start) : text.slice(start, end));
        // The object with the most in it, as models sometimes repeat parts of the format first.
        if (value && Object.keys(value).length >= Object.keys(best ?? {}).length) {
            best = value;
        }
        start = end === -1 ? (value ? -1 : text.indexOf("{", start + 1)) : text.indexOf("{", end);
    }
    return best;
}
