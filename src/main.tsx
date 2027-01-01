import { attachConsole, debug, error, info, trace, warn } from "@tauri-apps/plugin-log";
import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/index.css";
import App from "./App";
import { logBoundaryError, RootErrorBoundary } from "./components/boundaries";
import { useAppearanceStore } from "./stores/appearanceStore";
import { getTheme } from "./theme/antdTheme";
import { applyThemeToDocument } from "./theme/ThemeEffects";

window.addEventListener("error", (event) => {
  logBoundaryError("window:error", event.error ?? event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  logBoundaryError("window:unhandledrejection", event.reason);
});

function forwardConsole(
  name: "log" | "debug" | "info" | "warn" | "error",
  logger: (message: string) => Promise<void>,
) {
  // attachConsole mirrors Rust log entries back into console.*; forwarding
  // those again would echo console -> Rust -> console forever. Rust prefixes
  // its formatted lines with `[YYYY-MM-DD][`, so skip them.
  const mirrored = /^\[\d{4}-\d{2}-\d{2}\]\[/;
  const original = console[name];
  console[name] = (...args: unknown[]) => {
    original(...args);
    if (typeof args[0] === "string" && mirrored.test(args[0])) return;
    void logger(args.map(String).join(" "));
  };
}

if (import.meta.env.DEV) {
  // Mirror Rust logs into devtools and forward console.* into the log file.
  void attachConsole();
  forwardConsole("log", trace);
  forwardConsole("debug", debug);
  forwardConsole("info", info);
  forwardConsole("warn", warn);
  forwardConsole("error", error);
}

// Apply the persisted theme before mounting so :root variables and data attributes
// are set before first paint, and remain available even if the initial render throws.
applyThemeToDocument(getTheme(useAppearanceStore.getState().themeId));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement, {
  onUncaughtError: (err, errorInfo) => logBoundaryError("react:uncaught", err, errorInfo),
  onRecoverableError: (err, errorInfo) => logBoundaryError("react:recoverable", err, errorInfo),
}).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>,
);
