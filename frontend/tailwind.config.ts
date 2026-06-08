import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        roboto: ["var(--font-roboto)", "Roboto", "Helvetica", "Arial", "sans-serif"],
      },
      colors: {
        github: { DEFAULT: "#0f172a", light: "#64748b", muted: "#94a3b8" },
        accent: { DEFAULT: "#2563eb", hover: "#1d4ed8", soft: "#dbeafe" },
        surface: {
          DEFAULT: "#ffffff",
          subtle: "#f8fafc",
          border: "#e2e8f0",
        },
      },
      boxShadow: {
        card: "0 1px 3px 0 rgb(15 23 42 / 0.06), 0 1px 2px -1px rgb(15 23 42 / 0.06)",
        elevated: "0 10px 40px -10px rgb(15 23 42 / 0.12)",
      },
      borderRadius: {
        xl: "1rem",
        "2xl": "1.25rem",
      },
    },
  },
  plugins: [],
};
export default config;
