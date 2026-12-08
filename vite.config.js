import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  plugins: [preact()],
  // Nombre del repositorio en GitHub Pages
  base: "/gameboy-collection-tracker/",
  build: { outDir: "dist", sourcemap: false },
});
