import { Alert, App, Button, Segmented, Switch, Tooltip } from "antd";
import { useMemo, useState } from "react";
import YAML from "yaml";
import CodeView from "../../../components/CodeView";
import {
  CheckOutlined,
  CloseOutlined,
  CodeOutlined,
  CopyOutlined,
  DownloadOutlined,
} from "../../../components/icons";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { applyKubeObject, revealKubeSecret, saveTextToFile, toError } from "../../../services/tauriApi";
import { formatManifest } from "./model";
import type { KubeDetailTabProps } from "./types";

type ManifestFormat = "yaml" | "json";

export default function YamlTab({ detail, cluster, onCopy, onRefresh }: KubeDetailTabProps) {
  const { message } = App.useApp();
  const save = useSaveFile();

  const [fmt, setFmt] = useState<ManifestFormat>("yaml");
  const [hideStatus, setHideStatus] = useState(false);
  const [hideManaged, setHideManaged] = useState(true);
  const [wrap, setWrap] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [lastId, setLastId] = useState(detail.id);
  const [revealed, setRevealed] = useState<{
    id: string;
    object: Record<string, unknown>;
  } | null>(null);
  const [revealing, setRevealing] = useState(false);

  if (detail.id !== lastId) {
    setLastId(detail.id);
    setEditing(false);
    setDraft("");
    setValidationError(null);
    setRevealed(null);
  }

  const isSecret = detail.kind === "Secret";
  const secretRevealed = !isSecret || revealed?.id === detail.id;
  const displayObject = isSecret && revealed?.id === detail.id ? revealed.object : detail.object;

  const text = useMemo(
    () => formatManifest(displayObject, fmt, { hideStatus, hideManaged }),
    [displayObject, fmt, hideStatus, hideManaged],
  );

  const revealValues = async () => {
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
      setRevealed({ id: detail.id, object });
    } catch (err) {
      message.error(toError(err).message);
    } finally {
      setRevealing(false);
    }
  };

  const hideValues = () => {
    setRevealed(null);
    setEditing(false);
    setDraft("");
    setValidationError(null);
  };

  const activeText = editing ? draft : text;
  const saveName = `${detail.name}.${fmt}`;

  const startEdit = () => {
    setDraft(text);
    setValidationError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setValidationError(null);
  };

  const handleApply = async () => {
    let parsed: unknown;
    try {
      parsed = fmt === "yaml" ? YAML.parse(draft) : JSON.parse(draft);
    } catch (err) {
      setValidationError(toError(err).message);
      return;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setValidationError(`Manifest must be a valid ${fmt.toUpperCase()} object.`);
      return;
    }

    setValidationError(null);
    setApplying(true);
    try {
      await applyKubeObject({
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        kind: detail.kind,
        apiVersion: detail.apiVersion,
        namespace: detail.namespace,
        name: detail.name,
        object: parsed as Record<string, unknown>,
      });
      setEditing(false);
      message.success(`Applied manifest to ${detail.kind}/${detail.name}`);
      onRefresh();
    } catch (err) {
      setValidationError(toError(err).message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <Segmented<ManifestFormat>
          size="small"
          value={fmt}
          disabled={editing}
          onChange={(value) => setFmt(value)}
          options={[
            { label: "YAML", value: "yaml" },
            { label: "JSON", value: "json" },
          ]}
        />

        <span className="switch-label">
          <Switch size="small" checked={hideStatus} disabled={editing} onChange={setHideStatus} />
          <span className="muted">Hide status</span>
        </span>

        <span className="switch-label">
          <Switch size="small" checked={hideManaged} disabled={editing} onChange={setHideManaged} />
          <span className="muted">Hide managedFields</span>
        </span>

        <span className="switch-label">
          <Switch size="small" checked={wrap} onChange={setWrap} />
          <span className="muted">Wrap</span>
        </span>

        <span className="spacer" />

        <Tooltip
          title={
            isSecret && !secretRevealed
              ? "Reveal Secret values to copy the full manifest"
              : `Copy ${fmt.toUpperCase()}`
          }
        >
          <Button
            size="small"
            icon={<CopyOutlined />}
            disabled={isSecret && !secretRevealed}
            onClick={() => onCopy(activeText, `${fmt.toUpperCase()} manifest`)}
          >
            Copy
          </Button>
        </Tooltip>

        <Tooltip title={`Save ${saveName}`}>
          <Button
            size="small"
            icon={<DownloadOutlined />}
            disabled={isSecret && !secretRevealed}
            onClick={() => void save(saveName, (dest) => saveTextToFile(dest, activeText))}
          >
            Save
          </Button>
        </Tooltip>

        {editing ? (
          <>
            <Button size="small" icon={<CloseOutlined />} disabled={applying} onClick={cancelEdit}>
              Cancel
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              loading={applying}
              onClick={() => void handleApply()}
            >
              Apply
            </Button>
          </>
        ) : (
          <Tooltip
            title={
              isSecret && !secretRevealed ? "Reveal Secret values before editing the manifest" : undefined
            }
          >
            <Button
              size="small"
              icon={<CodeOutlined />}
              disabled={isSecret && !secretRevealed}
              onClick={startEdit}
            >
              Edit
            </Button>
          </Tooltip>
        )}
      </div>

      {isSecret && !secretRevealed ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title="Secret values are hidden"
          description={
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span>Reveal the Secret to view, copy or edit the manifest with its unmasked data.</span>
              <Button size="small" loading={revealing} onClick={() => void revealValues()}>
                Reveal values
              </Button>
            </div>
          }
        />
      ) : null}

      {isSecret && secretRevealed ? (
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <span className="dim note">Secret values are visible in this manifest.</span>
          <span className="spacer" />
          <Button size="small" onClick={hideValues}>
            Hide values
          </Button>
        </div>
      ) : null}

      {validationError ? (
        <Alert
          type="error"
          showIcon
          closable={{ onClose: () => setValidationError(null) }}
          title="Manifest validation / apply error"
          description={validationError}
          action={
            editing ? (
              <Button
                size="small"
                onClick={() => {
                  setDraft(text);
                  setValidationError(null);
                }}
              >
                Reload latest
              </Button>
            ) : undefined
          }
          style={{ marginBottom: 12 }}
        />
      ) : null}

      {editing ? (
        <textarea
          className="code-view panel"
          aria-label="Edit Kubernetes manifest"
          spellCheck={false}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (validationError) setValidationError(null);
          }}
          style={{
            width: "100%",
            height: "calc(100vh - 330px)",
            minHeight: 360,
            maxHeight: "none",
            resize: "vertical",
            outline: "none",
            whiteSpace: wrap ? "pre-wrap" : "pre",
            wordBreak: wrap ? "break-word" : "normal",
          }}
        />
      ) : (
        <div className="df-view panel">
          <CodeView value={text} language={fmt} wrap={wrap} />
        </div>
      )}
    </div>
  );
}
