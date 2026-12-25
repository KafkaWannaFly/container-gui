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
import { applyKubeObject, saveTextToFile, toError } from "../../../services/tauriApi";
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

  if (detail.id !== lastId) {
    setLastId(detail.id);
    setEditing(false);
    setDraft("");
    setValidationError(null);
  }

  const text = useMemo(
    () => formatManifest(detail.object, fmt, { hideStatus, hideManaged }),
    [detail.object, fmt, hideStatus, hideManaged],
  );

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

        <Tooltip title={`Copy ${fmt.toUpperCase()}`}>
          <Button
            size="small"
            icon={<CopyOutlined />}
            onClick={() => onCopy(activeText, `${fmt.toUpperCase()} manifest`)}
          >
            Copy
          </Button>
        </Tooltip>

        <Tooltip title={`Save ${saveName}`}>
          <Button
            size="small"
            icon={<DownloadOutlined />}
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
          <Button size="small" icon={<CodeOutlined />} onClick={startEdit}>
            Edit
          </Button>
        )}
      </div>

      {validationError ? (
        <Alert
          type="error"
          showIcon
          closable={{ onClose: () => setValidationError(null) }}
          title="Manifest validation / apply error"
          description={validationError}
          style={{ marginBottom: 12 }}
        />
      ) : null}

      {editing ? (
        <textarea
          className="code-view"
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
        <div className="df-view">
          <CodeView value={text} language={fmt} wrap={wrap} />
        </div>
      )}
    </div>
  );
}
