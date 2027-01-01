import { Alert, Button, Checkbox, Input, Popover, Segmented, Tag } from "antd";
import { Fragment, useMemo, useRef, useState } from "react";
import { DownOutlined, RightOutlined, SearchOutlined } from "../../components/icons";
import {
  buildSourcePickerModel,
  defaultCollapsedGroups,
  type GroupByMode,
  MAX_STREAM_BUDGET,
  toggleMemberIds,
  type UnifiedLogSource,
} from "./model";

interface SourceScopePickerProps {
  sources: UnifiedLogSource[];
  hiddenSources: string[];
  enabledCount: number;
  budgetNotice: string | null;
  onApplyHidden: (nextHidden: string[]) => void;
}

const GROUP_OPTIONS = [
  { label: "Project / Namespace", value: "scope" },
  { label: "Workload", value: "workload" },
  { label: "Flat", value: "flat" },
];

export function SourceScopePicker({
  sources,
  hiddenSources,
  enabledCount,
  budgetNotice,
  onApplyHidden,
}: SourceScopePickerProps) {
  const [open, setOpen] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupByMode>("scope");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const initializedRef = useRef(false);

  const hiddenSet = useMemo(() => new Set(hiddenSources), [hiddenSources]);
  const model = useMemo(() => buildSourcePickerModel(sources, groupBy, query), [sources, groupBy, query]);
  const searching = Boolean(model.query);

  const applyMemberToggle = (memberIds: string[]) => {
    const nextHiddenSet = toggleMemberIds(hiddenSet, memberIds);
    onApplyHidden(sources.filter((s) => nextHiddenSet.has(s.id)).map((s) => s.id));
  };

  const applyPreset = (preset: "all" | "docker" | "k8s") => {
    const next = preset === "all" ? [] : sources.filter((s) => s.kind !== preset).map((s) => s.id);
    onApplyHidden(next);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen && !initializedRef.current) {
      initializedRef.current = true;
      setCollapsed(defaultCollapsedGroups(sources, hiddenSet, "scope"));
    }
    setOpen(nextOpen);
  };

  const handleGroupByChange = (value: string) => {
    const next = value as GroupByMode;
    setGroupBy(next);
    if (next !== "flat") setCollapsed(defaultCollapsedGroups(sources, hiddenSet, next));
  };

  const isExpanded = (key: string) => searching || !collapsed.has(key);

  const allCollapsed = model.expandableKeys.length > 0 && model.expandableKeys.every((k) => collapsed.has(k));

  const handleCollapseAll = () => {
    if (searching) return;
    setCollapsed((prev) => {
      const next = new Set(prev);
      for (const key of model.expandableKeys) {
        if (allCollapsed) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const checkboxState = (ids: string[]) => {
    const on = ids.reduce((n, id) => n + (hiddenSet.has(id) ? 0 : 1), 0);
    return { checked: ids.length > 0 && on === ids.length, indeterminate: on > 0 && on < ids.length };
  };

  const allOn = enabledCount === sources.length && sources.length > 0;
  const dockerIds = sources.filter((s) => s.kind === "docker").map((s) => s.id);
  const k8sIds = sources.filter((s) => s.kind === "k8s").map((s) => s.id);
  const dockerOnly =
    dockerIds.length > 0 &&
    dockerIds.every((id) => !hiddenSet.has(id)) &&
    k8sIds.every((id) => hiddenSet.has(id));
  const k8sOnly =
    k8sIds.length > 0 &&
    k8sIds.every((id) => !hiddenSet.has(id)) &&
    dockerIds.every((id) => hiddenSet.has(id));

  const renderLeaf = (src: UnifiedLogSource, flat: boolean) => {
    const label = model.mode === "workload" ? src.workloadLabel : src.label;
    const sub = flat
      ? src.kind === "docker"
        ? src.scopeKind === "compose"
          ? `compose:${src.scopeName}`
          : "standalone"
        : `ns:${src.namespace}`
      : model.mode === "workload"
        ? src.kind === "docker"
          ? src.pickerSub
          : (src.namespace ?? "")
        : src.pickerSub;
    return (
      <div key={src.id} className="lg-tree-row" style={{ paddingLeft: flat ? 28 : 16 }}>
        <Checkbox
          {...checkboxState([src.id])}
          onChange={() => applyMemberToggle([src.id])}
          aria-label={`Show logs from ${src.origin}`}
        />
        <button
          type="button"
          className="lg-tree-main"
          style={{ fontWeight: 400, color: "var(--mist)" }}
          title={`${src.origin} · ${src.state ?? ""}`}
          onClick={() => applyMemberToggle([src.id])}
        >
          {flat ? (
            <span
              className={`g-kind-badge ${src.kind === "k8s" ? "g-kind-k8s" : "g-kind-docker"}`}
              aria-hidden="true"
            >
              {src.kind === "k8s" ? "K" : "D"}
            </span>
          ) : (
            <span className="lg-kind-dot" style={{ background: src.color }} />
          )}
          <span className="truncate">{label}</span>
          <span className="lg-tree-sub">{sub}</span>
        </button>
      </div>
    );
  };

  const content = (
    <div className="lg-picker-panel">
      <Input
        size="small"
        allowClear
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter containers, pods, scopes…"
        prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
        aria-label="Filter log sources"
      />
      <Segmented
        size="small"
        block
        value={groupBy}
        onChange={handleGroupByChange}
        options={GROUP_OPTIONS}
        aria-label="Group log sources by"
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
        <Button size="small" type={allOn ? "primary" : "default"} onClick={() => applyPreset("all")}>
          All sources
        </Button>
        <Button size="small" type={dockerOnly ? "primary" : "default"} onClick={() => applyPreset("docker")}>
          Docker only
        </Button>
        <Button size="small" type={k8sOnly ? "primary" : "default"} onClick={() => applyPreset("k8s")}>
          K8s only
        </Button>
      </div>

      {budgetNotice ? (
        <Alert type="warning" showIcon title={budgetNotice} className="lg-picker-alert" />
      ) : null}

      <div className="lg-picker-tree">
        {model.mode === "flat" ? (
          model.flatSources.length > 0 ? (
            model.flatSources.map((src) => renderLeaf(src, true))
          ) : (
            <span className="dim" style={{ padding: 16, textAlign: "center", fontSize: 12 }}>
              No sources match “{query}”.
            </span>
          )
        ) : model.groups.length > 0 ? (
          model.groups.map((group, idx) => {
            const expanded = isExpanded(group.key);
            const memberIds = group.members.map((m) => m.id);
            const onCount = memberIds.reduce((n, id) => n + (hiddenSet.has(id) ? 0 : 1), 0);
            const prev = model.groups[idx - 1];
            const sep = prev && prev.kind !== group.kind ? <div className="lg-tree-sep" /> : null;
            return (
              <Fragment key={group.key}>
                {sep}
                <div className="lg-tree-row">
                  <button
                    type="button"
                    className="lg-tree-caret"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${group.title}`}
                    onClick={() =>
                      setCollapsed((prevSet) => {
                        const next = new Set(prevSet);
                        if (next.has(group.key)) next.delete(group.key);
                        else next.add(group.key);
                        return next;
                      })
                    }
                  >
                    <RightOutlined
                      style={{
                        fontSize: 11,
                        transform: expanded ? "rotate(90deg)" : undefined,
                        transition: "transform 0.12s ease",
                      }}
                    />
                  </button>
                  <Checkbox
                    {...checkboxState(memberIds)}
                    onChange={() => applyMemberToggle(memberIds)}
                    aria-label={`Toggle ${group.chip} ${group.title}`}
                  />
                  <button type="button" className="lg-tree-main" onClick={() => applyMemberToggle(memberIds)}>
                    <span className="truncate" style={{ fontWeight: 500 }}>
                      {group.title}
                    </span>
                    <Tag
                      style={{
                        marginInlineEnd: 0,
                        fontSize: 10,
                        lineHeight: "16px",
                        paddingInline: 5,
                        flex: "0 0 auto",
                      }}
                    >
                      {group.chip}
                    </Tag>
                    <span className="lg-tree-count">
                      {group.meta ? (
                        <span className="dim" style={{ marginRight: 6, fontFamily: "var(--font-ui)" }}>
                          {group.meta}
                        </span>
                      ) : null}
                      {onCount}/{group.members.length}
                    </span>
                  </button>
                </div>
                {expanded ? (
                  <div className="lg-tree-children">{group.members.map((m) => renderLeaf(m, false))}</div>
                ) : null}
              </Fragment>
            );
          })
        ) : (
          <span className="dim" style={{ padding: 16, textAlign: "center", fontSize: 12 }}>
            No sources match “{query}”.
          </span>
        )}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          borderTop: "1px solid var(--graphite)",
          paddingTop: 6,
        }}
      >
        <div className="lg-budget-track">
          <span
            style={{
              display: "block",
              height: "100%",
              borderRadius: 99,
              width: `${Math.min(100, (enabledCount / MAX_STREAM_BUDGET) * 100)}%`,
              background: enabledCount / MAX_STREAM_BUDGET >= 0.8 ? "var(--amber)" : "var(--teal)",
            }}
          />
        </div>
        <span className="mono dim" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
          {enabledCount} / {MAX_STREAM_BUDGET} streams
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ display: "inline-flex", gap: 12 }}>
          <button type="button" className="link-btn" onClick={() => applyPreset("all")}>
            All
          </button>
          <button type="button" className="link-btn" onClick={() => onApplyHidden(sources.map((s) => s.id))}>
            None
          </button>
        </span>
        <span style={{ display: "inline-flex", gap: 12 }}>
          {searching && model.visibleMembers.length > 0 ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                const mergedHidden = new Set(hiddenSet);
                for (const m of model.visibleMembers) mergedHidden.delete(m.id);
                onApplyHidden(sources.filter((s) => mergedHidden.has(s.id)).map((s) => s.id));
              }}
            >
              Select {model.visibleMembers.length} matches
            </button>
          ) : null}
          {model.expandableKeys.length > 0 ? (
            <button type="button" className="link-btn" disabled={searching} onClick={handleCollapseAll}>
              {allCollapsed ? "Expand all" : "Collapse all"}
            </button>
          ) : null}
        </span>
      </div>
    </div>
  );

  return (
    <Popover
      content={content}
      styles={{ container: { padding: 10 } }}
      trigger="click"
      placement="bottomLeft"
      open={open}
      onOpenChange={handleOpenChange}
      classNames={{ root: "lg-picker-popover" }}
    >
      <Button style={{ width: 160, justifyContent: "space-between" }} aria-label="Log sources shown">
        <span className="truncate">
          {allOn ? "Sources all" : `Sources ${enabledCount}/${sources.length}`}
        </span>
        <DownOutlined style={{ fontSize: 11, color: "var(--ash)" }} />
      </Button>
    </Popover>
  );
}
