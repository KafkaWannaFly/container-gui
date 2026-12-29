/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.dirname(stylesDir);

/** Class names assembled at runtime, so they never appear literally in the source. */
const BUILT_AT_RUNTIME = [
  "d-A", // `d-${diff}`
  "d-D",
  "g-error", // `g-${level}`
  "g-event",
  "g-info",
  "g-warn",
  "lg-debug", // `lg-${level}`
  "lg-error",
  "lg-warn",
];

/** Classes that antd, CodeMirror and xterm put in the DOM. */
const THIRD_PARTY = /^(ant|anticon|cm|xterm)($|-)/;

function filesIn(dir: string, matches: RegExp): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => matches.test(file))
    .map((file) => file.replaceAll("\\", "/"));
}

const stylesheets = filesIn(stylesDir, /\.css$/);
const css = stylesheets
  .map((file) => readFileSync(path.join(stylesDir, file), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const classNames = new Set(
  [...css.matchAll(/[^{};]+(?=\{)/g)].flatMap(([selector]) =>
    [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1] ?? ""),
  ),
);

const appFiles = filesIn(srcDir, /(?<!\.test)\.tsx?$/).filter((file) => !file.startsWith("test/"));
const source = appFiles.map((file) => readFileSync(path.join(srcDir, file), "utf8")).join("\n");

describe("stylesheets", () => {
  it("are all imported once into a declared layer by index.css", () => {
    const index = readFileSync(path.join(stylesDir, "index.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const layerDecl = index.match(/@layer\s+([^;]+);/);
    const declaredLayers = new Set(
      (layerDecl?.[1] ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    );
    expect(declaredLayers.size).toBeGreaterThan(0);

    const statements = [...index.matchAll(/@import\s+[^;]+;/g)].map((match) => match[0]);
    const localImports: string[] = [];

    for (const statement of statements) {
      const parsed = statement.match(/^@import\s+"([^"]+)"\s+layer\((\w+)\);$/);
      expect(parsed, `Expected layered @import, got: ${statement}`).not.toBeNull();
      const target = parsed?.[1] ?? "";
      const layer = parsed?.[2] ?? "";
      expect(declaredLayers.has(layer), `Undeclared layer "${layer}" in: ${statement}`).toBe(true);
      if (target.startsWith("./")) localImports.push(target.slice(2));
    }

    expect(localImports).toHaveLength(new Set(localImports).size);
    expect(new Set(localImports)).toEqual(new Set(stylesheets.filter((file) => file !== "index.css")));
  });

  it("are only imported from main.tsx", () => {
    const offenders = appFiles.filter(
      (file) =>
        file !== "main.tsx" &&
        /^\s*import\s+["'][^"']+\.css["'];/m.test(readFileSync(path.join(srcDir, file), "utf8")),
    );

    expect(offenders).toEqual([]);
  });

  it("only style classes that the app uses", () => {
    const unused = [...classNames].filter(
      (name) =>
        !THIRD_PARTY.test(name) &&
        !BUILT_AT_RUNTIME.includes(name) &&
        !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source),
    );

    expect(unused).toEqual([]);
  });

  it("have no stale runtime class exceptions", () => {
    expect(BUILT_AT_RUNTIME.filter((name) => !classNames.has(name))).toEqual([]);
  });
});
