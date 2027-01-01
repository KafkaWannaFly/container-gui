import { Alert, Button, Checkbox, Input, Popover, Space, Tag } from "antd";
import { Fragment, useMemo, useRef, useState } from "react";
import { DownOutlined, RightOutlined, SearchOutlined } from "../../components/icons";
import {
  buildSourcePickerModel,
  defaultCollapsedGroups,
  MAX_STREAM_BUDGET,
  toggleMemberIds,
  type UnifiedLogSource,
} from "./model";

const linkBtnStyle = { padding: 0, height: "auto", fontSize: 12 } as const;

interface SourceScopePickerProps {
  sources: UnifiedLogSource[];
  hiddenSources: string[];
  enabledCount: number;
  maxStreams?: number | null | undefined;
  budgetNotice: string | null;
  onApplyHidden: (nextHidden: string[]) => void;
}

export function SourceScopePicker({
  sources,
  hiddenSources,
  enabledCount,
  maxStreams = MAX_STREAM_BUDGET,
  budgetNotice,
  onApplyHidden,
}: SourceScopePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const initializedRef = useRef(false);

  const hiddenSet = useMemo(() => new Set(hiddenSources), [hiddenSources]);
  const model = useMemo(() => buildSourcePickerModel(sources, query), [sources, query]);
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
      setCollapsed(defaultCollapsedGroups(sources, hiddenSet));
    }
    setOpen(nextOpen);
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

  const renderLeaf = (src: UnifiedLogSource) => (
    <div key={src.id} className="lg-tree-row" style={{ paddingLeft: 16 }}>
      <Checkbox
        {...checkboxState([src.id])}
        onChange={() => applyMemberToggle([src.id])}
        aria-label={`Show logs from ${src.origin}`}
      />
      <Button
        type="text"
        className="lg-tree-main"
        title={`${src.origin} · ${src.state ?? ""}`}
        onClick={() => applyMemberToggle([src.id])}
      >
        <span className="lg-kind-dot" style={{ background: src.color }} />
        <span className="truncate">{src.label}</span>
        <span className="lg-tree-sub">{src.pickerSub}</span>
      </Button>
    </div>
  );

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
        {model.groups.length > 0 ? (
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
                  <Button
                    type="text"
                    className="lg-tree-caret"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${group.title}`}
                    icon={
                      <RightOutlined
                        style={{
                          fontSize: 11,
                          transform: expanded ? "rotate(90deg)" : undefined,
                          transition: "transform 0.12s ease",
                        }}
                      />
                    }
                    onClick={() =>
                      setCollapsed((prevSet) => {
                        const next = new Set(prevSet);
                        if (next.has(group.key)) next.delete(group.key);
                        else next.add(group.key);
                        return next;
                      })
                    }
                  />
                  <Checkbox
                    {...checkboxState(memberIds)}
                    onChange={() => applyMemberToggle(memberIds)}
                    aria-label={`Toggle ${group.chip} ${group.title}`}
                  />
                  <Button type="text" className="lg-tree-main" onClick={() => applyMemberToggle(memberIds)}>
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
                  </Button>
                </div>
                {expanded ? (
                  <div className="lg-tree-children">{group.members.map((m) => renderLeaf(m))}</div>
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
        {maxStreams !== null ? (
          <div className="lg-budget-track">
            <span
              style={{
                display: "block",
                height: "100%",
                borderRadius: 99,
                width: `${Math.min(100, (enabledCount / maxStreams) * 100)}%`,
                background: enabledCount / maxStreams >= 0.8 ? "var(--amber)" : "var(--teal)",
              }}
            />
          </div>
        ) : null}
        <span className="mono dim" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
          {maxStreams !== null
            ? `${enabledCount} / ${maxStreams} streams`
            : `${enabledCount} streams (no limit)`}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Space size={12}>
          <Button type="link" size="small" style={linkBtnStyle} onClick={() => applyPreset("all")}>
            All
          </Button>
          <Button
            type="link"
            size="small"
            style={linkBtnStyle}
            onClick={() => onApplyHidden(sources.map((s) => s.id))}
          >
            None
          </Button>
        </Space>
        <Space size={12}>
          {searching && model.visibleMembers.length > 0 ? (
            <Button
              type="link"
              size="small"
              style={linkBtnStyle}
              onClick={() => {
                const mergedHidden = new Set(hiddenSet);
                for (const m of model.visibleMembers) mergedHidden.delete(m.id);
                onApplyHidden(sources.filter((s) => mergedHidden.has(s.id)).map((s) => s.id));
              }}
            >
              Select {model.visibleMembers.length} matches
            </Button>
          ) : null}
          {model.expandableKeys.length > 0 ? (
            <Button
              type="link"
              size="small"
              style={linkBtnStyle}
              disabled={searching}
              onClick={handleCollapseAll}
            >
              {allCollapsed ? "Expand all" : "Collapse all"}
            </Button>
          ) : null}
        </Space>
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
      <Button
        style={{ width: 160, justifyContent: "space-between" }}
        aria-label="Log sources shown"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="truncate">
          {allOn ? "Sources all" : `Sources ${enabledCount}/${sources.length}`}
        </span>
        <DownOutlined style={{ fontSize: 11, color: "var(--ash)" }} />
      </Button>
    </Popover>
  );
}
