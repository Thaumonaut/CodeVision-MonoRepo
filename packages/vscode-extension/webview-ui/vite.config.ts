import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        // Single bundle — no dynamic imports from external CDN, CSP-compatible
        manualChunks: undefined,
        entryFileNames: "assets/index.js",
        chunkFileNames: "assets/index.js",
        assetFileNames: "assets/index.[ext]",
      },
    },
    // Inline small assets to avoid CSP issues with external URIs
    assetsInlineLimit: 4096,
  },
});
