import { Button, Result } from "antd";
import { useState } from "react";
import type { FallbackProps } from "react-error-boundary";
import {
  CheckOutlined,
  CopyOutlined,
  DownOutlined,
  ReloadOutlined,
  RightOutlined,
  WarningOutlined,
} from "../icons";
import { copyErrorDetails, formatErrorMessage, getErrorStack } from "./errorReporting";

export type ErrorFallbackVariant = "page" | "tab" | "widget";

export interface ErrorFallbackProps extends FallbackProps {
  variant: ErrorFallbackVariant;
  title?: string | undefined;
  description?: string | undefined;
}

const DEFAULT_TITLES: Record<ErrorFallbackVariant, string> = {
  page: "This page encountered an error",
  tab: "This tab failed to render",
  widget: "Unable to display this section",
};

function DevStack({ stack }: { stack: string | null }) {
  const [open, setOpen] = useState(false);

  if (!import.meta.env.DEV || !stack) return null;

  return (
    <div style={{ marginTop: 12, textAlign: "left", width: "100%" }}>
      <Button
        type="text"
        size="small"
        onClick={() => setOpen((prev) => !prev)}
        className="mono dim"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          height: "auto",
          background: "transparent",
          border: "none",
          padding: "2px 0",
          fontSize: 12,
        }}
      >
        {open ? <DownOutlined style={{ fontSize: 10 }} /> : <RightOutlined style={{ fontSize: 10 }} />}
        <span>{open ? "Hide stack trace" : "Show stack trace"}</span>
      </Button>
      {open ? (
        <pre
          className="mono"
          style={{
            marginTop: 8,
            marginBottom: 0,
            padding: "10px 12px",
            borderRadius: 6,
            border: "1px solid var(--graphite)",
            background: "var(--void)",
            color: "var(--fog)",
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
  );
}

export function ErrorFallback({
  error,
  resetErrorBoundary,
  variant,
  title,
  description,
}: ErrorFallbackProps) {
  const [copied, setCopied] = useState(false);
  const heading = title ?? DEFAULT_TITLES[variant];
  const message = description ?? formatErrorMessage(error);
  const stack = getErrorStack(error);

  const handleCopy = () => {
    void copyErrorDetails(error).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  if (variant === "page") {
    return (
      <div
        role="alert"
        style={{
          display: "flex",
          justifyContent: "center",
          padding: "64px 24px 24px",
        }}
      >
        <div style={{ width: "100%", maxWidth: 640 }}>
          <Result
            status="error"
            title={heading}
            subTitle={
              <span className="mono" style={{ color: "var(--fog)", overflowWrap: "anywhere" }}>
                {message}
              </span>
            }
            extra={
              <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                <Button type="primary" icon={<ReloadOutlined />} onClick={resetErrorBoundary}>
                  Try again
                </Button>
                <Button icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopy}>
                  {copied ? "Copied" : "Copy details"}
                </Button>
              </div>
            }
          >
            <DevStack stack={stack} />
          </Result>
        </div>
      </div>
    );
  }

  if (variant === "tab") {
    return (
      <div
        role="alert"
        className="card"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: "20px 22px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <WarningOutlined
            style={{
              fontSize: 16,
              color: "var(--coral)",
              marginTop: 2,
              flex: "0 0 auto",
            }}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: "var(--paper)", fontWeight: 500, fontSize: 14 }}>{heading}</div>
            <div
              className="mono"
              style={{
                color: "var(--fog)",
                fontSize: 12,
                marginTop: 4,
                overflowWrap: "anywhere",
              }}
            >
              {message}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button type="primary" size="small" icon={<ReloadOutlined />} onClick={resetErrorBoundary}>
            Try again
          </Button>
          <Button size="small" icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopy}>
            {copied ? "Copied" : "Copy details"}
          </Button>
        </div>
        <DevStack stack={stack} />
      </div>
    );
  }

  // variant === "widget"
  return (
    <div
      role="alert"
      style={{
        background: "var(--carbon)",
        border: "1px solid var(--graphite)",
        borderRadius: 8,
        padding: "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
          <WarningOutlined style={{ fontSize: 14, color: "var(--coral)", flex: "0 0 auto" }} />
          <div style={{ minWidth: 0 }}>
            <span style={{ color: "var(--paper)", fontSize: 13, fontWeight: 500 }}>{heading}</span>
            <div
              className="mono dim"
              style={{
                fontSize: 11,
                marginTop: 2,
                overflowWrap: "anywhere",
              }}
            >
              {message}
            </div>
          </div>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "0 0 auto" }}>
          <Button size="small" icon={<ReloadOutlined />} onClick={resetErrorBoundary}>
            Try again
          </Button>
          <Button size="small" icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopy}>
            {copied ? "Copied" : "Copy details"}
          </Button>
        </div>
      </div>
      <DevStack stack={stack} />
    </div>
  );
}
