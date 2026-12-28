import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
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
    const font = fs.readFileSync(new URL("./src/fonts/OFL.txt", import.meta.url), "utf8");
    const notices = `${licenseNotices(dirs, "Third-party code included in this site.")}\nThe typefaces, Public Sans and Bodoni Moda:\n\n${font}`;
    this.emitFile({ type: "asset", fileName: "licenses.txt", source: notices });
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
    // Some tests try thousands of lists or amounts, which a busy laptop needs time for.
    testTimeout: 30_000,
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
  },
});
