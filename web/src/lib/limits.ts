/** The longest message Mokh takes, typed or pasted: about 3,000 words. The AI service takes 60,000 characters in all, with the conversation and memories. */
export const MAX_LINE = 20_000;
/** Longer than this is a pasted text, not a line: shown folded, and read as a document. */
export const LONG_LINE = 600;
/** The start of a text, for lists and cards. */
export const brief = (t: string, n = 140) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);
/** The question sent along with a photo. */
export const MAX_QUESTION = 2000;
