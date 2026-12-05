import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/release/**", "**/out/**", "data/**", ".scratch/**"],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["packages/web/src/**"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["apps/desktop/**", "**/*.config.{js,ts}", "**/scripts/**"],
    languageOptions: { globals: globals.node },
  },
);
