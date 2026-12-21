import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Only public, build-time values are exposed to the browser (VITE_ prefix).
// Server secrets (CHANNELS_API_KEY, DEMO_ORGANIZER_SECRET) are never read here.
export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "server/**/*.test.ts"],
  },
});
