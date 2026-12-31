import {
  Alert,
  Button,
  Checkbox,
  Input,
  InputNumber,
  Segmented,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
} from "antd";
import { CloudDownloadOutlined, DeleteOutlined, ReloadOutlined } from "../../components/icons";
import { CopyButton, Pill, ShortcutBadge, StateDot, StateTag } from "../../components/ui";
import { useAppearanceStore } from "../../stores/appearanceStore";
import { makeKubeEdge, makeKubeNode } from "../../test/fixtures/kube";
import { getTheme, THEMES } from "../../theme/antdTheme";
import type { KubeSnapshot } from "../../types/kubernetes";
import KubeGraph from "../kubernetes/KubeGraph";
import {
  DependenciesDemo,
  EnvDemo,
  ExecDemo,
  FilesDemo,
  GroupLogsDemo,
  LogsDemo,
  MonitorDemo,
} from "./GalleryDemos";

const PILL_TONES = ["neutral", "green", "coral", "amber", "violet", "lav", "teal"] as const;

const snapshot: KubeSnapshot = {
  namespaces: ["default"],
  nodes: [
    makeKubeNode({ kind: "Service", name: "web", state: null, subtitle: "ClusterIP · 10.96.0.12" }),
    makeKubeNode({
      kind: "Deployment",
      name: "web",
      state: null,
      ready: 2,
      desired: 2,
      subtitle: "2/2 ready",
      details: [{ label: "Strategy", value: "RollingUpdate", mono: false }],
    }),
    makeKubeNode({ kind: "ReplicaSet", name: "web-7d9f", state: null, subtitle: "2 replicas" }),
    makeKubeNode({ kind: "Pod", name: "web-7d9f-abcde", state: "Running", node: "minikube" }),
    makeKubeNode({ kind: "ConfigMap", name: "web-config", state: null, subtitle: "2 keys" }),
  ],
  edges: [
    makeKubeEdge({
      from: "Service/default/web",
      to: "Deployment/default/web",
      family: "target",
      mechanism: "label selector",
    }),
    makeKubeEdge({ from: "Deployment/default/web", to: "ReplicaSet/default/web-7d9f" }),
    makeKubeEdge({ from: "ReplicaSet/default/web-7d9f", to: "Pod/default/web-7d9f-abcde" }),
    makeKubeEdge({
      from: "Pod/default/web-7d9f-abcde",
      to: "ConfigMap/default/web-config",
      family: "use",
      mechanism: "envFrom",
    }),
  ],
  warnings: ["metrics-server not installed", "1 pod restarted in the last hour"],
};

const tableRows = [
  { key: "web-7d9f-abcde", name: "web-7d9f-abcde", state: "Running", age: "2d" },
  { key: "worker-5c4b", name: "worker-5c4b", state: "Exited", age: "5h" },
  { key: "cron-29001", name: "cron-29001", state: "Paused", age: "12m" },
];

