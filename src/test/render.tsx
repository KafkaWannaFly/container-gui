import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { render, type RenderResult } from "vitest-browser-react";

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="test-location">{location.pathname}</div>;
}

export interface RenderWithProvidersOptions {
  queryClient?: QueryClient;
  initialEntries?: string[];
  withRouter?: boolean;
  /** Render a `<div data-testid="test-location">` reporting `useLocation().pathname` inside the router. */
  locationProbe?: boolean;
  /** Wrap in `<MotionConfig reducedMotion="always">`. Defaults to `true`. */
  reducedMotion?: boolean;
}

export interface RenderWithProvidersResult extends RenderResult {
  queryClient: QueryClient;
}

export async function renderWithProviders(
  ui: ReactNode,
  options: RenderWithProvidersOptions = {},
): Promise<RenderWithProvidersResult> {
  const queryClient = options.queryClient ?? createTestQueryClient();
  const initialEntries = options.initialEntries ?? ["/"];
  const withRouter = options.withRouter ?? true;
  const locationProbe = options.locationProbe ?? false;
  const reducedMotion = options.reducedMotion ?? true;

  function Wrapper({ children }: { children: ReactNode }) {
    const routed = withRouter ? (
      <MemoryRouter initialEntries={initialEntries}>
        {locationProbe ? <LocationProbe /> : null}
        {children}
      </MemoryRouter>
    ) : (
      children
    );

    const tree = (
      <HotkeysProvider>
        <ConfigProvider theme={{ hashed: false }}>
          <App>
            <QueryClientProvider client={queryClient}>{routed}</QueryClientProvider>
          </App>
        </ConfigProvider>
      </HotkeysProvider>
    );

    return reducedMotion ? <MotionConfig reducedMotion="always">{tree}</MotionConfig> : tree;
  }

  const screen = await render(ui, { wrapper: Wrapper });
  return Object.assign(screen, { queryClient });
}
