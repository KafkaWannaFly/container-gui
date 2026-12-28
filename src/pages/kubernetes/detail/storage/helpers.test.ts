import { describe, expect, it } from "vitest";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import {
  inspectPvBackend,
  parseNodeAffinityTerms,
  parsePvcBinding,
  parsePvSource,
  phaseTone,
  reclaimTone,
} from "./helpers";

describe("phaseTone & reclaimTone", () => {
  it("maps storage phases to tones", () => {
    expect(phaseTone("Bound")).toBe("green");
    expect(phaseTone("Available")).toBe("green");
    expect(phaseTone("Pending")).toBe("amber");
    expect(phaseTone("Released")).toBe("amber");
    expect(phaseTone("Lost")).toBe("coral");
    expect(phaseTone("Failed")).toBe("coral");
    expect(phaseTone("Other")).toBe("neutral");
  });

  it("maps reclaim policies to tones", () => {
    expect(reclaimTone("Delete")).toBe("amber");
    expect(reclaimTone("Retain")).toBe("green");
    expect(reclaimTone("Recycle")).toBe("neutral");
  });
});

describe("inspectPvBackend", () => {
  it("parses CSI backend with attributes", () => {
    const res = inspectPvBackend({
      csi: {
        driver: "ebs.csi.aws.com",
        volumeHandle: "vol-123",
        fsType: "ext4",
        readOnly: false,
        volumeAttributes: { zone: "us-east-1a" },
      },
    });
    expect(res.typeLabel).toBe("CSI");
    expect(res.summary).toBe("ebs.csi.aws.com · vol-123");
    expect(res.fields.map((f) => f.key)).toEqual(["driver", "handle", "fsType", "ro", "attrs"]);
    expect(res.fields[4]?.value).toBe("zone=us-east-1a");
  });

  it("parses hostPath, nfs, local, and cloud plugins", () => {
    expect(inspectPvBackend({ hostPath: { path: "/data", type: "Directory" } })).toMatchObject({
      typeLabel: "hostPath",
      summary: "/data",
    });
    expect(inspectPvBackend({ nfs: { server: "10.0.0.1", path: "/exports", readOnly: true } })).toMatchObject(
      {
        typeLabel: "NFS",
        summary: "10.0.0.1:/exports",
      },
    );
    expect(inspectPvBackend({ local: { path: "/mnt/disk1" } })).toMatchObject({
      typeLabel: "Local",
      summary: "/mnt/disk1",
    });
    expect(inspectPvBackend({ awsElasticBlockStore: { volumeID: "vol-abc", partition: 1 } })).toMatchObject({
      typeLabel: "AWS EBS",
      summary: "vol-abc",
    });
    expect(inspectPvBackend({ gcePersistentDisk: { pdName: "disk-1" } })).toMatchObject({
      typeLabel: "GCE Persistent Disk",
      summary: "disk-1",
    });
    expect(inspectPvBackend({ azureDisk: { diskURI: "/subs/1/disk" } })).toMatchObject({
      typeLabel: "Azure Disk",
      summary: "/subs/1/disk",
    });
    expect(inspectPvBackend({ azureFile: { shareName: "share-1" } })).toMatchObject({
      typeLabel: "Azure File",
      summary: "share-1",
    });
  });

  it("falls back to generic plugin inspection and ignores non-backend keys", () => {
    const res = inspectPvBackend({
      capacity: { storage: "10Gi" },
      iscsi: { targetPortal: "10.0.0.2:3260", lun: 0 },
    });
    expect(res.typeLabel).toBe("iscsi");
    expect(res.summary).toBe("10.0.0.2:3260");
    expect(res.fields).toHaveLength(2);

    expect(inspectPvBackend({ capacity: { storage: "10Gi" } })).toEqual({
      typeLabel: "Unknown",
      summary: "",
      fields: [],
    });
  });
});

