import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        "bg-app": "#1e1e1e",
        "bg-sidebar": "#161616",
        "bg-card": "#252525",
      },
      borderRadius: {
        pill: "9999px",
      },
      fontSize: {
        "2xs": "0.625rem",
      },
    },
  },
  plugins: [],
};

export default config;
