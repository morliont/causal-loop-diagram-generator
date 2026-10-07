import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** `pnpm eval:report`: scores the stored eval runs; not part of `pnpm test`. */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/evals/**/*.eval.ts"],
  },
});
