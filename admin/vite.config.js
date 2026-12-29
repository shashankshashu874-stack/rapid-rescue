import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite config: serve on port 3001 and proxy /api to the backend.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001,
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
});
