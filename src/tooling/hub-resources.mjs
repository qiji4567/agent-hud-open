import { copyFileSync, mkdirSync, realpathSync, chmodSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The desktop extension uses stdio only. Keep Node and its license with the worker.
export function installHub(output, platform, arch) {
  if (
    platform !== process.platform ||
    arch !== process.arch ||
    Number(process.versions.node.split(".")[0]) < 24
  )
    throw Error("Agent Hub requires a native build with Node 24 or newer");
  const destination = join(output, "hub");
  mkdirSync(destination, { recursive: true });
  const node = realpathSync(process.execPath);
  const binary = join(
    destination,
    platform === "win32" || platform === "windows" ? "node.exe" : "node",
  );
  copyFileSync(node, binary);
  chmodSync(binary, 0o755);
  copyFileSync(
    process.env.NODE_LICENSE_PATH ||
      resolve(dirname(node), platform === "win32" ? "LICENSE" : "../LICENSE"),
    join(destination, "NODE-LICENSE"),
  );
  for (const name of ["flow.mjs", "store.mjs", "native.mjs", "director.mjs"])
    copyFileSync(
      fileURLToPath(new URL("../apps/desktop/hub/" + name, import.meta.url)),
      join(destination, name),
    );
}
