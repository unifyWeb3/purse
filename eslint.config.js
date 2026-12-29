// Flat ESLint config: packages/client, scripts and apps/web (src + server).
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/target/**",
      "contracts/**",
      "packages/client/src/generated/**",
      "packages/client/src/generated-clasp/**",
      "apps/web/public/**",
      "apps/web/api/**",
      "design/**",
      "docs/**",
      "evidence/**",
      "notes/**",
      "ops/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs", "packages/client/**/*.ts", "apps/web/server/**/*.ts", "apps/web/api/**/*.ts", "apps/web/server.mjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
  {
    // Purse's own words use commas, colons and full stops.
    files: ["apps/web/src/**/*.{ts,tsx}", "apps/web/server/**/*.ts"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "Literal[value=/\\u2014/]", message: "No long dash in the app's text." },
        { selector: "TemplateElement[value.raw=/\\u2014/]", message: "No long dash in the app's text." },
        { selector: "JSXText[value=/\\u2014/]", message: "No long dash in the app's text." },
      ],
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      // The client facade deliberately bridges loosely typed generated bindings.
      "@typescript-eslint/no-explicit-any": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
);
