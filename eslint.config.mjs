import js from "@eslint/js";
import json from "@eslint/json";
import globals from "globals";

export default [
  { ignores: ["package-lock.json"] },
  {
    files: ["**/*.{js,mjs}"],
    rules: {
      ...js.configs.recommended.rules,
      "no-eval": "error",
      "no-new-func": "error"
    }
  },
  {
    files: ["docs/**/*.{js,mjs}"],
    languageOptions: { globals: globals.browser }
  },
  {
    files: ["scripts/*.mjs", "tests/*.mjs"],
    languageOptions: { globals: globals.node }
  },
  {
    files: ["**/*.json"],
    plugins: { json },
    language: "json/json",
    rules: json.configs.recommended.rules
  }
];
