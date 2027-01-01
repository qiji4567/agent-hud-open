import { defineConfig } from "vite";
import { agentHudVite } from "@agent-hud/vite-config";

export default defineConfig({
  ...agentHudVite(),
  build: { rollupOptions: { input: ["index.html", "hub.html"] } },
});
