import { describe, expect, it } from "vitest";
import {
  buildMountRows,
  deriveContainerStatus,
  describeVolumeSource,
  extractProbes,
  formatResources,
  formatSecurityContext,
  formatTermination,
  indexStatusesByName,
} from "./helpers";

describe("indexStatusesByName", () => {
  it("indexes status objects by non-empty name", () => {
    const map = indexStatusesByName([{ name: "app", ready: true }, { ready: false }]);
    expect(map.size).toBe(1);
    expect(map.get("app")).toEqual({ name: "app", ready: true });
  });
});

describe("describeVolumeSource", () => {
  it("describes ConfigMap, Secret, PVC, Projected, EmptyDir, HostPath, DownwardAPI, CSI, and fallback", () => {
    expect(describeVolumeSource({ name: "cm", configMap: { name: "app-cfg" } })).toEqual({
      type: "ConfigMap",
      linkKind: "ConfigMap",
      linkName: "app-cfg",
      summary: "app-cfg",
    });
    expect(describeVolumeSource({ name: "sec", secret: { secretName: "tls" } })).toEqual({
      type: "Secret",
      linkKind: "Secret",
      linkName: "tls",
      summary: "tls",
    });
    expect(describeVolumeSource({ name: "data", persistentVolumeClaim: { claimName: "pvc-1" } })).toEqual({
      type: "PVC",
      linkKind: "PVC",
      linkName: "pvc-1",
      summary: "pvc-1",
    });
    expect(
      describeVolumeSource({
        name: "proj",
        projected: {
          sources: [{ serviceAccountToken: {} }, { configMap: { name: "ca" } }, { secret: { name: "s" } }],
        },
      }),
    ).toMatchObject({
      type: "Projected",
      summary: "Projected (serviceAccountToken, ConfigMap/ca, Secret/s)",
    });
    expect(describeVolumeSource({ name: "tmp", emptyDir: { medium: "Memory" } })).toMatchObject({
      type: "EmptyDir",
      summary: "EmptyDir (Memory)",
    });
    expect(describeVolumeSource({ name: "hp", hostPath: { path: "/var/log" } })).toMatchObject({
      type: "HostPath",
      summary: "HostPath /var/log",
    });
    expect(describeVolumeSource({ name: "dw", downwardAPI: {} })).toMatchObject({
      type: "DownwardAPI",
      summary: "DownwardAPI",
    });
    expect(describeVolumeSource({ name: "c", csi: { driver: "csi.driver" } })).toMatchObject({
      type: "CSI",
      summary: "CSI csi.driver",
    });
    expect(describeVolumeSource({ name: "custom", nfs: { server: "x" } })).toMatchObject({
      type: "nfs",
      summary: "nfs",
    });
  });
});

describe("extractProbes", () => {
  it("derives status labels and tones for startup, readiness, and liveness probes", () => {
    const probes = extractProbes(
      {
        startupProbe: { tcpSocket: { port: 8080 } },
        readinessProbe: { httpGet: { port: 8080, path: "/ready" } },
        livenessProbe: { httpGet: { port: 8080, path: "/live" } },
      },
      { ready: false, started: true },
      "Running",
    );
    expect(probes.map((p) => [p.kind, p.statusLabel, p.statusTone])).toEqual([
      ["Startup", "Started", "green"],
      ["Readiness", "Failing", "coral"],
      ["Liveness", "Active", "teal"],
    ]);
  });
});

describe("formatResources & formatSecurityContext", () => {
  it("formats requests and limits with none fallback", () => {
    expect(formatResources({ requests: { cpu: "100m", memory: "128Mi" } })).toEqual({
      req: "cpu: 100m · memory: 128Mi",
      lim: "none",
    });
  });

  it("formats security context flags and capabilities", () => {
    expect(
      formatSecurityContext({
        runAsNonRoot: true,
        runAsUser: 1000,
        readOnlyRootFilesystem: true,
        capabilities: { drop: ["ALL"], add: ["NET_BIND_SERVICE"] },
        seccompProfile: { type: "RuntimeDefault" },
      }),
    ).toBe(
      "runAsNonRoot: true · uid: 1000 · readOnlyRootFilesystem: true · add: [NET_BIND_SERVICE] · drop: [ALL] · seccomp: RuntimeDefault",
    );
  });
});

describe("deriveContainerStatus & formatTermination", () => {
  it("derives running, waiting, and terminated states", () => {
    expect(deriveContainerStatus({ ready: true, restartCount: 2, state: { running: {} } })).toMatchObject({
      state: "Running",
      ready: true,
      restarts: 2,
    });
    expect(deriveContainerStatus({ state: { waiting: { reason: "CrashLoopBackOff" } } }).state).toBe(
      "CrashLoopBackOff",
    );
    expect(deriveContainerStatus({ state: { terminated: { exitCode: 0, reason: "Completed" } } }).state).toBe(
      "Succeeded",
    );
    expect(
      deriveContainerStatus({ state: { terminated: { exitCode: 137, reason: "OOMKilled" } } }).state,
    ).toBe("OOMKilled");
  });

  it("formats termination reason, exit code, signal, and message", () => {
    expect(formatTermination({ reason: "OOMKilled", exitCode: 137, signal: 9, message: "out of mem" })).toBe(
      "OOMKilled · exit code 137 · signal 9 — out of mem",
    );
  });
});

describe("buildMountRows", () => {
  it("joins volume mounts with volume metadata", () => {
    const volMap = new Map([
      ["cfg", { type: "ConfigMap", linkKind: "ConfigMap", linkName: "my-cfg", summary: "my-cfg" }],
    ]);
    const rows = buildMountRows(
      [{ name: "cfg", mountPath: "/etc/app", subPath: "app.yml", readOnly: true }],
      volMap,
    );
    expect(rows).toEqual([
      {
        key: "cfg:/etc/app:app.yml:0",
        volume: "cfg",
        mountPath: "/etc/app",
        subPath: "app.yml",
        mode: "ro",
        sourceKind: "ConfigMap",
        sourceName: "my-cfg",
        sourceSummary: "my-cfg",
      },
    ]);
  });
});
