import { execFileSync } from "node:child_process";
import path from "node:path";
import { packager } from "@electron/packager";
const apps = await packager({
  dir: ".",
  name: "RelayDesktop",
  out: "dist",
  overwrite: true,
  icon: process.platform === "darwin" ? "app/Relay.icns" : undefined,
  appBundleId: "local.relay.electron",
  asar: true,
  ignore: [/^\/(tests|docs|dist|\.github)(\/|$)/, /^\/package\.mjs$/],
});
console.log("Packaged", apps);

// The packager replaces the upstream resources. Refresh the local signature.
if (process.platform === "darwin") {
  for (const folder of apps) {
    const bundle = path.join(folder, "RelayDesktop.app");
    execFileSync(
      "/usr/bin/codesign",
      ["--force", "--deep", "--sign", "-", bundle],
      { stdio: "inherit" },
    );
    execFileSync(
      "/usr/bin/codesign",
      ["--verify", "--deep", "--strict", bundle],
      { stdio: "inherit" },
    );
  }
}
