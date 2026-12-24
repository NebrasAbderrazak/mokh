import type { NextConfig } from "next";
import path from "node:path";

const config: NextConfig = {
  // Self-contained server bundle (.next/standalone), traced from the workspace root.
  output: "standalone",
  // The landing page owns "/", the app lives under /app (a preview build sets another path). Same setting as src/lib/base.ts.
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "/app",
  outputFileTracingRoot: path.join(__dirname, ".."),
  // Mokh ships as TypeScript source from the workspace.
  transpilePackages: ["mokh"],
  // PGlite loads its own WASM and data files; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "web-push", "pg"],
  // Set when a release is built. Lets Next tell builds apart, so an old open page asks for a fresh copy instead of failing.
  deploymentId: process.env.NEXT_PUBLIC_DEPLOY_ID,
  // The builder checks the types in a step of its own just before, to need less memory. Everyone else: always checked here.
  typescript: { ignoreBuildErrors: process.env.MOKH_TYPES_CHECKED === "1" },
  poweredByHeader: false,
  devIndicators: false,
  // Keep visited screens in the phone's memory for 30s, so going back to a tab is instant.
  // Every save calls revalidatePath, which clears this cache, so numbers never go stale.
  experimental: { staleTimes: { dynamic: 30, static: 180 } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
        ],
      },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default config;
