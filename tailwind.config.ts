import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#0b1220",
          900: "#111a2e",
          800: "#1a2440",
          700: "#263356",
          500: "#51628c",
          400: "#7385b0",
          300: "#9aa9cc",
          200: "#c3cde4",
          100: "#e3e8f3",
          50: "#f4f6fb",
        },
        accent: {
          500: "#4f6dff",
          600: "#3d57e8",
          400: "#7b90ff",
          100: "#e6eaff",
        },
        mint: { 500: "#12b886", 100: "#dcf7ee" },
        amber: { 500: "#f2a900", 100: "#fdf0cf" },
        rose: { 500: "#e5484d", 100: "#fbe4e5" },
        violet: { 500: "#7c5cff", 100: "#ede8ff" },
      },
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "Liberation Mono",
          "monospace",
        ],
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,40,0.06), 0 1px 3px rgba(16,24,40,0.08)",
        pop: "0 12px 32px rgba(16,24,40,0.14)",
      },
    },
  },
  plugins: [],
};

export default config;
