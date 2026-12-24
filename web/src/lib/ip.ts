import "server-only";
import { headers } from "next/headers";

/** The visitor's address, for brakes on guessing. Our own proxy adds the last one; anything before it can be made up by the visitor. */
export async function visitorIp(): Promise<string> {
  return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}
