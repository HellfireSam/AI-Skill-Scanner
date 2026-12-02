import type { Config } from "tailwindcss";

/**
 * Token values are mirrored in `src/app/globals.css` (`:root`), where they are
 * exposed as CSS variables for SVG, inline styles and browser surfaces.
 * Keep the two definitions in step.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#f2f4f1",
        plate: "#fbfcfa",
        panel: "#edf0ec",
        "panel-strong": "#e4e9e3",
        zebra: "#f5f7f3",
        sunk: "#e9ece8",
        ink: "#15191a",
        graphite: "#333b39",
        muted: "#59635f",
        faint: "#5d6762",
        rule: "#c9d0cb",
        "rule-strong": "#98a29c",
        measure: {
          DEFAULT: "#1f4e79",
          deep: "#143a5c",
          tint: "#e4edf2",
        },
        signal: {
          DEFAULT: "#b33a28",
          tint: "#f6e7e2",
        },
        ready: {
          DEFAULT: "#2e6b4a",
          tint: "#e4ede6",
        },
        pending: {
          DEFAULT: "#6e5010",
          tint: "#f4ecd8",
        },
        series: {
          1: "#1f4e79",
          2: "#1f6b76",
          3: "#7a4e2d",
          4: "#59635f",
        },
      },
      fontFamily: {
        sans: [
          "Schibsted Grotesk",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: ["Fragment Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      boxShadow: {
        pop: "0 10px 24px rgba(21, 25, 26, 0.14), 0 1px 2px rgba(21, 25, 26, 0.08)",
      },
      borderRadius: {
        DEFAULT: "2px",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
