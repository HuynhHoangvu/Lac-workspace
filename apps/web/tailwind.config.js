/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    // Design tokens (blueprint §7). Extend, do not fork per module.
    extend: {
      screens: {
        // blueprint §6 breakpoints
        sm: "640px",
        md: "768px",
        lg: "1024px",
        wide: "1152px", // tables and two-pane pages need this much room beside the menus
        xl: "1280px",
      },
      colors: {
        brand: {
          50: "#f5f5f5",
          500: "#171717",
          600: "#0a0a0a",
          700: "#000000",
        },
      },
    },
  },
  plugins: [],
};
