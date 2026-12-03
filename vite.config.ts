import { defineConfig } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import package_ from "./package.json" with { type: "json" };

// https://vite.dev/config/
export default defineConfig({
  // "/" for dev and a root domain. A GitHub Pages project site sets
  // VITE_BASE=/repo-name/ at build time.
  base: process.env.VITE_BASE ?? "/",
  define: {
    __APP_VERSION__: JSON.stringify(package_.version),
  },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
  worker: {
    format: "es",
  },
});
