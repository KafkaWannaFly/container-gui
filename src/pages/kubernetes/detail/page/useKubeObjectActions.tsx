import { useMutation } from "@tanstack/react-query";
import { App } from "antd";
import { type ReactNode, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mono } from "../../../../components/ui";
import { kubeObjectAction, revealKubeSecret, toError } from "../../../../services/tauriApi";
import type { KubeObjectAction, KubeObjectDetail } from "../../../../types/kubernetes";
import { formatManifest } from "../model";
import type { KubeClusterConn } from "../types";

export function useKubeObjectActions({
  cluster,
  detail,
  kind,
  apiVersionParam,
  namespace,
  name,
  refresh,
  onCopy,
}: {
  cluster: KubeClusterConn | null;
  detail: KubeObjectDetail | undefined;
  kind: string;
  apiVersionParam: string | null;
  namespace: string | null;
  name: string;
  refresh: () => void;
  onCopy: (text: string, label: string) => void;
}) {
  const navigate = useNavigate();
  const { modal, message } = App.useApp();
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleValue, setScaleValue] = useState<number | null>(1);

  const actionMutation = useMutation({
    mutationFn: (action: KubeObjectAction) => {
      if (!cluster) return Promise.reject(new Error("No Kubernetes cluster selected"));
      return kubeObjectAction({
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        kind: detail?.kind ?? kind,
        apiVersion: detail?.apiVersion ?? apiVersionParam,
        namespace: detail?.namespace ?? namespace,
        name: detail?.name ?? name,
        action,
      });
    },
    onSuccess: (summary, action) => {
      message.success(summary);
      refresh();
      if (action.kind === "delete") {
        void navigate("/kubernetes");
      }
    },
    onError: (err: Error) => message.error(err.message),
  });

  const runAction = useCallback(
    async (action: KubeObjectAction): Promise<boolean> => {
      try {
        await actionMutation.mutateAsync(action);
        return true;
      } catch {
        // onError already surfaces the message; callers treat rejection as failure.
        return false;
      }
    },
    [actionMutation],
  );

  const actionPendingKind = actionMutation.isPending ? actionMutation.variables?.kind : undefined;

  const confirmAction = useCallback(
    (title: string, content: ReactNode, okText: string, action: KubeObjectAction) => {
      modal.confirm({
        title,
        centered: true,
        okText,
        content,
        onOk: async () => {
          await runAction(action);
        },
      });
    },
    [modal, runAction],
  );

  const confirmDelete = (
    targetDetail: KubeObjectDetail,
    targetCluster: KubeClusterConn,
    fullKindLabel: string,
  ) => {
    modal.confirm({
      title: `Delete ${fullKindLabel}?`,
      centered: true,
      okText: "Delete",
      okType: "danger",
      content: (
        <span>
          <Mono>
            {targetDetail.namespace ? `${targetDetail.namespace}/${targetDetail.name}` : targetDetail.name}
          </Mono>{" "}
          will be deleted from cluster <Mono>{targetCluster.name}</Mono>.
        </span>
      ),
      onOk: async () => {
        await runAction({ kind: "delete" });
      },
    });
  };

  const copyManifest = (targetDetail: KubeObjectDetail, targetCluster: KubeClusterConn) => {
    if (targetDetail.kind !== "Secret") {
      onCopy(
        formatManifest(targetDetail.object, "yaml", { hideStatus: false, hideManaged: true }),
        "YAML manifest",
      );
      return;
    }
    modal.confirm({
      title: "Reveal and copy Secret manifest?",
      centered: true,
      okText: "Reveal & copy",
      content: "The copied YAML will contain unmasked Secret values from the cluster.",
      onOk: async () => {
        if (!targetCluster) return;
        try {
          const full = await revealKubeSecret({
            endpoint: targetCluster.endpoint,
            context: targetCluster.context,
            distro: targetCluster.distro,
            kind: targetDetail.kind,
            apiVersion: targetDetail.apiVersion,
            namespace: targetDetail.namespace,
            name: targetDetail.name,
          });
          onCopy(formatManifest(full, "yaml", { hideStatus: false, hideManaged: true }), "YAML manifest");
        } catch (err) {
          message.error(toError(err).message);
        }
      },
    });
  };

  return {
    actionPending: actionMutation.isPending,
    actionPendingKind,
    runAction,
    confirmAction,
    confirmDelete,
    copyManifest,
    scaleOpen,
    setScaleOpen,
    scaleValue,
    setScaleValue,
  };
}
