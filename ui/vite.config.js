import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/katex/")) return "math";
          if (id.includes("/node_modules/highlight.js/")) return "syntax";
          if (id.includes("/node_modules/lucide/")) return "icons";
          if (
            id.includes("/node_modules/marked/") ||
            id.includes("/node_modules/dompurify/")
          )
            return "markdown";
        },
      },
    },
  },
});
