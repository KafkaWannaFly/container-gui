import { Button, Select, Tooltip } from "antd";
import { ReloadOutlined } from "../../../components/icons";
import { SearchInput, type useSearch } from "../../../components/ui";
import { type FilterAction, filterActions } from "./filterActions";
import { DEFAULT_NAMESPACES } from "./helpers";

export function WorkspaceHeader({
  clusterLabel,
  podsCount,
  readyPods,
  livePodsCount,
  allNamespaces,
  shownNamespaces,
  allPicked,
  systemAction,
  hasSnapshot,
  isFetching,
  canRefresh,
  search,
  onSelectNamespaces,
  onRefresh,
}: {
  clusterLabel: string;
  podsCount: number;
  readyPods: number;
  livePodsCount: number;
  allNamespaces: string[];
  shownNamespaces: string[];
  allPicked: boolean;
  systemAction: FilterAction<string>;
  hasSnapshot: boolean;
  isFetching: boolean;
  canRefresh: boolean;
  search: ReturnType<typeof useSearch>;
  onSelectNamespaces: (values: string[]) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="k8s-head">
      <div className="k8s-title">
        <span className="k8s-sub truncate">
          {clusterLabel}
          {podsCount ? (
            <>
              {" · "}
              <span className={readyPods < livePodsCount ? "k8s-attention" : undefined}>
                {readyPods}/{livePodsCount} pods ready
              </span>
            </>
          ) : null}
        </span>
      </div>
      <span className="spacer" />
      <Select
        mode="multiple"
        className="k8s-filter"
        value={shownNamespaces}
        onChange={onSelectNamespaces}
        popupRender={filterActions(allNamespaces, DEFAULT_NAMESPACES, shownNamespaces, onSelectNamespaces, [
          systemAction,
        ])}
        options={allNamespaces.map((name) => ({ value: name, label: name }))}
        maxTagCount={0}
        maxTagPlaceholder={(omitted) =>
          allPicked
            ? "All namespaces"
            : omitted.length === 1
              ? String(omitted[0]?.value)
              : `Namespaces ${omitted.length}/${allNamespaces.length}`
        }
        placeholder={`Namespaces 0/${allNamespaces.length}`}
        popupMatchSelectWidth={240}
        listHeight={480}
        style={{ width: 190 }}
        aria-label="Namespaces shown"
        disabled={!hasSnapshot}
      />
      <SearchInput {...search.inputProps} placeholder="Search objects" style={{ width: 260 }} />
      <Tooltip title="Refresh snapshot">
        <Button
          type="text"
          aria-label="Refresh snapshot"
          icon={<ReloadOutlined />}
          loading={isFetching}
          disabled={!canRefresh}
          onClick={onRefresh}
        />
      </Tooltip>
    </div>
  );
}
