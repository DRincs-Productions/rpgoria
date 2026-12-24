import { defineConfig } from "tsup";

export default defineConfig([
    {
        target: "es2020",
        entry: {
            index: "src/index.ts",
            tiled: "src/tiled/index.ts",
        },
        format: ["cjs", "esm"],
        dts: true,
        treeshake: true,
        clean: false,
        minify: true,
        bundle: true,
        skipNodeModulesBundle: false,
        external: ["@drincs/pixi-vn", "@drincs/nqtr", "pixi.js"],
        outExtension({ format }) {
            return {
                js: format === "esm" ? ".mjs" : ".cjs",
            };
        },
    },
]);
