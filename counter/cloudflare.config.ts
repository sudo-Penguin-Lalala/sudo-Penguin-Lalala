import { defineConfig, bindings, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "nnt-profile-views",
    compatibilityDate: "2026-07-07",
    entrypoint: "./src/index.ts",
    domains: ["views.nnt25.io.vn"],
    env: {
      COUNTER: bindings.durableObject({
        worker: "nnt-profile-views",
        exportName: "ViewCounter",
      }),
    },
    exports: {
      ViewCounter: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
