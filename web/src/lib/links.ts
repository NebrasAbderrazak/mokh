/** A page Mokh found on the internet and used for his answer. */
export type WebLink = { title: string; url: string };

const MARK = "\n\nLinks:\n";
/** Links are kept inside the message text, so they are still there when the conversation is opened again. */
export const packLinks = (text: string, links: WebLink[]) => (links.length ? text + MARK + links.map((l) => `${l.title.replace(/\s+/g, " ").trim()} — ${l.url}`).join("\n") : text);
export function unpackLinks(full: string): { text: string; links: WebLink[] } {
  const at = full.lastIndexOf(MARK);
  if (at < 0) return { text: full, links: [] };
  const links = full.slice(at + MARK.length).split("\n").flatMap((line) => {
    const m = /^(.*) — (https?:\/\/\S+)$/.exec(line);
    return m ? [{ title: m[1], url: m[2] }] : [];
  });
  return links.length ? { text: full.slice(0, at), links } : { text: full, links: [] };
}
export const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
