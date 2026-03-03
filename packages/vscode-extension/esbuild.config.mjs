import * as esbuild from "esbuild";
import { execSync } from "child_process";
import { cpSync } from "fs";

const watch = process.argv.includes("--watch");

const extensionCtx = await esbuild.context({
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  sourcemap: true,
  minify: false,
});

if (watch) {
  await extensionCtx.watch();
  console.log("[CodeVision] Watching extension source...");
} else {
  await extensionCtx.rebuild();
  await extensionCtx.dispose();
  console.log("[CodeVision] Extension built.");

  // Build webview UI and copy into dist/webview/
  execSync("pnpm build", { cwd: "webview-ui", stdio: "inherit" });
  cpSync("webview-ui/dist", "dist/webview", { recursive: true });
  console.log("[CodeVision] Webview UI copied to dist/webview/");
}
