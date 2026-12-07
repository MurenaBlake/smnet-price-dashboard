import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Spring Boot backend is retired (archived 12 Nov 2026); the screens run inside WordPress.
// The /api proxy below is only for the old standalone mode (npm run dev) and needs that backend.
// npm run build:wp (mode "wp") builds the same screens into the WordPress plugin:
// ../../smnet-wp-local/plugins/smnet-price-monitor/app/assets/app.js + app.css (fixed names,
// the plugin loads them; other files, e.g. fonts, keep a hash in their name).
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8080" },
  },
  ...(mode === "wp" && {
    base: "./",
    build: {
      outDir: "../../smnet-wp-local/plugins/smnet-price-monitor/app",
      emptyOutDir: true,
      rollupOptions: {
        input: "src/main.jsx",
        output: {
          entryFileNames: "assets/app.js",
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: (a) => (a.name && a.name.endsWith(".css") ? "assets/app.css" : "assets/[name]-[hash][extname]"),
        },
      },
    },
  }),
}));
