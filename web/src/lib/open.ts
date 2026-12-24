import "server-only";

/**
 * Two ways to run El Mokh, one app:
 *  - your own copy (default): one owner, their own AI and keys, Mokh can build features into it.
 *  - open to everyone (MOKH_OPEN=1): anyone signs up. The AI is the server's, nobody sees a key, and there is a daily limit.
 */
export const isOpen = () => process.env.MOKH_OPEN === "1";
/** Can Mokh build features here? It needs the builder on the server; an install without it sets MOKH_BUILDER=0, so he never offers. */
export const canBuild = () => !isOpen() && process.env.MOKH_BUILDER !== "0";
/** Until the first account exists, whoever opens the page could become its owner. With SETUP_CODE set they need that code. */
export const setupCode = () => process.env.SETUP_CODE?.trim() || null;
/** AI calls one person can use in a day. A message takes one or two. */
export const DAILY_CALLS = () => Math.max(1, Number(process.env.MOKH_DAILY_CALLS) || 60);
