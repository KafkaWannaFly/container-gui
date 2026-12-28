import { describe, expect, it } from "vitest";
import { buildMountsByVolume, collectEnvRows, parseVolume } from "./helpers";

describe("buildMountsByVolume", () => {
  it("groups formatted container mount descriptions by volume name", () => {
    const map = buildMountsByVolume([
      {
        name: "app",
        volumeMounts: [
          { name: "cfg", mountPath: "/etc/cfg", subPath: "app.conf", readOnly: true },
          { name: "data", mountPath: "/var/data" },
        ],
      },
      {
        name: "sidecar",
        volumeMounts: [{ name: "data", mountPath: "/mnt/data", readOnly: false }],
      },
    ]);
    expect(map.get("cfg")).toEqual(["app → /etc/cfg [app.conf] (ro)"]);
    expect(map.get("data")).toEqual(["app → /var/data (rw)", "sidecar → /mnt/data (rw)"]);
  });
});

describe("parseVolume", () => {
  const emptyMounts = new Map<string, string[]>();

  it("parses ConfigMap, Secret, and PVC volumes with ref links", () => {
    expect(
      parseVolume(
        { name: "cm-vol", configMap: { name: "app-cm", items: [{ key: "a.json" }], optional: true } },
        emptyMounts,
        0,
      ),
    ).toMatchObject({
      type: "ConfigMap",
      tone: "teal",
      detailText: "keys: a.json · optional",
      refs: [{ kind: "ConfigMap", name: "app-cm" }],
    });

    expect(
      parseVolume({ name: "sec-vol", secret: { secretName: "db-creds" } }, emptyMounts, 1),
    ).toMatchObject({
      type: "Secret",
      tone: "coral",
      refs: [{ kind: "Secret", name: "db-creds" }],
    });

    expect(
      parseVolume(
        { name: "pvc-vol", persistentVolumeClaim: { claimName: "data", readOnly: true } },
        emptyMounts,
        2,
      ),
    ).toMatchObject({
      type: "PVC",
      tone: "amber",
      detailText: "readOnly",
      refs: [{ kind: "PVC", name: "data" }],
    });
  });

  it("parses Projected, EmptyDir, HostPath, DownwardAPI, CSI, NFS, and unknown volumes", () => {
    expect(
      parseVolume(
        {
          name: "proj",
          projected: {
            sources: [
              { serviceAccountToken: { path: "token" } },
              { configMap: { name: "kube-root-ca" } },
              { secret: { name: "extra" } },
              { downwardAPI: {} },
            ],
          },
        },
        emptyMounts,
        0,
      ),
    ).toMatchObject({
      type: "Projected",
      detailText: "serviceAccountToken (token) + downwardAPI",
      refs: [
        { kind: "ConfigMap", name: "kube-root-ca" },
        { kind: "Secret", name: "extra" },
      ],
    });

    expect(parseVolume({ name: "ed", emptyDir: { sizeLimit: "1Gi" } }, emptyMounts, 0)).toMatchObject({
      type: "EmptyDir",
      detailText: "Node disk · limit 1Gi",
    });

    expect(
      parseVolume({ name: "hp", hostPath: { path: "/tmp", type: "Directory" } }, emptyMounts, 0),
    ).toMatchObject({
      type: "HostPath",
      detailText: "/tmp (Directory)",
    });

    expect(
      parseVolume({ name: "dw", downwardAPI: { items: [{ path: "labels" }] } }, emptyMounts, 0),
    ).toMatchObject({
      type: "DownwardAPI",
      detailText: "labels",
    });

    expect(parseVolume({ name: "c", csi: { driver: "csi.aws" } }, emptyMounts, 0)).toMatchObject({
      type: "CSI",
      detailText: "csi.aws",
    });

    expect(
      parseVolume({ name: "n", nfs: { server: "10.0.0.5", path: "/share" } }, emptyMounts, 0),
    ).toMatchObject({
      type: "NFS",
      detailText: "10.0.0.5:/share",
    });

    expect(parseVolume({ name: "other", gitRepo: { repository: "x" } }, emptyMounts, 0)).toMatchObject({
      type: "gitRepo",
      detailText: '{"repository":"x"}',
    });
  });
});

describe("collectEnvRows", () => {
  it("collects envFrom and all env valueFrom variants plus secret name detection", () => {
    const rows = collectEnvRows([
      {
        name: "api",
        envFrom: [
          { prefix: "CFG_", configMapRef: { name: "app-config" } },
          { secretRef: { name: "app-secret" } },
        ],
        env: [
          { name: "DB_PASS", valueFrom: { secretKeyRef: { name: "db", key: "pass" } } },
          { name: "LOG_LEVEL", valueFrom: { configMapKeyRef: { name: "cfg", key: "level" } } },
          { name: "POD_IP", valueFrom: { fieldRef: { fieldPath: "status.podIP" } } },
          { name: "CPU_LIM", valueFrom: { resourceFieldRef: { resource: "limits.cpu", divisor: "1m" } } },
          { name: "API_KEY", value: "abc123" },
          { name: "PORT", value: "8080" },
        ],
      },
    ]);

    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({
      name: "CFG_*",
      sourceKind: "envFrom",
      refKind: "ConfigMap",
      secret: false,
    });
    expect(rows[1]).toMatchObject({
      name: "* (all keys)",
      sourceKind: "envFrom",
      refKind: "Secret",
      secret: true,
    });
    expect(rows[2]).toMatchObject({
      name: "DB_PASS",
      sourceKind: "secretKeyRef",
      secret: true,
      refName: "db",
    });
    expect(rows[3]).toMatchObject({
      name: "LOG_LEVEL",
      sourceKind: "configMapKeyRef",
      secret: false,
      refName: "cfg",
    });
    expect(rows[4]).toMatchObject({ name: "POD_IP", sourceKind: "fieldRef", value: "status.podIP" });
    expect(rows[5]).toMatchObject({
      name: "CPU_LIM",
      sourceKind: "resourceFieldRef",
      value: "limits.cpu (÷1m)",
    });
    expect(rows[6]).toMatchObject({
      name: "API_KEY",
      sourceKind: "literal",
      secret: true,
      copyValue: "API_KEY=abc123",
    });
    expect(rows[7]).toMatchObject({
      name: "PORT",
      sourceKind: "literal",
      secret: false,
      copyValue: "PORT=8080",
    });
  });
});
