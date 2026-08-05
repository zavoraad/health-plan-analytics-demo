/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // FWA Shield palette (sampled from the reference app)
        ink: "#1A2035", // headings, primary text
        muted: "#5A6474", // labels, secondary text
        canvas: "#F4F6F9", // page background
        rail: {
          from: "#0D1B2A", // sidebar gradient top
          to: "#1A2A4A", // sidebar gradient bottom
          accent: "#4FC3F7", // active nav / focus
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
        sans: ["Inter", "Roboto", "Helvetica", "Arial", "sans-serif"],
        mono: ["DM Mono", "ui-monospace", "monospace"],
      },
      borderRadius: {
        card: "16px",
      },
    },
  },
  plugins: [],
};
