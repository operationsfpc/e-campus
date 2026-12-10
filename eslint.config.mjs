import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // ── Colour system guard ──────────────────────────────────────────────
      // Arbitrary-value hex classes bypass the design system. Use the
      // Tailwind palette utility or the semantic tokens (globals.css), and
      // chart/graphics constants from src/lib/chartPalette.ts.
      // Exception: external platform brand tints (LeetCode orange
      // #FFA116, Codeforces green #00EA64) that must match the source.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "Literal[value=/\\[#[0-9a-fA-F]{6}\\]/]",
          message:
            "Arbitrary hex class detected — use a Tailwind palette utility or design token (globals.css); chart tints live in src/lib/chartPalette.ts. External brand tints (FFA116/00EA64) are the only exception.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Unreferenced modules kept for reference; tsconfig already excludes them.
    "archive/**",
  ]),
]);

export default eslintConfig;
