import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    // Allow the v0 preview sandbox hosts (and any host) so the dev server
    // doesn't reject requests from the proxied preview URL.
    allowedHosts: true,
  },
});
