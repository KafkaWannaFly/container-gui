import { getCurrentWindow } from "@tauri-apps/api/window";
import { type CSSProperties, type ReactNode, useState } from "react";
import { ErrorBoundary, type FallbackProps } from "react-error-boundary";
import { copyErrorDetails, formatErrorMessage, getErrorStack, logBoundaryError } from "./errorReporting";

const btnBase: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  height: 32,
  padding: "0 14px",
  borderRadius: 6,
  border: "1px solid var(--graphite, #23252a)",
  background: "transparent",
  color: "var(--mist, #d0d6e0)",
  fontFamily: "var(--font-ui, system-ui, -apple-system, sans-serif)",
  fontSize: 13,
  cursor: "pointer",
};

const btnPrimary: CSSProperties = {
  ...btnBase,
  border: "1px solid var(--lime, #e4f222)",
  background: "var(--lime, #e4f222)",
  color: "var(--void, #08090a)",
  fontWeight: 500,
};

function closeWindow() {
  try {
    void getCurrentWindow()
      .close()
      .catch(() => {
        window.close();
      });
  } catch {
    window.close();
  }
}

/**
 * Dependency-free fallback rendered if the app crashes above Ant Design's ConfigProvider.
 * Includes its own frameless window drag bar and Reload / Close controls.
 */
export function RootErrorFallback({ error, resetErrorBoundary }: FallbackProps) {
  const [copied, setCopied] = useState(false);
  const [stackOpen, setStackOpen] = useState(false);
  const message = formatErrorMessage(error);
  const stack = getErrorStack(error);

  const handleCopy = () => {
    void copyErrorDetails(error).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      role="alert"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        width: "100vw",
        background: "var(--void, #08090a)",
        color: "var(--mist, #d0d6e0)",
        fontFamily: "var(--font-ui, system-ui, -apple-system, sans-serif)",
        overflow: "hidden",
      }}
    >
      <header
        data-tauri-drag-region
        style={{
          height: 48,
          flex: "0 0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingLeft: 16,
          borderBottom: "1px solid var(--graphite, #23252a)",
          background: "var(--carbon, #0f1011)",
          userSelect: "none",
        }}
      >
        <span
          data-tauri-drag-region
          style={{ fontSize: 13, fontWeight: 500, color: "var(--paper, #ffffff)" }}
        >
          Container GUI
        </span>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={closeWindow}
          style={{
            width: 44,
            height: "100%",
            border: 0,
            borderLeft: "1px solid var(--graphite, #23252a)",
            background: "transparent",
            color: "var(--fog, #8a8f98)",
            fontSize: 16,
            lineHeight: 1,
            cursor: "pointer",
          }}
        >
          ×
        </button>
      </header>

      <main
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 560,
            background: "var(--carbon, #0f1011)",
            border: "1px solid var(--graphite, #23252a)",
            borderRadius: 12,
            padding: 24,
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              aria-hidden="true"
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: "var(--coral, #eb5757)",
                flex: "0 0 auto",
              }}
            />
            <h1
              style={{
                margin: 0,
                fontFamily: "var(--font-display, var(--font-ui, system-ui, -apple-system, sans-serif))",
                fontSize: 16,
                fontWeight: 600,
                color: "var(--paper, #ffffff)",
              }}
            >
              Something went wrong
            </h1>
          </div>

          <p
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: 1.5,
              color: "var(--fog, #8a8f98)",
            }}
          >
            The application hit an unexpected error and could not render. You can retry, reload the window, or
            close it.
          </p>

          <div
            className="mono"
            style={{
              padding: "10px 12px",
              borderRadius: 6,
              border: "1px solid var(--graphite, #23252a)",
              background: "var(--obsidian, #161718)",
              color: "var(--coral, #eb5757)",
              fontSize: 12,
              overflowWrap: "anywhere",
            }}
          >
            {message}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" style={btnPrimary} onClick={() => window.location.reload()}>
              Reload
            </button>
            <button type="button" style={btnBase} onClick={resetErrorBoundary}>
              Try again
            </button>
            <button type="button" style={btnBase} onClick={handleCopy}>
              {copied ? "Copied" : "Copy details"}
            </button>
            <button type="button" style={btnBase} onClick={closeWindow}>
              Close
            </button>
          </div>

          {import.meta.env.DEV && stack ? (
            <div>
              <button
                type="button"
                onClick={() => setStackOpen((prev) => !prev)}
                className="mono"
                style={{
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  color: "var(--ash, #62666d)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {stackOpen ? "▾ Hide stack trace" : "▸ Show stack trace"}
              </button>
              {stackOpen ? (
                <pre
                  className="mono"
                  style={{
                    marginTop: 8,
                    marginBottom: 0,
                    padding: "10px 12px",
                    borderRadius: 6,
                    border: "1px solid var(--graphite, #23252a)",
                    background: "var(--void, #08090a)",
                    color: "var(--fog, #8a8f98)",
                    fontSize: 11,
                    lineHeight: 1.5,
                    maxHeight: 220,
                    overflow: "auto",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {stack}
                </pre>
              ) : null}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export function RootErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      FallbackComponent={RootErrorFallback}
      onError={(err, info) => logBoundaryError("boundary:root", err, info)}
    >
      {children}
    </ErrorBoundary>
  );
}
