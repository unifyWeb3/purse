import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import { licenseNotices, packageDir } from "./licenses.mjs";

/** Publish licence texts for everything in the site, and stop the build on a licence we can't ship. */
const siteLicenses: Plugin = {
  name: "site-licenses",
  apply: "build",
  generateBundle(_options, bundle) {
    const dirs = new Set<string>();
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== "chunk") continue;
      for (const [id, module] of Object.entries(chunk.modules)) {
        const dir = packageDir(id);
        if (dir && module.renderedLength > 0) dirs.add(dir);
      }
    }
    this.emitFile({ type: "asset", fileName: "licenses.txt", source: licenseNotices(dirs, "Third-party code included in this site.") });
  },
};

// Only public, build-time values are exposed to the browser (VITE_ prefix).
// Server secrets (CHANNELS_API_KEY, DEMO_ORGANIZER_SECRET) are never read here.
export default defineConfig({
  plugins: [react(), siteLicenses],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
  },
});
