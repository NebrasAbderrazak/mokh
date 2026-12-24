import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BASE } from "./base";

/**
 * Moves on to another screen of the app after a save. Use it instead of redirect() in server actions.
 *
 * A form sent before the page's scripts are ready is a plain browser form post, and for that one case
 * Next sends the address without the base path: "/" then opens the public landing page, not the app.
 */
export async function goTo(path: string): Promise<never> {
  const to = path.startsWith("/") && !/^\/[/\\]/.test(path) ? path : "/";
  const h = await headers();
  const plainForm = !h.get("next-action") && /^(multipart\/form-data|application\/x-www-form-urlencoded)/i.test(h.get("content-type") ?? "");
  redirect(plainForm ? (to === "/" ? BASE : BASE + to) : to);
}
