/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Databricks brand palette
        lava: {
          DEFAULT: "#FF3621",
          600: "#FF3621",
          700: "#D9300F",
        },
        navy: {
          900: "#0B2026",
          800: "#13313A",
          700: "#1B4049",
        },
        oat: {
          light: "#F9F7F4",
          medium: "#EEEDE9",
        },
        // Supporting data-viz palette
        teal: "#0E7C86",
        amber: "#F2A93B",
        green: "#1CA876",
        slate: "#5A7682",
      },
      fontFamily: {
        sans: ["DM Sans", "system-ui", "sans-serif"],
        mono: ["DM Mono", "monospace"],
      },
    },
  },
  plugins: [],
};
