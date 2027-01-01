import { defineConfig } from "vite";
// All /api calls are forwarded to the Node backend, so no CORS or URL setup is needed in development.
export default defineConfig({
  server: { port: 5173, open: true, proxy: { "/api": { target: process.env.VITE_BACKEND || "http://localhost:5000", changeOrigin: true } } },
});
