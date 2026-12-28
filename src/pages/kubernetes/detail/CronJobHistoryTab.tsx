import { App, Button, Descriptions, type DescriptionsProps, Empty, Table } from "antd";
import { useMemo } from "react";
import { PlayCircleOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { compactDuration, localTime } from "../../../lib/format";
import type { KubeRelatedJob } from "../../../types/kubernetes";
import { relativeAge } from "../model";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { stateTone } from "./model";
import { asArray, asBool, asNumber, asRecord, asString, type KubeDetailTabProps } from "./types";

/* ============================================================================
 * 5. CronJobHistoryTab (CronJob)
 * ========================================================================== */

const CJ_SECTIONS = ["cj-schedule", "cj-jobs"] as const;

function jobDuration(job: KubeRelatedJob): string {
  if (!job.startedAt) return "—";
  const start = new Date(job.startedAt).getTime();
  if (!Number.isFinite(start)) return "—";
  if (job.completedAt) {
    const end = new Date(job.completedAt).getTime();
    if (Number.isFinite(end)) {
      return `${compactDuration(end - start)} · ${localTime(job.completedAt, "HH:mm:ss")}`;
    }
    return localTime(job.completedAt);
  }
  if (job.active > 0) {
    return `Running (${compactDuration(Date.now() - start)})`;
  }
  return "—";
}

export function CronJobHistoryTab({ detail, onNavigateObject, onAction, actionPending }: KubeDetailTabProps) {
  const { modal } = App.useApp();
  const { section, allClosed, toggleAll } = useSections("k8s-detail.cj-history", CJ_SECTIONS);
  const spec = asRecord(detail.object.spec);
  const status = asRecord(detail.object.status);

  const schedule = asString(spec.schedule) || "—";
  const timeZone = asString(spec.timeZone);
  const suspended = Boolean(asBool(spec.suspend));
  const concurrencyPolicy = asString(spec.concurrencyPolicy) || "Allow";
  const successLimit = asNumber(spec.successfulJobsHistoryLimit) ?? 3;
  const failedLimit = asNumber(spec.failedJobsHistoryLimit) ?? 1;
  const startingDeadline = asNumber(spec.startingDeadlineSeconds);
  const lastScheduleTime = asString(status.lastScheduleTime);
  const lastSuccessfulTime = asString(status.lastSuccessfulTime);
  const activeCount = asArray(status.active).length;

  const jobs = useMemo(
    () =>
      [...detail.related.jobs].toSorted((a, b) => {
        const ta = a.startedAt ? new Date(a.startedAt).getTime() : 0;
        const tb = b.startedAt ? new Date(b.startedAt).getTime() : 0;
        return tb - ta || b.name.localeCompare(a.name);
      }),
    [detail.related.jobs],
  );

  const scheduleItems: DescriptionsProps["items"] = [
    {
      key: "concurrency",
      label: "Concurrency Policy",
      children: <Pill tone="teal">{concurrencyPolicy}</Pill>,
    },
    {
      key: "limits",
      label: "History Limits",
      children: (
        <Mono>
          successful: {successLimit} · failed: {failedLimit}
        </Mono>
      ),
    },
    {
      key: "active",
      label: "Active Jobs",
      children: <Mono>{activeCount}</Mono>,
    },
    {
      key: "lastSchedule",
      label: "Last Schedule Time",
      children: lastScheduleTime ? (
        <span>
          <Mono>{localTime(lastScheduleTime)}</Mono>{" "}
          <span className="dim">({relativeAge(lastScheduleTime)} ago)</span>
        </span>
      ) : (
        <span className="dim">Never</span>
      ),
    },
    {
      key: "lastSuccess",
      label: "Last Successful Time",
      children: lastSuccessfulTime ? (
        <span>
          <Mono>{localTime(lastSuccessfulTime)}</Mono>{" "}
          <span className="dim">({relativeAge(lastSuccessfulTime)} ago)</span>
        </span>
      ) : (
        <span className="dim">Never</span>
      ),
    },
    ...(startingDeadline !== null
      ? [
          {
            key: "deadline",
            label: "Starting Deadline",
            children: <Mono>{startingDeadline}s</Mono>,
          },
        ]
      : []),
  ];

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section
        id="cj-schedule"
        title="Schedule"
        extra={
          <>
            <span className="spacer" />
            <Button
              type="primary"
              size="small"
              icon={<PlayCircleOutlined />}
              loading={actionPending}
              onClick={() => {
                modal.confirm({
                  title: `Trigger CronJob ${detail.name} now?`,
                  centered: true,
                  okText: "Trigger",
                  content: (
                    <span>
                      This creates a one-off Job from <Mono>{detail.name}</Mono> immediately.
                    </span>
                  ),
                  onOk: async () => {
                    await onAction({ kind: "trigger" });
                  },
                });
              }}
            >
              Trigger now
            </Button>
          </>
        }
        {...section}
      >
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <span className="mono" style={{ fontSize: 15, color: "var(--paper)", fontWeight: 510 }}>
            {schedule}
          </span>
          {timeZone ? <Pill tone="teal">{timeZone}</Pill> : <Pill tone="neutral">UTC (default)</Pill>}
          <Pill tone={suspended ? "neutral" : "green"}>{suspended ? "Suspended" : "Active"}</Pill>
        </div>
        <Descriptions column={1} size="small" bordered items={scheduleItems} />
      </Section>

      <Section
        id="cj-jobs"
        title="Spawned Jobs"
        extra={<span className="note dim">{jobs.length} runs</span>}
        {...section}
      >
        {jobs.length ? (
          <Table<KubeRelatedJob>
            size="small"
            rowKey="name"
            pagination={false}
            dataSource={jobs}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Job Name",
                dataIndex: "name",
                render: (name: string) => (
                  <ObjectLink
                    kind="Job"
                    name={name}
                    onClick={() => onNavigateObject("Job", detail.namespace, name)}
                  />
                ),
              },
              {
                title: "Status",
                dataIndex: "status",
                width: 120,
                render: (st: string) => <Pill tone={stateTone(st)}>{st}</Pill>,
              },
              {
                title: "Started",
                dataIndex: "startedAt",
                width: 210,
                render: (startedAt: string | null) =>
                  startedAt ? (
                    <span className="mono dim">
                      {localTime(startedAt)} ({relativeAge(startedAt)})
                    </span>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
              {
                title: "Completed / Duration",
                key: "duration",
                render: (_, job) => <span className="mono muted">{jobDuration(job)}</span>,
              },
              {
                title: "Completions",
                key: "completions",
                width: 150,
                render: (_, job) => (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Mono>
                      {job.succeeded}/{job.desired}
                    </Mono>
                    {job.failed > 0 ? <Pill tone="coral">{job.failed} failed</Pill> : null}
                  </span>
                ),
              },
            ]}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No Jobs have been created by this CronJob yet."
          />
        )}
      </Section>
    </div>
  );
}
