import { describe, expect, it } from "vitest";
import { detectLanguage } from "./CodeView";

describe("detectLanguage", () => {
  it("recognizes Dockerfile, Containerfile, and *.dockerfile names case-insensitively", () => {
    expect(detectLanguage("/app/Dockerfile", "")).toBe("dockerfile");
    expect(detectLanguage("/app/Containerfile", "")).toBe("dockerfile");
    expect(detectLanguage("/app/prod.Dockerfile", "")).toBe("dockerfile");
  });

  it("recognizes nginx configs and shell dotfiles ahead of generic extensions", () => {
    expect(detectLanguage("/etc/nginx/nginx.conf", "")).toBe("nginx");
    expect(detectLanguage("/etc/nginx/conf.d/default.conf", "")).toBe("nginx");
    expect(detectLanguage("/root/.bashrc", "")).toBe("shell");
    expect(detectLanguage("/root/.profile", "")).toBe("shell");
    expect(detectLanguage("/root/.ashrc", "")).toBe("shell");
    expect(detectLanguage("/root/.bash_profile", "")).toBe("shell");
  });

  it("maps known file extensions to CodeMirror language names", () => {
    expect(detectLanguage("/app/run.sh", "")).toBe("shell");
    expect(detectLanguage("/etc/app.conf", "")).toBe("properties");
    expect(detectLanguage("/app/config.toml", "")).toBe("toml");
    expect(detectLanguage("/app/compose.yaml", "")).toBe("yaml");
    expect(detectLanguage("/app/package.json", "")).toBe("json");
    expect(detectLanguage("/app/index.mjs", "")).toBe("javascript");
    expect(detectLanguage("/app/App.tsx", "")).toBe("typescript");
    expect(detectLanguage("/app/main.py", "")).toBe("python");
    expect(detectLanguage("/app/main.go", "")).toBe("go");
    expect(detectLanguage("/app/lib.rs", "")).toBe("rust");
    expect(detectLanguage("/app/logo.svg", "")).toBe("xml");
    expect(detectLanguage("/app/index.htm", "")).toBe("html");
    expect(detectLanguage("/app/styles.css", "")).toBe("css");
  });

  it("falls back to shebang inspection for extensionless scripts", () => {
    expect(detectLanguage("/usr/local/bin/entrypoint", "#!/bin/sh\necho hi")).toBe("shell");
    expect(detectLanguage("/usr/local/bin/entrypoint", "#!/usr/bin/env bash\nset -e")).toBe("shell");
    expect(detectLanguage("/usr/local/bin/worker", "#!/usr/bin/env python3\nimport sys")).toBe("python");
    expect(detectLanguage("/usr/local/bin/cli", "#!/usr/bin/env node\nconsole.log(1)")).toBe("javascript");
  });

  it("falls back to properties for KEY=value lines or extensionless /etc/ files, else null", () => {
    expect(detectLanguage("/app/config", "APP_PORT=8080\n")).toBe("properties");
    expect(detectLanguage("/etc/hosts", "127.0.0.1 localhost")).toBe("properties");
    expect(detectLanguage("/app/README", "Hello world")).toBeNull();
    expect(detectLanguage("/app/data.bin", "binary")).toBeNull();
  });
});
