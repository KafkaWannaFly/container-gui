import { Alert, App, Button, Empty, Segmented, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo, useState } from "react";
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined, LockOutlined } from "../../../../components/icons";
import { Section, useSections } from "../../../../components/Section";
import { Mono, Pill } from "../../../../components/ui";
import { useSaveFile } from "../../../../hooks/useSaveFile";
import { revealKubeSecret, saveTextToFile, toError } from "../../../../services/tauriApi";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import { asString, asStringRecord, type KubeClusterConn, type KubeDetailTabProps } from "../types";
import {
  decodeBase64Utf8,
  type DockerRegistryRow,
  formatSize,
  MASK_TEXT,
  type ParsedPemInfo,
  parseDockerConfigAuths,
  parseTlsSecretInfo,
  type SecretEntry,
} from "./shared";
import { PREVIEW_STYLE } from "./styles";
import { TlsCertificateCard } from "./TlsCertificateCard";

type SecretMode = "decoded" | "base64";
const SECRET_SECTIONS = ["sec-docker"] as const;

function useSecretReveal(detail: KubeObjectDetail, cluster: KubeClusterConn) {
  const { message } = App.useApp();
  const [revealedKeys, setRevealedKeys] = useState<string[]>([]);
  const [revealedData, setRevealedData] = useState<{
    id: string;
    data: Record<string, string>;
  } | null>(null);
  const [revealing, setRevealing] = useState(false);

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

  const toggleAll = async (entryKeys: string[], allRevealed: boolean) => {
    const allKeyIds = entryKeys.map(keyId);
    if (allRevealed) {
      setRevealedKeys((prev) => prev.filter((id) => !allKeyIds.includes(id)));
      return;
    }
    if (!(await ensureData())) return;
    setRevealedKeys((prev) => [...new Set([...prev, ...allKeyIds])]);
  };

  return { rawData, revealing, isRevealed, toggleKey, toggleAll, keyId, revealedKeys };
}

function DockerRegistrySection({
  dockerAuths,
  section,
  isRevealed,
  toggleKey,
  onCopy,
}: {
  dockerAuths: DockerRegistryRow[];
  section: ReturnType<typeof useSections>["section"];
  isRevealed: (key: string) => boolean;
  toggleKey: (key: string) => Promise<void>;
  onCopy: (text: string, label: string) => void;
}) {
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
              onClick={() => void toggleKey(regKey)}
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
  );
}

function SecretKeysCard({
  secretType,
  entries,
  mode,
  setMode,
  allRevealed,
  revealing,
  isRevealed,
  onToggleKey,
  onToggleAll,
  onCopy,
}: {
  secretType: string;
  entries: SecretEntry[];
  mode: SecretMode;
  setMode: (mode: SecretMode) => void;
  allRevealed: boolean;
  revealing: boolean;
  isRevealed: (key: string) => boolean;
  onToggleKey: (key: string) => Promise<void>;
  onToggleAll: () => Promise<void>;
  onCopy: (text: string, label: string) => void;
}) {
  return (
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
          onClick={() => void onToggleAll()}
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
                    onClick={() => void onToggleKey(entry.key)}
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
  );
}

export function SecretDataTab({ detail, cluster, onCopy }: KubeDetailTabProps) {
  const save = useSaveFile();
  const { section } = useSections("k8s.secret.data", SECRET_SECTIONS);
  const [mode, setMode] = useState<SecretMode>("decoded");
  const { rawData, revealing, isRevealed, toggleKey, toggleAll, keyId, revealedKeys } = useSecretReveal(
    detail,
    cluster,
  );

  const secretType = asString(detail.object.type, "Opaque");

  const entries = useMemo<SecretEntry[]>(() => {
    return Object.entries(rawData)
      .toSorted(([a], [b]) => a.localeCompare(b))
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

  const tlsInfo = useMemo<ParsedPemInfo | null>(
    () => parseTlsSecretInfo(secretType, rawData),
    [secretType, rawData],
  );

  const dockerAuths = useMemo<DockerRegistryRow[]>(() => {
    if (secretType !== "kubernetes.io/dockerconfigjson" || !rawData[".dockerconfigjson"]) {
      return [];
    }
    return parseDockerConfigAuths(rawData[".dockerconfigjson"]);
  }, [secretType, rawData]);

  const allKeyIds = entries.map((e) => keyId(e.key));
  const allRevealed = entries.length > 0 && allKeyIds.every((id) => revealedKeys.includes(id));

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
        <DockerRegistrySection
          dockerAuths={dockerAuths}
          section={section}
          isRevealed={isRevealed}
          toggleKey={toggleKey}
          onCopy={onCopy}
        />
      ) : null}

      <SecretKeysCard
        secretType={secretType}
        entries={entries}
        mode={mode}
        setMode={setMode}
        allRevealed={allRevealed}
        revealing={revealing}
        isRevealed={isRevealed}
        onToggleKey={toggleKey}
        onToggleAll={() =>
          toggleAll(
            entries.map((e) => e.key),
            allRevealed,
          )
        }
        onCopy={onCopy}
      />
    </div>
  );
}
