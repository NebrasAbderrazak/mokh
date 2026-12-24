import { BASE } from "@/lib/base";
import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic"; // its words depend on how this copy is run

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "El Mokh",
    short_name: "El Mokh",
    description: process.env.MOKH_OPEN === "1" ? "Tell Mokh what you spend, owe and need to remember. He keeps it." : "Your own brain. Your data, your AI, your server.",
    // No trailing slash: Next serves the app root as /app.
    id: BASE,
    start_url: BASE,
    scope: BASE,
    display: "standalone",
    // Android: El Mokh shows up in the Share sheet; shared text lands in the Home box. (iPhone web apps can't do this.)
    share_target: { action: `${BASE}/share`, method: "GET", params: { title: "title", text: "text", url: "url" } },
    background_color: "#0b0b0b",
    theme_color: "#0b0b0b",
    icons: [
      { src: `${BASE}/brand/icon-192.png`, sizes: "192x192", type: "image/png" },
      { src: `${BASE}/brand/icon-512.png`, sizes: "512x512", type: "image/png" },
      { src: `${BASE}/brand/maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
