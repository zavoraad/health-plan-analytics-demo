/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Databricks brand palette (app chrome + analytics views)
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

        // FWA tab tokens (Fraud, Waste & Abuse dashboard + SIU workbench)
        ink: "#1A2035", // headings, primary text
        muted: "#5A6474", // labels, secondary text
        canvas: "#F4F6F9", // inset panels / table stripes
        rail: {
          from: "#0D1B2A",
          to: "#1A2A4A",
          accent: "#4FC3F7", // focus / active accents
        },
        risk: {
          high: "#C62828",
          med: "#E65100",
          low: "#2E7D32",
        },
        brand: {
          blue: "#1565C0",
          teal: "#00838F",
          purple: "#6A1B9A",
        },
      },
      fontFamily: {
        sans: ["DM Sans", "system-ui", "sans-serif"],
        mono: ["DM Mono", "monospace"],
      },
      borderRadius: {
        card: "16px",
      },
    },
  },
  plugins: [],
};
