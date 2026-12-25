import { Alert, App, Button, Descriptions, Empty, Segmented, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import {
  CopyOutlined,
  DownloadOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  LockOutlined,
  SearchOutlined,
} from "../../../components/icons";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill, SearchInput, useSearch } from "../../../components/ui";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { revealKubeSecret, saveTextToFile, toError } from "../../../services/tauriApi";
import { formatBytes } from "../../../types/docker";
import type { KubeConsumer } from "../../../types/kubernetes";
import { kindLabel } from "../model";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * Shared local helpers
 * ------------------------------------------------------------------ */

const MASK_TEXT = "••••••••••••••••••••••••••••••••";

const PREVIEW_STYLE: CSSProperties = {
  background: "var(--void)",
  border: "1px solid var(--graphite)",
  borderRadius: 6,
  padding: "10px 12px",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  lineHeight: 1.65,
  whiteSpace: "pre-wrap",
  wordBreak: "break-all",
  margin: 0,
  maxHeight: 240,
  overflow: "auto",
  color: "var(--mist)",
};

function formatSize(bytes: number): string {
  return bytes <= 0 ? "0 B" : formatBytes(bytes);
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, "_") || "value.txt";
}

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
  }
  return false;
}

function decodeBase64Bytes(b64: string): Uint8Array | null {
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

function decodeBase64Utf8(b64: string): {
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

/* ------------------------------------------------------------------ *
 * ConfigMapDataTab
 * ------------------------------------------------------------------ */

type CmView = "entries" | "table" | "env";

interface CmEntry {
  key: string;
  value: string;
  kind: "text" | "binary";
  bytes: number;
  decodedPreview: string | null;
}

export function ConfigMapDataTab({ detail, onCopy }: KubeDetailTabProps) {
  const search = useSearch();
  const save = useSaveFile();
  const [view, setView] = useState<CmView>("entries");

  const allEntries = useMemo<CmEntry[]>(() => {
    const encoder = new TextEncoder();
    const textData = asStringRecord(detail.object.data);
    const binaryData = asStringRecord(detail.object.binaryData);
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
    return rows.sort((a, b) => a.key.localeCompare(b.key));
  }, [detail.object.data, detail.object.binaryData]);

  const entries = useMemo(
    () => allEntries.filter((e) => search.matchAny(e.key, e.value, e.decodedPreview ?? "")),
    [allEntries, search],
  );

  const dotEnvText = useMemo(() => {
    const lines = entries
      .filter((e) => e.kind === "text")
      .map((e) => {
        const needsQuotes = e.value === "" || /[\s"'#$\n\r]/.test(e.value);
        return `${e.key}=${needsQuotes ? JSON.stringify(e.value) : e.value}`;
      });
    return lines.join("\n");
  }, [entries]);

  const saveEntry = (entry: CmEntry) => {
    const filename = sanitizeFileName(entry.key);
    void save(filename, (dest) => saveTextToFile(dest, entry.value));
  };

  const tableColumns: ColumnsType<CmEntry> = [
    {
      title: "Key",
      dataIndex: "key",
      width: 230,
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {search.highlight(value)}
        </span>
      ),
    },
    {
      title: "Kind",
      dataIndex: "kind",
      width: 120,
      render: (kind: CmEntry["kind"]) => (
        <Pill tone={kind === "binary" ? "lav" : "teal"}>{kind === "binary" ? "binaryData" : "data"}</Pill>
      ),
    },
    {
      title: "Value",
      dataIndex: "value",
      render: (value: string) => (
        <span className="mono env-val muted" title={value}>
          {value ? search.highlight(value.replace(/\r?\n/g, " ↵ ")) : <span className="dim">(empty)</span>}
        </span>
      ),
    },
    {
      title: "Size",
      dataIndex: "bytes",
      width: 90,
      align: "right",
      render: (bytes: number) => <span className="mono dim">{formatSize(bytes)}</span>,
    },
    {
      title: "",
      key: "actions",
      width: 84,
      align: "right",
      render: (_, row) => (
        <span style={{ display: "inline-flex", gap: 2 }}>
          <Tooltip title={`Copy ${row.key}`}>
            <Button
              type="text"
              size="small"
              aria-label={`Copy ${row.key}`}
              icon={<CopyOutlined />}
              onClick={() => onCopy(row.value, row.key)}
            />
          </Tooltip>
          <Tooltip title={`Save ${row.key} to file`}>
            <Button
              type="text"
              size="small"
              aria-label={`Save ${row.key}`}
              icon={<DownloadOutlined />}
              onClick={() => saveEntry(row)}
            />
          </Tooltip>
        </span>
      ),
    },
  ];

  const empty = (
    <Empty
      description={
        allEntries.length > 0
          ? "No ConfigMap entries match the current filter"
          : "This ConfigMap has no data or binaryData entries"
      }
    />
  );

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 14 }}>
        <Segmented
          value={view}
          onChange={(v) => setView(v as CmView)}
          options={[
            { label: "Entries", value: "entries" },
            { label: "Table", value: "table" },
            { label: ".env", value: "env" },
          ]}
        />
        <span className="dim note">
          {entries.length} of {allEntries.length} key{allEntries.length === 1 ? "" : "s"}
        </span>
        <span className="spacer" />
        <SearchInput
          {...search.inputProps}
          placeholder="Filter keys or values…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 280 }}
        />
        {view === "env" ? (
          <>
            <Button
              size="small"
              icon={<CopyOutlined />}
              disabled={!dotEnvText}
              onClick={() => onCopy(dotEnvText, ".env entries")}
            >
              Copy
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              disabled={!dotEnvText}
              onClick={() =>
                void save(`${sanitizeFileName(detail.name)}.env`, (dest) => saveTextToFile(dest, dotEnvText))
              }
            >
              Save
            </Button>
          </>
        ) : null}
      </div>

      {view === "env" ? (
        <pre style={{ ...PREVIEW_STYLE, maxHeight: 420 }}>
          {dotEnvText || <span className="dim"># No text entries</span>}
        </pre>
      ) : view === "table" ? (
        <Table<CmEntry>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={entries}
          columns={tableColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: empty }}
        />
      ) : entries.length === 0 ? (
        empty
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {entries.map((entry) => (
            <div key={entry.key} className="card subtle" style={{ padding: 12 }}>
              <div className="toolbar" style={{ marginBottom: 8 }}>
                <span className="mono" style={{ color: "var(--paper)", fontWeight: 510 }}>
                  {search.highlight(entry.key)}
                </span>
                <Pill tone={entry.kind === "binary" ? "lav" : "teal"}>
                  {entry.kind === "binary" ? "binaryData (base64)" : "data"}
                </Pill>
                <span className="mono dim" style={{ fontSize: 12 }}>
                  {formatSize(entry.bytes)}
                </span>
                <span className="spacer" />
                <Button
                  type="text"
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => onCopy(entry.value, entry.key)}
                >
                  Copy
                </Button>
                <Button type="text" size="small" icon={<DownloadOutlined />} onClick={() => saveEntry(entry)}>
                  Save
                </Button>
              </div>
              <pre style={PREVIEW_STYLE}>
                {entry.value ? search.highlight(entry.value) : <span className="dim">(empty)</span>}
                {entry.decodedPreview != null ? (
                  <span className="dim">
                    {`\n\n# decoded (${entry.bytes} raw bytes): ${entry.decodedPreview}`}
                  </span>
                ) : null}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * SecretDataTab (with TLS & DockerConfigJson smart inspectors)
 * ------------------------------------------------------------------ */

interface PemBlockInfo {
  label: string;
  derBytes: Uint8Array | null;
}

interface ParsedPemInfo {
  pemText: string;
  byteSize: number;
  blocks: PemBlockInfo[];
  certCount: number;
  keyHeader: string | null;
  keyBytes: number | null;
}

function parsePemBlocks(pemText: string): PemBlockInfo[] {
  const blocks: PemBlockInfo[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (let m = re.exec(pemText); m !== null; m = re.exec(pemText)) {
    const label = m[1].trim();
    const body = m[2].replace(/\s+/g, "");
    blocks.push({ label, derBytes: decodeBase64Bytes(body) });
  }
  return blocks;
}

function TlsCertificateCard({
  secretName,
  info,
  onCopy,
  onSave,
}: {
  secretName: string;
  info: ParsedPemInfo;
  onCopy: (text: string, label: string) => void;
  onSave: (filename: string, contents: string) => void;
}) {
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const leafDer = useMemo(
    () => info.blocks.find((b) => b.label === "CERTIFICATE" && b.derBytes)?.derBytes ?? null,
    [info.blocks],
  );

  useEffect(() => {
    let active = true;
    if (!leafDer || typeof crypto === "undefined" || !crypto.subtle) {
      return undefined;
    }
    const derCopy = new Uint8Array(leafDer);
    void crypto.subtle
      .digest("SHA-256", derCopy)
      .then((buf) => {
        if (!active) return;
        const hex = [...new Uint8Array(buf)]
          .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
          .join(":");
        setFingerprint(hex);
      })
      .catch(() => {
        if (active) setFingerprint(null);
      });
    return () => {
      active = false;
    };
  }, [leafDer]);

  const blockLabels = [...new Set(info.blocks.map((b) => b.label))];
  const hasPem = info.blocks.length > 0;

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">TLS Certificate Inspector (tls.crt)</h3>
        {hasPem ? (
          <Pill tone="teal">
            {info.certCount} certificate{info.certCount === 1 ? "" : "s"}
          </Pill>
        ) : (
          <Pill tone="amber">Non-PEM payload</Pill>
        )}
        <span className="spacer" />
        <Button size="small" icon={<CopyOutlined />} onClick={() => onCopy(info.pemText, "tls.crt PEM")}>
          Copy PEM
        </Button>
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => onSave(`${sanitizeFileName(secretName)}-tls.crt`, info.pemText)}
        >
          Download PEM
        </Button>
      </div>
      <div
        style={{
          border: "1px solid color-mix(in srgb, var(--teal) 35%, transparent)",
          borderRadius: 8,
          background: "color-mix(in srgb, var(--teal) 5%, transparent)",
          padding: 12,
        }}
      >
        <Descriptions
          column={1}
          size="small"
          bordered
          items={[
            {
              key: "presence",
              label: "PEM Status",
              children: hasPem ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Pill tone="green">Valid PEM structure</Pill>
                  {blockLabels.map((lbl) => (
                    <Pill key={lbl} tone="neutral">
                      <Mono>{lbl}</Mono>
                    </Pill>
                  ))}
                </span>
              ) : (
                <Pill tone="amber">No PEM headers detected</Pill>
              ),
            },
            {
              key: "certs",
              label: "Certificate Chain",
              children: (
                <Mono>
                  {info.certCount} certificate block{info.certCount === 1 ? "" : "s"} ·{" "}
                  {formatSize(info.byteSize)}
                  {leafDer ? ` (leaf DER: ${formatSize(leafDer.length)})` : ""}
                </Mono>
              ),
            },
            ...(fingerprint
              ? [
                  {
                    key: "sha256",
                    label: "Leaf SHA-256 Fingerprint",
                    children: (
                      <button
                        type="button"
                        className="copyable mono"
                        style={{ wordBreak: "break-all", textAlign: "left" }}
                        onClick={() => onCopy(fingerprint, "SHA-256 fingerprint")}
                      >
                        <span>{fingerprint}</span>
                        <CopyOutlined />
                      </button>
                    ),
                  },
                ]
              : []),
            {
              key: "private-key",
              label: "Private Key (tls.key)",
              children:
                info.keyBytes != null ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Pill tone="coral">{info.keyHeader ?? "Present"}</Pill>
                    <span className="mono dim">{formatSize(info.keyBytes)} (masked below)</span>
                  </span>
                ) : (
                  <span className="dim">Not present in Secret</span>
                ),
            },
          ]}
        />
      </div>
    </div>
  );
}

interface DockerRegistryRow {
  key: string;
  registry: string;
  username: string;
  password: string;
}

function parseDockerConfigAuths(b64: string): DockerRegistryRow[] {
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

interface SecretEntry {
  key: string;
  base64: string;
  decoded: string;
  bytes: number;
  isBinary: boolean;
}

type SecretMode = "decoded" | "base64";
const SECRET_SECTIONS = ["sec-docker"] as const;

export function SecretDataTab({ detail, cluster, onCopy }: KubeDetailTabProps) {
  const { message } = App.useApp();
  const save = useSaveFile();
  const { section } = useSections("k8s.secret.data", SECRET_SECTIONS);
  const [mode, setMode] = useState<SecretMode>("decoded");
  const [revealedKeys, setRevealedKeys] = useState<string[]>([]);
  const [revealedData, setRevealedData] = useState<{
    id: string;
    data: Record<string, string>;
  } | null>(null);
  const [revealing, setRevealing] = useState(false);

  const secretType = asString(detail.object.type, "Opaque");
  const redactedData = useMemo(() => asStringRecord(detail.object.data), [detail.object.data]);
  const valuesLoaded = revealedData?.id === detail.id;
  const rawData = revealedData && valuesLoaded ? revealedData.data : redactedData;

  const ensureData = async (): Promise<boolean> => {
    if (valuesLoaded) return true;
    setRevealing(true);
    try {
      const object = await revealKubeSecret({
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        kind: detail.kind,
        apiVersion: detail.apiVersion,
        namespace: detail.namespace,
        name: detail.name,
      });
      setRevealedData({ id: detail.id, data: asStringRecord(object.data) });
      return true;
    } catch (err) {
      message.error(toError(err).message);
      return false;
    } finally {
      setRevealing(false);
    }
  };

  const entries = useMemo<SecretEntry[]>(() => {
    return Object.entries(rawData)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, b64]) => {
        const dec = decodeBase64Utf8(b64);
        return {
          key,
          base64: b64,
          decoded: dec.text,
          bytes: dec.bytes,
          isBinary: dec.isBinary,
        };
      });
  }, [rawData]);

  const tlsInfo = useMemo<ParsedPemInfo | null>(() => {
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
  }, [secretType, rawData]);

  const dockerAuths = useMemo<DockerRegistryRow[]>(() => {
    if (secretType !== "kubernetes.io/dockerconfigjson" || !rawData[".dockerconfigjson"]) {
      return [];
    }
    return parseDockerConfigAuths(rawData[".dockerconfigjson"]);
  }, [secretType, rawData]);

  const keyId = (k: string) => `${detail.id}::${k}`;
  const isRevealed = (k: string) => revealedKeys.includes(keyId(k));
  const toggleKey = async (k: string) => {
    const id = keyId(k);
    const currentlyRevealed = revealedKeys.includes(id);
    if (currentlyRevealed) {
      setRevealedKeys((prev) => prev.filter((x) => x !== id));
      return;
    }
    if (!(await ensureData())) return;
    setRevealedKeys((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const allKeyIds = entries.map((e) => keyId(e.key));
  const allRevealed = entries.length > 0 && allKeyIds.every((id) => revealedKeys.includes(id));

  const toggleAll = async () => {
    if (allRevealed) {
      setRevealedKeys((prev) => prev.filter((id) => !allKeyIds.includes(id)));
      return;
    }
    if (!(await ensureData())) return;
    setRevealedKeys((prev) => [...new Set([...prev, ...allKeyIds])]);
  };

  const dockerColumns: ColumnsType<DockerRegistryRow> = [
    {
      title: "Registry Host",
      dataIndex: "registry",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Username",
      dataIndex: "username",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Password",
      dataIndex: "password",
      render: (value: string, row) => {
        if (!value) return <span className="dim">—</span>;
        const regKey = `registry:${row.registry}`;
        const shown = isRevealed(regKey) || isRevealed(".dockerconfigjson");
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span className={`mono${shown ? "" : " dim"}`}>{shown ? value : "••••••••••••"}</span>
            <Button
              type="text"
              size="small"
              aria-label={shown ? "Hide password" : "Reveal password"}
              icon={shown ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              onClick={() => toggleKey(regKey)}
            />
            <Tooltip title="Copy password">
              <Button
                type="text"
                size="small"
                aria-label={`Copy password for ${row.registry}`}
                icon={<CopyOutlined />}
                onClick={() => onCopy(value, `${row.registry} password`)}
              />
            </Tooltip>
          </span>
        );
      },
    },
  ];

  return (
    <div className="tab-stack">
      <Alert
        type="info"
        showIcon
        icon={<LockOutlined />}
        title="Secret values are masked by default"
        description="Secret data is redacted by the backend; values load only when you reveal them and stay masked in the UI until then."
      />

      {tlsInfo ? (
        <TlsCertificateCard
          key={detail.id}
          secretName={detail.name}
          info={tlsInfo}
          onCopy={onCopy}
          onSave={(filename, contents) => void save(filename, (dest) => saveTextToFile(dest, contents))}
        />
      ) : null}

      {dockerAuths.length > 0 ? (
        <Section
          id="sec-docker"
          title="Registry Credentials (.dockerconfigjson)"
          {...section}
          extra={
            <span className="dim note">
              {dockerAuths.length} registr{dockerAuths.length === 1 ? "y" : "ies"}
            </span>
          }
        >
          <Table<DockerRegistryRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={dockerAuths}
            columns={dockerColumns}
            scroll={{ x: "max-content" }}
          />
        </Section>
      ) : null}

      <div className="card">
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <h3 className="section-title" style={{ margin: 0 }}>
            Secret Keys
          </h3>
          <Pill tone="coral">{secretType}</Pill>
          <span className="dim note">
            {entries.length} key{entries.length === 1 ? "" : "s"}
          </span>
          <span className="spacer" />
          <Segmented
            size="small"
            value={mode}
            onChange={(v) => setMode(v as SecretMode)}
            options={[
              { label: "Decoded", value: "decoded" },
              { label: "Base64", value: "base64" },
            ]}
          />
          <Button
            size="small"
            icon={allRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            loading={revealing}
            disabled={entries.length === 0}
            onClick={() => void toggleAll()}
          >
            {allRevealed ? "Mask all" : "Reveal all"}
          </Button>
        </div>

        {entries.length === 0 ? (
          <Empty description="This Secret has no data entries" />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {entries.map((entry) => {
              const shown = isRevealed(entry.key);
              const text = mode === "base64" || entry.isBinary ? entry.base64 : entry.decoded;
              return (
                <div key={entry.key} className="card subtle" style={{ padding: 12 }}>
                  <div className="toolbar" style={{ marginBottom: 8 }}>
                    <span className="mono" style={{ color: "var(--paper)", fontWeight: 510 }}>
                      {entry.key}
                    </span>
                    <span className="mono dim" style={{ fontSize: 12 }}>
                      {formatSize(entry.bytes)}
                    </span>
                    {entry.isBinary ? <Pill tone="lav">binary (base64)</Pill> : null}
                    <span className="spacer" />
                    <Button
                      type="text"
                      size="small"
                      icon={shown ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                      disabled={revealing}
                      onClick={() => void toggleKey(entry.key)}
                    >
                      {shown ? "Hide" : "Reveal"}
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      disabled={!shown}
                      onClick={() => onCopy(text, entry.key)}
                    >
                      Copy
                    </Button>
                  </div>
                  <pre style={PREVIEW_STYLE}>
                    {shown ? (
                      text || <span className="dim">(empty)</span>
                    ) : (
                      <span className="dim">{MASK_TEXT} (masked — click Reveal to inspect)</span>
                    )}
                  </pre>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * UsedByTab (reused by ConfigMap, Secret, PVC, ServiceAccount)
 * ------------------------------------------------------------------ */

export function UsedByTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const consumers = detail.related.consumers;
  const isPvc = detail.kind === "PVC" || detail.kind === "PersistentVolumeClaim";

  const columns: ColumnsType<KubeConsumer> = [
    {
      title: "Consumer",
      key: "consumer",
      render: (_, row) => (
        <ObjectLink
          kind={row.kind}
          namespace={row.namespace}
          name={row.name}
          label={`${row.kind}/${row.name}`}
          onNavigate={onNavigateObject}
        />
      ),
    },
    {
      title: "Mechanism",
      dataIndex: "mechanism",
      width: 170,
      render: (value: string) => <Pill tone="lav">{value}</Pill>,
    },
    {
      title: "Container / Scope",
      dataIndex: "container",
      width: 175,
      render: (value: string | null) =>
        value ? <span className="mono muted">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Details",
      dataIndex: "detail",
      render: (value: string) =>
        value ? <span className="muted">{value}</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">
          {isPvc ? "Pods Mounting This Claim" : "Consumers Referencing This Object"}
        </h3>
        <span className="dim note">
          {consumers.length} reference{consumers.length === 1 ? "" : "s"}
        </span>
      </div>
      <Table<KubeConsumer>
        size="small"
        rowKey={(row, idx) =>
          `${row.kind}/${row.namespace}/${row.name}:${row.mechanism}:${row.container ?? ""}:${idx ?? 0}`
        }
        pagination={false}
        dataSource={consumers}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty
              description={`No workloads, Pods, or Ingresses reference this ${kindLabel(detail.kind)}.`}
            />
          ),
        }}
      />
    </div>
  );
}
