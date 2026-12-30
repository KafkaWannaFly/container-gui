import { playwright } from "@vitest/browser-playwright";
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: "unit",
            include: ["src/**/*.test.ts", "e2e/**/*.test.ts"],
            environment: "node",
          },
        },
        {
          extends: true,
          optimizeDeps: {
            include: [
              "@ant-design/cssinjs",
              "@codemirror/language",
              "@codemirror/legacy-modes/mode/css",
              "@codemirror/legacy-modes/mode/dockerfile",
              "@codemirror/legacy-modes/mode/go",
              "@codemirror/legacy-modes/mode/javascript",
              "@codemirror/legacy-modes/mode/nginx",
              "@codemirror/legacy-modes/mode/python",
              "@codemirror/legacy-modes/mode/rust",
              "@codemirror/legacy-modes/mode/shell",
              "@codemirror/legacy-modes/mode/toml",
              "@codemirror/legacy-modes/mode/xml",
              "@tauri-apps/api/app",
              "@tauri-apps/plugin-dialog",
              "@tauri-apps/plugin-process",
              "@tauri-apps/plugin-updater",
              "@uiw/react-codemirror",
              "anser",
              "escape-carriage",
              "react-virtuoso",
              "strip-ansi",
              "zustand/react/shallow",
            ],
          },
          test: {
            name: "browser",
            include: ["src/**/*.browser.test.tsx"],
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              instances: [{ browser: "chromium" }],
            },
          },
        },
      ],
    },
  }),
);
