import fs from "node:fs";
import path from "node:path";

/** Load KEY=VALUE pairs from a .env file into process.env without overriding real env vars. */
export function loadDotEnv(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  try {
    process.loadEnvFile(path.resolve(file));
    return true;
  } catch {
    return false;
  }
}
