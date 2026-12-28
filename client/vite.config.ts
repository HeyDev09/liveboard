import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API and the WebSocket go to the Node server on port 4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:4000",
      "/socket.io": { target: "http://localhost:4000", ws: true },
    },
  },
});