describe("parseNodeAffinityTerms", () => {
  it("formats matchExpressions and matchFields", () => {
    const terms = parseNodeAffinityTerms({
      required: {
        nodeSelectorTerms: [
          {
            matchExpressions: [
              { key: "topology.kubernetes.io/zone", operator: "In", values: ["us-east-1a", "us-east-1b"] },
              { key: "disktype", operator: "Exists" },
            ],
            matchFields: [{ key: "metadata.name", operator: "In", values: ["node-1"] }],
          },
        ],
      },
    });
    expect(terms).toEqual([
      [
        "topology.kubernetes.io/zone In [us-east-1a, us-east-1b]",
        "disktype Exists",
        "metadata.name In [node-1]",
      ],
    ]);
  });

  it("returns empty array for missing affinity", () => {
    expect(parseNodeAffinityTerms(undefined)).toEqual([]);
  });
});

describe("parsePvcBinding", () => {
  it("extracts binding details and picks the latest warning event", () => {
    const events: KubeObjectDetail["events"] = [
      {
        type: "Normal",
        reason: "Provisioning",
        message: "ok",
        count: 1,
        firstSeen: null,
        lastSeen: "2026-01-03T00:00:00Z",
        source: "",
        involvedKind: "PersistentVolumeClaim",
        involvedName: "pvc-1",
      },
      {
        type: "Warning",
        reason: "ProvisioningFailed",
        message: "old",
        count: 1,
        firstSeen: null,
        lastSeen: "2026-01-01T00:00:00Z",
        source: "",
        involvedKind: "PersistentVolumeClaim",
        involvedName: "pvc-1",
      },
      {
        type: "Warning",
        reason: "ProvisioningFailed",
        message: "newer",
        count: 2,
        firstSeen: null,
        lastSeen: "2026-01-02T00:00:00Z",
        source: "",
        involvedKind: "PersistentVolumeClaim",
        involvedName: "pvc-1",
      },
    ];
    const parsed = parsePvcBinding(
      {
        metadata: { annotations: { "volume.kubernetes.io/storage-provisioner": "csi.example" } },
        spec: {
          volumeName: "pv-1",
          storageClassName: "gp3",
          accessModes: ["ReadWriteOnce"],
          resources: { requests: { storage: "5Gi" } },
        },
        status: {
          phase: "Bound",
          capacity: { storage: "10Gi" },
        },
      },
      {
        spec: {
          persistentVolumeReclaimPolicy: "Retain",
          hostPath: { path: "/var/data" },
        },
      },
      events,
    );
    expect(parsed.phase).toBe("Bound");
    expect(parsed.volumeName).toBe("pv-1");
    expect(parsed.allocated).toBe("10Gi");
    expect(parsed.requested).toBe("5Gi");
    expect(parsed.reclaimPolicy).toBe("Retain");
    expect(parsed.provisioner).toBe("csi.example");
    expect(parsed.backend?.typeLabel).toBe("hostPath");
    expect(parsed.latestWarning?.message).toBe("newer");
  });
});

describe("parsePvSource", () => {
  it("extracts PV backend, claimRef, mount options, and capacity", () => {
    const parsed = parsePvSource({
      metadata: { annotations: { "pv.kubernetes.io/provisioned-by": "driver.csi" } },
      spec: {
        capacity: { storage: "20Gi" },
        accessModes: ["ReadWriteMany"],
        mountOptions: ["nfsvers=4.1"],
        storageClassName: "nfs-sc",
        persistentVolumeReclaimPolicy: "Delete",
        claimRef: { namespace: "prod", name: "data-pvc" },
        nfs: { server: "nfs.local", path: "/vol" },
      },
    });
    expect(parsed.backend.typeLabel).toBe("NFS");
    expect(parsed.provisioner).toBe("driver.csi");
    expect(parsed.claimNamespace).toBe("prod");
    expect(parsed.claimName).toBe("data-pvc");
    expect(parsed.capacity).toBe("20Gi");
    expect(parsed.mountOptions).toEqual(["nfsvers=4.1"]);
  });
});
