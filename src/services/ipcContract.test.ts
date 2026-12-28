/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  ComposeProjectSchema,
  ComposeRunSchema,
  ConnectionConfigSchema,
  ContainerStatsSchema,
  ContainerSummarySchema,
  DirListingSchema,
  DockerContextSchema,
  DockerEventSchema,
  DockerStatusSchema,
  EnvironmentReportSchema,
  ExecEventSchema,
  ExecProbeSchema,
  FileContentSchema,
  FsChangeSchema,
  ImageItemSchema,
  ImagePullProgressSchema,
  InstallEventSchema,
  LayerHistoryItemSchema,
  LogEventSchema,
  MetricsSeriesSchema,
  PruneImagesResultSchema,
  SystemInfoSchema,
  VolumeDetailSchema,
  VolumeItemSchema,
} from "../types/docker";
import {
  KubeChangedSchema,
  KubeClusterSchema,
  KubeLifecycleEventSchema,
  KubeLogEventSchema,
  KubeObjectDetailSchema,
  KubeSnapshotSchema,
  KubeStatusSchema,
} from "../types/kubernetes";

/**
 * Maps `<SchemaName>` (the prefix before the first `.` in `test-data/ipc/*.json`)
 * to the Zod schema used by the frontend to validate that Rust DTO.
 *
 * Raw pass-through JSON payloads (`ContainerInspectSchema`, `ImageInspectSchema`,
 * and `applyKubeObject` / `revealKubeSecret` records) are not listed here because
 * Rust forwards `serde_json::Value` directly from the engine/API rather than
 * serializing a typed DTO struct.
 */
const IPC_SCHEMAS: Record<string, z.ZodType> = {
  ComposeProject: ComposeProjectSchema,
  ComposeRun: ComposeRunSchema,
  ConnectionConfig: ConnectionConfigSchema,
  ContainerStats: ContainerStatsSchema,
  ContainerSummary: ContainerSummarySchema,
  DirListing: DirListingSchema,
  DockerContext: DockerContextSchema,
  DockerEvent: DockerEventSchema,
  DockerStatus: DockerStatusSchema,
  EnvironmentReport: EnvironmentReportSchema,
  ExecEvent: ExecEventSchema,
  ExecProbe: ExecProbeSchema,
  FileContent: FileContentSchema,
  FsChange: FsChangeSchema,
  ImageItem: ImageItemSchema,
  ImagePullProgress: ImagePullProgressSchema,
  InstallEvent: InstallEventSchema,
  KubeChanged: KubeChangedSchema,
  KubeCluster: KubeClusterSchema,
  KubeLifecycleEvent: KubeLifecycleEventSchema,
  KubeLogEvent: KubeLogEventSchema,
  KubeObjectDetail: KubeObjectDetailSchema,
  KubeSnapshot: KubeSnapshotSchema,
  KubeStatus: KubeStatusSchema,
  LayerHistoryItem: LayerHistoryItemSchema,
  LogEvent: LogEventSchema,
  MetricsSeries: MetricsSeriesSchema,
  PruneImagesResult: PruneImagesResultSchema,
  SystemInfo: SystemInfoSchema,
  VolumeDetail: VolumeDetailSchema,
  VolumeItem: VolumeItemSchema,
};

/**
 * Explicit allowlist for keys Rust serializes that a Zod object schema
 * intentionally omits (so Zod strips them on parse). Keyed by `<SchemaName>`,
 * then normalized dot-path (array indices normalized to `[]`) → reason.
 */
const DROPPED_KEY_ALLOWLIST: Record<string, Record<string, string>> = {};

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURES_DIR = path.join(REPO_ROOT, "test-data", "ipc");

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizePath(fieldPath: string): string {
  return fieldPath.replace(/\[\d+\]/g, "[]");
}

function isAllowlisted(schemaName: string, fieldPath: string): boolean {
  const entries = DROPPED_KEY_ALLOWLIST[schemaName];
  if (!entries) return false;
  return fieldPath in entries || normalizePath(fieldPath) in entries;
}

/**
 * Recursively compare keys present in the raw Rust JSON against the Zod-parsed
 * output. Default `z.object(...)` schemas strip unknown keys silently, so any
 * key present in `raw` but absent from `parsed` indicates Rust↔Zod drift.
 */
function findDroppedKeys(
  raw: unknown,
  parsed: unknown,
  schemaName: string,
  prefix = "",
  dropped: string[] = [],
): string[] {
  if (isPlainObject(raw) && isPlainObject(parsed)) {
    for (const key of Object.keys(raw)) {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      if (!Object.prototype.hasOwnProperty.call(parsed, key)) {
        if (!isAllowlisted(schemaName, nextPath)) {
          dropped.push(nextPath);
        }
      } else {
        findDroppedKeys(raw[key], parsed[key], schemaName, nextPath, dropped);
      }
    }
  } else if (Array.isArray(raw) && Array.isArray(parsed)) {
    const len = Math.min(raw.length, parsed.length);
    for (let i = 0; i < len; i += 1) {
      findDroppedKeys(raw[i], parsed[i], schemaName, `${prefix}[${i}]`, dropped);
    }
  }
  return dropped;
}

function schemaNameForFile(filename: string): string {
  const stem = filename.replace(/\.json$/i, "");
  return stem.split(".")[0] ?? "";
}

const fixtureFiles = readdirSync(FIXTURES_DIR)
  .filter((name) => name.endsWith(".json"))
  .toSorted();

describe("Rust ↔ Zod IPC contract", () => {
  it("maps every fixture file to a known Zod schema", () => {
    expect(fixtureFiles.length).toBeGreaterThan(0);
    const unmapped = fixtureFiles.filter((file) => !(schemaNameForFile(file) in IPC_SCHEMAS));
    expect(unmapped, "Fixture files without a schema entry in IPC_SCHEMAS").toEqual([]);
  });

  it("has at least one Rust fixture for every mapped Zod schema", () => {
    const covered = new Set(fixtureFiles.map(schemaNameForFile));
    const missing = Object.keys(IPC_SCHEMAS).filter((name) => !covered.has(name));
    expect(missing, "Schemas in IPC_SCHEMAS without any fixture in test-data/ipc/").toEqual([]);
  });

  for (const file of fixtureFiles) {
    const schemaName = schemaNameForFile(file);
    const schema = IPC_SCHEMAS[schemaName];
    if (!schema) continue;

    it(`validates ${file} against ${schemaName}Schema without dropping keys`, () => {
      const raw: unknown = JSON.parse(readFileSync(path.join(FIXTURES_DIR, file), "utf8"));
      const result = schema.safeParse(raw);

      expect(
        result.success,
        result.success
          ? undefined
          : `${file} failed ${schemaName}Schema:\n${JSON.stringify(result.error.issues, null, 2)}`,
      ).toBe(true);

      if (!result.success) return;
      const dropped = findDroppedKeys(raw, result.data, schemaName);
      expect(
        dropped,
        `${file} had keys serialized by Rust that ${schemaName}Schema silently dropped`,
      ).toEqual([]);
    });
  }
});
