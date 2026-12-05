// Guards the release build: `tauri build` aborts when the Rust `tauri` crate
// and @tauri-apps/api differ in major/minor version. Run after `pnpm install`.
import { readFileSync } from "node:fs";

const api = JSON.parse(readFileSync("node_modules/@tauri-apps/api/package.json", "utf8")).version;

const lock = readFileSync("src-tauri/Cargo.lock", "utf8");
const crate = lock.match(/\[\[package\]\]\r?\nname = "tauri"\r?\nversion = "([^"]+)"/)?.[1];

if (!crate) {
  console.error("Could not find the tauri crate in src-tauri/Cargo.lock");
  process.exit(1);
}

const majorMinor = (v) => v.split(".").slice(0, 2).join(".");
if (majorMinor(crate) !== majorMinor(api)) {
  console.error(
    `Tauri version mismatch: tauri crate ${crate} vs @tauri-apps/api ${api}. ` +
      "Bump them together (same major.minor) or `tauri build` will fail.",
  );
  process.exit(1);
}

console.log(`Tauri versions aligned: crate ${crate}, @tauri-apps/api ${api}`);
