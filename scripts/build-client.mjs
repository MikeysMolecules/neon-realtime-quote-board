import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("src/generated");
fs.mkdirSync(outDir, { recursive: true });

const result = await esbuild.build({
  entryPoints: [path.resolve("src/client.js")],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  write: false,
});

const code = result.outputFiles[0].text;
const moduleSrc = "export const CLIENT_BUNDLE = " + JSON.stringify(code) + ";\n";
fs.writeFileSync(path.join(outDir, "client_bundle.js"), moduleSrc, "utf8");
console.log("Built client bundle:", code.length, "bytes");
