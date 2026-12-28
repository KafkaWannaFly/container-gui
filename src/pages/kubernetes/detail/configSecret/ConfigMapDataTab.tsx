import { Button, Empty, Segmented, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { type ReactNode, useMemo, useState } from "react";
import { CopyOutlined, DownloadOutlined, SearchOutlined } from "../../../../components/icons";
import { Pill, SearchInput, useSearch } from "../../../../components/ui";
import { useSaveFile } from "../../../../hooks/useSaveFile";
import { saveTextToFile } from "../../../../services/tauriApi";
import type { KubeDetailTabProps } from "../types";
import { buildConfigMapEntries, type CmEntry, formatDotEnv, formatSize, sanitizeFileName } from "./shared";
import { PREVIEW_STYLE } from "./styles";

type CmView = "entries" | "table" | "env";

function buildConfigMapColumns(
  highlight: (text: string) => ReactNode,
  onCopy: (text: string, label: string) => void,
  onSave: (entry: CmEntry) => void,
): ColumnsType<CmEntry> {
  return [
    {
      title: "Key",
      dataIndex: "key",
      width: 230,
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {highlight(value)}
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
        <span className="mono env-val truncate muted" title={value}>
          {value ? highlight(value.replace(/\r?\n/g, " ↵ ")) : <span className="dim">(empty)</span>}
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
              onClick={() => onSave(row)}
            />
          </Tooltip>
        </span>
      ),
    },
  ];
}

function ConfigMapEntriesList({
  entries,
  highlight,
  onCopy,
  onSave,
}: {
  entries: CmEntry[];
  highlight: (text: string) => ReactNode;
  onCopy: (text: string, label: string) => void;
  onSave: (entry: CmEntry) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {entries.map((entry) => (
        <div key={entry.key} className="card subtle" style={{ padding: 12 }}>
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <span className="mono" style={{ color: "var(--paper)", fontWeight: 510 }}>
              {highlight(entry.key)}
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
            <Button type="text" size="small" icon={<DownloadOutlined />} onClick={() => onSave(entry)}>
              Save
            </Button>
          </div>
          <pre style={PREVIEW_STYLE}>
            {entry.value ? highlight(entry.value) : <span className="dim">(empty)</span>}
            {entry.decodedPreview != null ? (
              <span className="dim">
                {`\n\n# decoded (${entry.bytes} raw bytes): ${entry.decodedPreview}`}
              </span>
            ) : null}
          </pre>
        </div>
      ))}
    </div>
  );
}

export function ConfigMapDataTab({ detail, onCopy }: KubeDetailTabProps) {
  const search = useSearch();
  const save = useSaveFile();
  const [view, setView] = useState<CmView>("entries");

  const allEntries = useMemo<CmEntry[]>(
    () => buildConfigMapEntries(detail.object.data, detail.object.binaryData),
    [detail.object.data, detail.object.binaryData],
  );

  const entries = useMemo(
    () => allEntries.filter((e) => search.matchAny(e.key, e.value, e.decodedPreview ?? "")),
    [allEntries, search],
  );

  const dotEnvText = useMemo(() => formatDotEnv(entries), [entries]);

  const saveEntry = (entry: CmEntry) => {
    const filename = sanitizeFileName(entry.key);
    void save(filename, (dest) => saveTextToFile(dest, entry.value));
  };

  const tableColumns = buildConfigMapColumns(search.highlight, onCopy, saveEntry);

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
        <ConfigMapEntriesList
          entries={entries}
          highlight={search.highlight}
          onCopy={onCopy}
          onSave={saveEntry}
        />
      )}
    </div>
  );
}
