import type { Config } from "tailwindcss";

/**
 * The PwC-HK-inspired design tokens. Values are mirrored in `src/app/styles/tokens.css`
 * (`:root`), where they are exposed as CSS variables for SVG, inline styles and
 * browser surfaces. Keep the two definitions in step.
 *
 * Legacy names (`paper`, `plate`, `measure`, `signal`, `ready`, `series-*`) are
 * kept as aliases so surfaces not yet restructured inherit the new world rather
 * than breaking. New work uses the world names (`band`, `orange`, `hairline`…).
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#ffffff",
        plate: "#ffffff",
        band: "#f5f7f8",
        panel: "#f5f7f8",
        "panel-strong": "#edf0f2",
        zebra: "#ffffff",
        sunk: "#f5f7f8",
        ink: "#000000",
        graphite: "#2d2d2d",
        text: "#2d2d2d",
        muted: "#4c5056",
        faint: "#6b7280",
        track: "#f2f2f2",
        rule: "#dfe3e6",
        "rule-strong": "#cbd1d6",
        hairline: "#dfe3e6",
        "hairline-strong": "#cbd1d6",
        measure: {
          DEFAULT: "#fd5108",
          deep: "#c52b09",
          tint: "#fff5ed",
        },
        orange: {
          DEFAULT: "#fd5108",
          deep: "#c52b09",
          tint: "#ffe8d4",
          wash: "#fff5ed",
        },
        signal: {
          DEFAULT: "#dc2626",
          tint: "#fee2e2",
        },
        error: {
          DEFAULT: "#dc2626",
          deep: "#b32618",
        },
        ready: {
          DEFAULT: "#059669",
          text: "#047857",
          tint: "#ecfdf5",
        },
        success: {
          DEFAULT: "#059669",
          text: "#047857",
          tint: "#ecfdf5",
        },
        pending: {
          DEFAULT: "#8a4b00",
          tint: "#fff5ed",
        },
        series: {
          1: "#2d2d2d",
          2: "#fd5108",
          3: "#eb8c00",
          4: "#787e8a",
        },
      },
      fontFamily: {
        sans: ["Arimo", "Arial", "Helvetica", "sans-serif"],
        serif: ["Charis SIL", "Charter", "Georgia", "Times New Roman", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      // The role scale (#173) mirrored from the `--text-*` variables in
      // `src/app/styles/tokens.css`. New surfaces use the named role classes; these
      // utilities exist so a bespoke element can borrow one step without
      // hardcoding a size.
      fontSize: {
        "page-title": ["40px", { lineHeight: "1.14" }],
        "section-title": ["20px", { lineHeight: "1.3" }],
        "sub-title": ["16px", { lineHeight: "1.35" }],
        "row-title": ["15px", { lineHeight: "1.4" }],
        "table-header": ["15px", { lineHeight: "1.4" }],
        "table-row": ["14px", { lineHeight: "1.6" }],
        "section-sub": ["14px", { lineHeight: "1.6" }],
        body: ["15px", { lineHeight: "1.7" }],
        "field-label": ["13px", { lineHeight: "1.4" }],
        helper: ["13px", { lineHeight: "1.5" }],
        micro: ["12px", { lineHeight: "1.5" }],
        control: ["16px", { lineHeight: "1" }],
      },
      borderRadius: {
        DEFAULT: "0px",
        none: "0px",
        sm: "0px",
        md: "0px",
        lg: "0px",
        xl: "0px",
        "2xl": "0px",
        full: "0px",
      },
      boxShadow: {
        none: "none",
        pop: "none",
      },
      maxWidth: {
        site: "1280px",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.2, 0.7, 0.2, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
