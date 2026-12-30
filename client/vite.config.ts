import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-motion": ["framer-motion"],
          "vendor-socket": ["socket.io-client"],
          "vendor-icons": ["lucide-react"],
          "vendor-livekit": ["livekit-client"],
          "vendor-twemoji": ["@twemoji/api"],
          "vendor-geo": ["d3-geo", "topojson-client"],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/guess": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/reports": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/maps/countries": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/socket.io": {
        target: "http://localhost:3001",
        ws: true,
      },
    },
  },
});
