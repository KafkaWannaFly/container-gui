import { Button, Empty, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CopyOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  SearchOutlined,
} from "../../../../components/icons";
import { Section, type useSections } from "../../../../components/Section";
import { Pill, SearchInput, type useSearch } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import { type EnvVarRow, MASK } from "./helpers";

type SectionProps = ReturnType<typeof useSections>["section"];
type SearchState = ReturnType<typeof useSearch>;

function buildEnvColumns({
  search,
  revealed,
  toggleReveal,
  namespace,
  onNavigateObject,
  onCopy,
}: {
  search: SearchState;
  revealed: string[];
  toggleReveal: (key: string) => void;
  namespace: string | null;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
  onCopy: KubeDetailTabProps["onCopy"];
}): ColumnsType<EnvVarRow> {
  return [
    {
      title: "Container",
      dataIndex: "container",
      width: 140,
      render: (v: string) => <span className="mono dim">{search.highlight(v)}</span>,
    },
    {
      title: "Variable",
      dataIndex: "name",
      width: 220,
      render: (v: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {search.highlight(v)}
        </span>
      ),
    },
    {
      title: "Value",
      dataIndex: "value",
      render: (v: string, row) => {
        const isHidden = row.secret && !revealed.includes(row.key);
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              className={`mono env-val truncate${isHidden ? " dim" : ""}`}
              title={isHidden ? "Masked secret" : v}
            >
              {isHidden ? MASK : v ? search.highlight(v) : <span className="dim">(empty)</span>}
            </span>
            {row.secret ? (
              <Tooltip title={isHidden ? "Reveal" : "Hide"}>
                <Button
                  type="text"
                  size="small"
                  aria-label={isHidden ? `Reveal ${row.name}` : `Hide ${row.name}`}
                  icon={isHidden ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                  onClick={() => toggleReveal(row.key)}
                />
              </Tooltip>
            ) : null}
          </span>
        );
      },
    },
    {
      title: "Source",
      key: "source",
      width: 240,
      render: (_, row) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Pill tone={row.sourceTone}>{row.sourceKind}</Pill>
          {row.refKind && row.refName ? (
            <ObjectRefLink
              kind={row.refKind}
              name={row.refName}
              label={search.highlight(row.refName)}
              onClick={() => onNavigateObject(row.refKind!, namespace, row.refName!)}
            />
          ) : null}
        </span>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 48,
      align: "right",
      render: (_, row) => (
        <Tooltip title={row.sourceKind === "literal" ? "Copy KEY=value" : "Copy reference"}>
          <Button
            type="text"
            size="small"
            aria-label={`Copy ${row.name}`}
            icon={<CopyOutlined />}
            onClick={() => onCopy(row.copyValue, row.name)}
          />
        </Tooltip>
      ),
    },
  ];
}

export function PodEnvSection({
  allEnvCount,
  filteredEnv,
  secretKeys,
  allSecretsRevealed,
  revealed,
  onSetRevealed,
  onToggleReveal,
  search,
  namespace,
  section,
  onNavigateObject,
  onCopy,
}: {
  allEnvCount: number;
  filteredEnv: EnvVarRow[];
  secretKeys: string[];
  allSecretsRevealed: boolean;
  revealed: string[];
  onSetRevealed: (next: string[]) => void;
  onToggleReveal: (key: string) => void;
  search: SearchState;
  namespace: string | null;
  section: SectionProps;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
  onCopy: KubeDetailTabProps["onCopy"];
}) {
  const columns = buildEnvColumns({
    search,
    revealed,
    toggleReveal: onToggleReveal,
    namespace,
    onNavigateObject,
    onCopy,
  });

  return (
    <Section
      id="pod-env"
      title="Environment Variables"
      extra={<span className="note dim">{allEnvCount}</span>}
      {...section}
    >
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <SearchInput
          {...search.inputProps}
          placeholder="Filter variables, containers, or sources…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 320 }}
        />
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          {filteredEnv.length} of {allEnvCount}
        </span>
        {secretKeys.length > 0 ? (
          <Button
            size="small"
            icon={allSecretsRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            onClick={() => onSetRevealed(allSecretsRevealed ? [] : secretKeys)}
          >
            {allSecretsRevealed ? "Hide secrets" : "Reveal secrets"}
          </Button>
        ) : null}
      </div>

      {filteredEnv.length ? (
        <Table<EnvVarRow>
          size="small"
          rowKey="key"
          pagination={filteredEnv.length > 100 ? { pageSize: 100, size: "small" } : false}
          dataSource={filteredEnv}
          scroll={{ x: "max-content" }}
          columns={columns}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            allEnvCount
              ? "No environment variables match the current filter."
              : "No environment variables configured on this Pod."
          }
        />
      )}
    </Section>
  );
}
