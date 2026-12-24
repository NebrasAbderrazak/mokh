/** The app is served under /app (the landing page owns /). A preview build sets its own path. next.config.ts reads the same setting. */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "/app";
