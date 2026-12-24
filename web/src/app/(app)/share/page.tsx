import { redirect } from "next/navigation";

/** Android Share sheet lands here (manifest share_target): put the shared text in the Home box. */
export default async function Share({ searchParams }: { searchParams: Promise<{ title?: string; text?: string; url?: string }> }) {
  const p = await searchParams;
  const line = [p.title, p.text, p.url].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 1500);
  redirect(line ? `/?say=${encodeURIComponent(line)}` : "/");
}
