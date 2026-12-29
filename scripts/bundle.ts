import { build } from "esbuild";

/**
 * Packs the server into a few plain JavaScript files. On a small server this
 * starts several times faster than loading hundreds of separate files.
 */
await build({
  entryPoints: {
    start: "scripts/start.ts",
    worker: "apps/worker/src/index.ts",
  },
  outdir: "dist",
  bundle: true,
  minify: true,
  keepNames: true, // Error names appear in logs.
  platform: "node",
  target: "node24",
  format: "esm",
  external: ["sharp"], // Contains native code, which can't be bundled.
  // Some dependencies still use require(), which ES modules don't have.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
