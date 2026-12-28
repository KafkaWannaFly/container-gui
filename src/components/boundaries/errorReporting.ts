import { error as logError } from "@tauri-apps/plugin-log";

/** Extract a concise, user-facing message from an unknown thrown value. */
export function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name || "Unexpected error";
  }
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  try {
    const serialized = JSON.stringify(err);
    if (serialized && serialized !== "{}") return serialized;
  } catch {
    // Fall through to String(err)
  }
  if (
    typeof err === "number" ||
    typeof err === "boolean" ||
    typeof err === "bigint" ||
    typeof err === "symbol"
  ) {
    return String(err);
  }
  return "Unexpected error";
}

/** Extract a stack trace string if the thrown value is an Error with a stack. */
export function getErrorStack(err: unknown): string | null {
  if (err instanceof Error && typeof err.stack === "string" && err.stack.trim().length > 0) {
    return err.stack;
  }
  return null;
}

/** Format full error details (message, stack, and optional React component stack) for copying or logging. */
export function formatErrorDetails(err: unknown, componentStack?: string | null): string {
  const parts: string[] = [];
  if (err instanceof Error) {
    parts.push(`${err.name}: ${err.message}`);
    if (err.stack) {
      parts.push(err.stack);
    }
  } else {
    parts.push(formatErrorMessage(err));
  }
  if (componentStack && componentStack.trim().length > 0) {
    parts.push(`Component stack:${componentStack}`);
  }
  return parts.join("\n\n");
}

/** Log a caught error to the Tauri log plugin without ever throwing. */
export function logBoundaryError(
  scope: string,
  err: unknown,
  info?: { componentStack?: string | null | undefined },
): void {
  const details = formatErrorDetails(err, info?.componentStack);
  void Promise.resolve(logError(`[${scope}] ${details}`)).catch(() => {});
}

/** Copy error details to the clipboard, returning true on success. */
export async function copyErrorDetails(err: unknown): Promise<boolean> {
  const text = formatErrorDetails(err);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
