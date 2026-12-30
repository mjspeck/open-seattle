import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the built page works in a subfolder such as GitHub Pages.
  base: "./",
  build: { target: "es2024" },
});
