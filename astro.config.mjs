// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://braydenmsue.github.io",
  trailingSlash: "always",
  // These pages became sections of the homepage; keep old links working.
  redirects: {
    "/projects/": "/#projects",
    "/experience/": "/#experience",
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
