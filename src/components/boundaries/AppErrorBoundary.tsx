import { QueryErrorResetBoundary } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { ErrorFallback, type ErrorFallbackVariant } from "./ErrorFallback";
import { logBoundaryError } from "./errorReporting";

export interface AppErrorBoundaryProps {
  variant: ErrorFallbackVariant;
  scope: string;
  title?: string;
  description?: string;
  resetKeys?: unknown[];
  onReset?: () => void;
  children: ReactNode;
}

/**
 * Reusable error boundary wired to React Query's `QueryErrorResetBoundary`
 * so clicking "Try again" also resets failed queries in scope.
 */
export function AppErrorBoundary({
  variant,
  scope,
  title,
  description,
  resetKeys,
  onReset,
  children,
}: AppErrorBoundaryProps) {
  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <ErrorBoundary
          {...(resetKeys !== undefined ? { resetKeys } : {})}
          onReset={() => {
            reset();
            onReset?.();
          }}
          onError={(err, info) => logBoundaryError(`boundary:${scope}`, err, info)}
          fallbackRender={({ error, resetErrorBoundary }) => (
            <ErrorFallback
              error={error}
              resetErrorBoundary={resetErrorBoundary}
              variant={variant}
              title={title}
              description={description}
            />
          )}
        >
          {children}
        </ErrorBoundary>
      )}
    </QueryErrorResetBoundary>
  );
}

/**
 * Silent boundary for non-essential overlays: logs the error and renders nothing
 * so an overlay bug never brings down the main shell.
 */
export function SilentErrorBoundary({ scope, children }: { scope: string; children: ReactNode }) {
  return (
    <ErrorBoundary fallback={null} onError={(err, info) => logBoundaryError(`overlay:${scope}`, err, info)}>
      {children}
    </ErrorBoundary>
  );
}