export default function ComponentGallery() {
  const themeId = useAppearanceStore((state) => state.themeId);
  const setThemeId = useAppearanceStore((state) => state.setThemeId);
  const theme = getTheme(themeId);
  const sortedThemes = [...THEMES].toSorted((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="gallery">
      <header className="gallery-header">
        <div>
          <h1 className="gallery-title">Component gallery</h1>
          <div className="dim" style={{ fontSize: 12 }}>
            {theme.description}
          </div>
        </div>
        <div className="gallery-row">
          <Select
            aria-label="Theme"
            style={{ width: 240 }}
            value={themeId}
            onChange={setThemeId}
            options={sortedThemes.map((t) => ({ value: t.id, label: t.name }))}
          />
        </div>
      </header>

      <div className="gallery-grid">
        <section className="card gallery-card">
          <div className="section-title">Buttons</div>
          <div className="gallery-row">
            <Button type="primary">Primary</Button>
            <Button>Default</Button>
            <Button type="dashed">Dashed</Button>
            <Button type="text">Text</Button>
            <Button type="link">Link</Button>
            <Button danger>Danger</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="gallery-row">
            <Button size="small">Small</Button>
            <Button size="middle">Middle</Button>
            <Button size="large">Large</Button>
            <CopyButton text="sha256:abc123" what="Image digest" />
          </div>
          <div className="gallery-row">
            <Tooltip title="Refresh">
              <Button aria-label="Refresh" icon={<ReloadOutlined />} />
            </Tooltip>
            <Tooltip title="Pull image">
              <Button type="primary" aria-label="Pull image" icon={<CloudDownloadOutlined />} />
            </Tooltip>
            <Tooltip title="Delete">
              <Button danger aria-label="Delete" icon={<DeleteOutlined />} />
            </Tooltip>
            <Tooltip title="Refresh">
              <Button type="text" aria-label="Refresh text" icon={<ReloadOutlined />} />
            </Tooltip>
          </div>
        </section>

        <section className="card gallery-card">
          <div className="section-title">Form controls</div>
          <div className="gallery-stack">
            <Input placeholder="Text input" />
            <Input.Search placeholder="Search" />
            <Input.Password placeholder="Password" />
            <div className="gallery-row">
              <Select
                style={{ width: 200 }}
                defaultValue="running"
                options={[
                  { value: "running", label: "running" },
                  { value: "exited", label: "exited" },
                ]}
              />
              <Select
                mode="multiple"
                style={{ width: 240 }}
                defaultValue={["Pod", "Service"]}
                options={[
                  { value: "Pod", label: "Pod" },
                  { value: "Service", label: "Service" },
                  { value: "Deployment", label: "Deployment" },
                ]}
              />
            </div>
            <div className="gallery-row">
              <InputNumber defaultValue={3} min={0} />
              <Switch defaultChecked />
              <Checkbox defaultChecked>Follow logs</Checkbox>
            </div>
            <Segmented options={["Overview", "Logs", "YAML"]} defaultValue="Overview" />
          </div>
        </section>

        <section className="card gallery-card">
          <div className="section-title">Status</div>
          <div className="gallery-row">
            <StateTag state="running" />
            <StateTag state="exited" />
            <StateTag state="paused" />
            <StateTag state="created" />
          </div>
          <div className="gallery-row">
            <StateDot state="running" />
            <StateDot state="exited" />
            <StateDot state="paused" />
            <StateDot state="restarting" size={14} />
          </div>
          <div className="gallery-row">
            {PILL_TONES.map((tone) => (
              <Pill key={tone} tone={tone}>
                {tone}
              </Pill>
            ))}
          </div>
          <div className="gallery-row">
            <Tag>Default</Tag>
            <Tag color="green">Green</Tag>
            <Tag color="red">Red</Tag>
            <Tag color="blue">Blue</Tag>
            <ShortcutBadge />
          </div>
        </section>

        <section className="card gallery-card">
          <div className="section-title">Tooltips</div>
          <div className="gallery-row">
            <Tooltip title="Plain tooltip">
              <Button>Hover me</Button>
            </Tooltip>
            <Tooltip
              title={
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div>
                    <ShortcutBadge>Shift + Scroll</ShortcutBadge> to pan horizontally
                  </div>
                  <div>
                    <ShortcutBadge>Drag</ShortcutBadge> to pan
                  </div>
                </div>
              }
            >
              <Button>Shortcut tooltip</Button>
            </Tooltip>
            <Tooltip
              title={
                <div className="k8s-warn-list">
                  {snapshot.warnings.map((warning) => (
                    <div key={warning}>{warning}</div>
                  ))}
                </div>
              }
            >
              <span className="k8s-warn">{snapshot.warnings.length} warnings</span>
            </Tooltip>
          </div>
        </section>

        <section className="card gallery-card">
          <div className="section-title">Alerts</div>
          <div className="gallery-stack">
            <Alert type="info" showIcon title="Info alert" description="Something to know." />
            <Alert type="success" showIcon title="Success alert" />
            <Alert type="warning" showIcon title="Warning alert" />
            <Alert type="error" showIcon title="Error alert" />
          </div>
        </section>

        <section className="card gallery-card">
          <div className="section-title">Table and text</div>
          <Table
            size="small"
            pagination={false}
            dataSource={tableRows}
            columns={[
              { title: "Name", dataIndex: "name", className: "mono" },
              {
                title: "State",
                dataIndex: "state",
                render: (state: string) => <StateTag state={state.toLowerCase()} />,
              },
              { title: "Age", dataIndex: "age" },
            ]}
          />
          <div className="gallery-stack" style={{ marginTop: 12 }}>
            <div className="dim">Dim secondary text</div>
            <div className="mono">mono text: registry.k8s.io/coredns/coredns:v1.11.1</div>
            <div className="truncate" style={{ maxWidth: 240 }}>
              A very long single-line value that should truncate with an ellipsis when it does not fit
            </div>
          </div>
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Logs tab</div>
          <LogsDemo />
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Group logs tab</div>
          <GroupLogsDemo />
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Files and folder tree</div>
          <FilesDemo />
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Monitor charts</div>
          <MonitorDemo />
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Exec terminal</div>
          <ExecDemo />
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Dependency graph</div>
          <div className="card">
            <DependenciesDemo />
          </div>
        </section>

        <section className="gallery-block gallery-card-wide">
          <div className="section-title">Environment variables</div>
          <EnvDemo />
        </section>

        <section className="card gallery-card gallery-card-wide">
          <div className="section-title">Kubernetes graph</div>
          <div className="gallery-graph panel">
            <div className="k8s-panel-body">
              <KubeGraph
                snapshot={snapshot}
                namespaces={["default"]}
                grouped={false}
                hiddenKinds={new Set()}
                selectedId={null}
                onSelect={() => {}}
                onOpen={() => {}}
                onClear={() => {}}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
