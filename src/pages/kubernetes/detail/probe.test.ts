import { describe, expect, it } from "vitest";
import { formatProbeBrief, formatProbeHandler, formatProbeTiming } from "./probe";

describe("formatProbeHandler", () => {
  it("formats httpGet probes with defaults and explicit fields", () => {
    expect(formatProbeHandler({ httpGet: { port: 8080, path: "/healthz" } })).toBe("HTTP GET :8080/healthz");
    expect(formatProbeHandler({ httpGet: { scheme: "HTTPS", host: "127.0.0.1", port: "https" } })).toBe(
      "HTTPS GET 127.0.0.1:https/",
    );
  });

  it("formats tcpSocket, exec, grpc, and unknown probes", () => {
    expect(formatProbeHandler({ tcpSocket: { port: 5432 } })).toBe("TCP :5432");
    expect(formatProbeHandler({ tcpSocket: { host: "10.0.0.1", port: 6379 } })).toBe("TCP 10.0.0.1:6379");

    expect(formatProbeHandler({ exec: { command: ["pg_isready", "-U", "app user"] } })).toBe(
      'EXEC pg_isready -U "app user"',
    );
    expect(formatProbeHandler({ exec: { command: [] } })).toBe("EXEC (empty)");

    expect(formatProbeHandler({ grpc: { port: 9090 } })).toBe("gRPC :9090");
    expect(formatProbeHandler({ grpc: { port: 9090, service: "liveness" } })).toBe("gRPC :9090/liveness");

    expect(formatProbeHandler({})).toBe("Custom probe");
  });
});

describe("formatProbeTiming", () => {
  it("uses Kubernetes defaults and omits delay=0 and successThreshold=1", () => {
    expect(formatProbeTiming({})).toBe("every 10s · timeout 1s · fail 3");
    expect(formatProbeTiming({ initialDelaySeconds: 0, successThreshold: 1 })).toBe(
      "every 10s · timeout 1s · fail 3",
    );
  });

  it("includes positive delay and successThreshold > 1 when configured", () => {
    expect(
      formatProbeTiming({
        initialDelaySeconds: 15,
        periodSeconds: 5,
        timeoutSeconds: 2,
        successThreshold: 2,
        failureThreshold: 6,
      }),
    ).toBe("delay 15s · every 5s · timeout 2s · ok 2 · fail 6");
  });
});

describe("formatProbeBrief", () => {
  it("combines handler and timing in parentheses", () => {
    expect(
      formatProbeBrief({
        httpGet: { port: 80, path: "/ready" },
        initialDelaySeconds: 5,
        periodSeconds: 15,
      }),
    ).toBe("HTTP GET :80/ready (delay 5s · every 15s · timeout 1s · fail 3)");
  });
});
