import { defineConfig, type Options } from "tsup";

const options: Options = {
    target: "es2020",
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
};

// Two separate builds, so that each entry has its types in a single file: Scrolloria includes them in
// its own package, and tsup can't follow the files shared by more entries.
export default defineConfig([
    { ...options, entry: { index: "src/index.ts" } },
    { ...options, entry: { tiled: "src/tiled/index.ts" } },
]);
