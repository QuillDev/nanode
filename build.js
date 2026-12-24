import { resolve } from "node:path";
import { hash } from "node:crypto";
import { origin } from "./origin.mjs";
origin();
const model = await Bun.file("model.vrm").bytes();
const notices = await Promise.all(
  ["THREE", "three-vrm", "windows"].map((name) => Bun.file(`app/vendor/${name}-LICENSE.txt`).text()),
);
const result = await Bun.build({
  define: {
    MODEL_SHA256: JSON.stringify(hash("sha256", model)),
    MODEL_SIZE: String(model.length),
  },
  banner: `/*!\n${notices.join("\n")}*/`,
  entrypoints: ["app/worker.js"],
  outdir: "target/web",
  target: "browser",
  format: "iife",
  minify: true,
  plugins: [
    {
      name: "local-three",
      setup(build) {
        build.onResolve({ filter: /^three$/ }, () => ({ path: resolve("app/vendor/three.module.js") }));
      },
    },
  ],
});
if (!result.success) throw new AggregateError(result.logs, "bundle failed");
