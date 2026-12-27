import { vitePluginPixivn } from "@drincs/pixi-vn/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [react(), vitePluginPixivn({ testing: true })],
    build: { target: "es2022" },
    resolve: {
        alias: {
            // before "@drincs/rpgoria", that would match it too
            "@drincs/rpgoria/tiled": resolve(__dirname, "../src/tiled/index.ts"),
            "@drincs/rpgoria": resolve(__dirname, "../src/index.ts"),
            // needed for the library's internal "@/" imports (e.g. "@/functions/...")
            "@": resolve(__dirname, "../src"),
        },
        // The library and the game must use the same registries.
        dedupe: ["@drincs/pixi-vn", "@drincs/nqtr"],
    },
});
