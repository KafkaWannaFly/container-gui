import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button } from "antd";
import { WarningOutlined } from "../../../../components/icons";
import { Mono } from "../../../../components/ui";
import { queryKeys } from "../../../../lib/queryClient";
import { composeAction, containerAction } from "../../../../services/tauriApi";
import type { ContainerSummary } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import { dependentHits } from "./model";

export type RunComposeOpts = {
  service?: string;
  services?: string[];
  replicas?: number;
  profiles?: string[];
  label?: string;
};

function confirmDependentAction({
  modal,
  service,
  verb,
  hits,
  run,
}: {
  modal: ReturnType<typeof App.useApp>["modal"];
  service: string;
  verb: "stop" | "restart";
  hits: ReturnType<typeof dependentHits>;
  run: (action: string, opts?: RunComposeOpts) => void;
}) {
  const Verb = verb.charAt(0).toUpperCase() + verb.slice(1);
  const dialog = modal.confirm({
    title: `${Verb} ${service}?`,
    centered: true,
    width: 520,
    icon: <WarningOutlined style={{ color: "var(--amber)" }} />,
    content: (
      <div>
        <div style={{ marginBottom: 10 }}>
          {hits.length} service{hits.length > 1 ? "s" : ""} depend on <Mono>{service}</Mono>:
        </div>
        <div className="g-impact">
          {hits.map((hit) => (
            <div key={hit.name} className="g-impact-row" style={{ paddingLeft: hit.via ? 22 : 8 }}>
              <Mono>{hit.name}</Mono>
              <span className="dim" style={{ fontSize: 12 }}>
                {hit.via ? `via ${hit.via}` : `waits for ${service} ${hit.cond}`}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    okText: `${Verb} ${service} only`,
    okType: verb === "stop" ? "danger" : "default",
    onOk: () => run(verb, { service }),
    footer: (_, { OkBtn, CancelBtn }) => (
      <>
        <CancelBtn />
        <OkBtn />
        <Button
          type="primary"
          danger={verb === "stop"}
          onClick={() => {
            run(verb, { service });
            for (const hit of hits) run(verb, { service: hit.name });
            dialog.destroy();
          }}
        >
          {Verb} all {hits.length + 1}
        </Button>
      </>
    ),
  });
}

export function useGroupActions({
  workdir,
  files,
  containers,
  services,
  activeProfiles,
  states,
}: {
  workdir: string | null;
  files: string[];
  containers: ContainerSummary[];
  services: ServiceInfo[];
  activeProfiles: string[];
  states: Map<string, string>;
}) {
  const queryClient = useQueryClient();
  const { message, modal } = App.useApp();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() });
    void queryClient.invalidateQueries({ queryKey: ["compose-project"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.containerStats() });
    void queryClient.invalidateQueries({ queryKey: ["metrics-series"] });
    void queryClient.invalidateQueries({ queryKey: ["container-inspect"] });
  };

  const actionMutation = useMutation({
    mutationFn: (request: Parameters<typeof composeAction>[0]) => composeAction(request),
    onError: (err: Error) => message.error(err.message),
  });

  const run = (action: string, opts: RunComposeOpts = {}) => {
    if (!workdir) return;
    void actionMutation
      .mutateAsync({
        workdir,
        files,
        action,
        service: opts.service ?? null,
        replicas: opts.replicas ?? null,
        profiles: opts.profiles ?? activeProfiles,
        services: opts.services ?? [],
      })
      .then((result) => {
        if (result.code !== 0) message.error(result.stderr.trim() || `docker compose ${action} failed`);
        else message.success(opts.label ?? `docker compose ${action}`);
        invalidate();
      })
      .catch(() => undefined);
  };

  const act = (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => {
    const service = ctr.composeService;
    if (!service) return;
    if (verb === "start") {
      run("start", { service });
      return;
    }
    const hits = dependentHits(ctr, containers, services, states);
    if (!hits.length) {
      run(verb, { service });
      return;
    }
    confirmDependentAction({ modal, service, verb, hits, run });
  };

  const pause = (ctr: ContainerSummary) => {
    const action = ctr.state === "paused" ? "unpause" : "pause";
    void containerAction(ctr.id, action)
      .then(() => invalidate())
      .catch((err: Error) => message.error(err.message));
  };

  const scale = (service: string, replicas: number) =>
    run("scale", {
      service,
      replicas,
      label: `docker compose up -d --scale ${service}=${replicas} --no-recreate`,
    });

  const toggleProfile = (name: string) => {
    if (activeProfiles.includes(name)) {
      const names = services.filter((item) => item.profiles.includes(name)).map((item) => item.name);
      if (names.length) {
        // One `rm` for every service in the profile instead of one spawn each.
        run("rm", { services: names, profiles: activeProfiles, label: `profile ${name} off` });
      }
    } else {
      run("up", { profiles: [...activeProfiles, name], label: `docker compose --profile ${name} up -d` });
    }
  };

  const removeOrphans = () => run("remove-orphans", { label: "docker compose up -d --remove-orphans" });

  const down = (volumes: boolean) => {
    modal.confirm({
      title: volumes ? "Down and delete volumes?" : "Take the project down?",
      centered: true,
      okText: volumes ? "Delete everything" : "Down",
      okType: "danger",
      content: (
        <span>
          All <Mono>{containers.length}</Mono> containers and the project networks will be removed.
          {volumes ? " Named volumes are deleted permanently." : " Named volumes are kept."}
        </span>
      ),
      onOk: () => run(volumes ? "down-volumes" : "down"),
    });
  };

  return {
    pending: actionMutation.isPending,
    run,
    act,
    pause,
    scale,
    toggleProfile,
    removeOrphans,
    down,
  };
}
