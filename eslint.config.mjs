import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

const config = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "storage/**",
      ".cache/**",
      ".dsh/**",
      ".impeccable/**",
    ],
  },
  ...compat.extends("next/core-web-vitals"),
];

export default config;
