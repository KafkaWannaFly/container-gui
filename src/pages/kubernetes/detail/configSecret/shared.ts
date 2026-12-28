import { formatBytes } from "../../../../types/docker";
import { asRecord, asString, asStringRecord } from "../types";

export const MASK_TEXT = "••••••••••••••••••••••••••••••••";

export interface CmEntry {
  key: string;
  value: string;
  kind: "text" | "binary";
  bytes: number;
  decodedPreview: string | null;
}

export interface PemBlockInfo {
  label: string;
  derBytes: Uint8Array | null;
}

export interface ParsedPemInfo {
  pemText: string;
  byteSize: number;
  blocks: PemBlockInfo[];
  certCount: number;
  keyHeader: string | null;
  keyBytes: number | null;
}

export interface DockerRegistryRow {
  key: string;
  registry: string;
  username: string;
  password: string;
}

export interface SecretEntry {
  key: string;
  base64: string;
  decoded: string;
  bytes: number;
  isBinary: boolean;
}

export function formatSize(bytes: number): string {
  return bytes <= 0 ? "0 B" : formatBytes(bytes);
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, "_") || "value.txt";
}

export function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
  }
  return false;
}

export function decodeBase64Bytes(b64: string): Uint8Array | null {
  try {
    const clean = b64.replace(/\s+/g, "");
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function decodeBase64Utf8(b64: string): {
  text: string;
  bytes: number;
  rawBytes: Uint8Array | null;
  isBinary: boolean;
} {
  const rawBytes = decodeBase64Bytes(b64);
  if (!rawBytes) {
    return {
      text: b64,
      bytes: new TextEncoder().encode(b64).length,
      rawBytes: null,
      isBinary: false,
    };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
    return { text, bytes: rawBytes.length, rawBytes, isBinary: hasControlChars(text) };
  } catch {
    return { text: b64, bytes: rawBytes.length, rawBytes, isBinary: true };
  }
}

export function buildConfigMapEntries(rawData: unknown, rawBinaryData: unknown): CmEntry[] {
  const encoder = new TextEncoder();
  const textData = asStringRecord(rawData);
  const binaryData = asStringRecord(rawBinaryData);
  const rows: CmEntry[] = [];

  for (const [key, value] of Object.entries(textData)) {
    rows.push({
      key,
      value,
      kind: "text",
      bytes: encoder.encode(value).length,
      decodedPreview: null,
    });
  }
  for (const [key, b64] of Object.entries(binaryData)) {
    const decoded = decodeBase64Utf8(b64);
    rows.push({
      key,
      value: b64,
      kind: "binary",
      bytes: decoded.bytes,
      decodedPreview: !decoded.isBinary && decoded.rawBytes ? decoded.text : null,
    });
  }
  return rows.toSorted((a, b) => a.key.localeCompare(b.key));
}

export function formatDotEnv(entries: readonly CmEntry[]): string {
  const lines = entries
    .filter((e) => e.kind === "text")
    .map((e) => {
      const needsQuotes = e.value === "" || /[\s"'#$\n\r]/.test(e.value);
      return `${e.key}=${needsQuotes ? JSON.stringify(e.value) : e.value}`;
    });
  return lines.join("\n");
}

export function parsePemBlocks(pemText: string): PemBlockInfo[] {
  const blocks: PemBlockInfo[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (let m = re.exec(pemText); m !== null; m = re.exec(pemText)) {
    const label = (m[1] ?? "").trim();
    const body = (m[2] ?? "").replace(/\s+/g, "");
    blocks.push({ label, derBytes: decodeBase64Bytes(body) });
  }
  return blocks;
}

export function parseTlsSecretInfo(
  secretType: string,
  rawData: Record<string, string>,
): ParsedPemInfo | null {
  if (secretType !== "kubernetes.io/tls" || !rawData["tls.crt"]) return null;
  const crt = decodeBase64Utf8(rawData["tls.crt"]);
  const blocks = parsePemBlocks(crt.text);
  const certCount = blocks.filter((b) => b.label === "CERTIFICATE").length;
  let keyHeader: string | null = null;
  let keyBytes: number | null = null;
  if (rawData["tls.key"]) {
    const keyDec = decodeBase64Utf8(rawData["tls.key"]);
    keyBytes = keyDec.bytes;
    const keyBlocks = parsePemBlocks(keyDec.text);
    keyHeader = keyBlocks[0]?.label ?? null;
  }
  return {
    pemText: crt.text,
    byteSize: crt.bytes,
    blocks,
    certCount,
    keyHeader,
    keyBytes,
  };
}

export function parseDockerConfigAuths(b64: string): DockerRegistryRow[] {
  const decoded = decodeBase64Utf8(b64);
  if (decoded.isBinary) return [];
  try {
    const parsed = asRecord(JSON.parse(decoded.text));
    const auths = asRecord(parsed.auths);
    const rows: DockerRegistryRow[] = [];
    for (const [registry, rawEntry] of Object.entries(auths)) {
      const entry = asRecord(rawEntry);
      let username = asString(entry.username);
      let password = asString(entry.password);
      const auth = asString(entry.auth);
      if ((!username || !password) && auth) {
        const authDecoded = decodeBase64Utf8(auth);
        if (!authDecoded.isBinary) {
          const colon = authDecoded.text.indexOf(":");
          if (colon >= 0) {
            if (!username) username = authDecoded.text.slice(0, colon);
            if (!password) password = authDecoded.text.slice(colon + 1);
          }
        }
      }
      rows.push({ key: registry, registry, username, password });
    }
    return rows;
  } catch {
    return [];
  }
}
