import { Alert, InputNumber, Modal } from "antd";
import { Mono } from "../../../../components/ui";
import type { KubeObjectAction, KubeObjectDetail } from "../../../../types/kubernetes";

export function KubeScaleModal({
  open,
  detail,
  fullKindLabel,
  desiredReplicas,
  scaleValue,
  setScaleValue,
  confirmLoading,
  onClose,
  runAction,
}: {
  open: boolean;
  detail: KubeObjectDetail;
  fullKindLabel: string;
  desiredReplicas: number;
  scaleValue: number | null;
  setScaleValue: (value: number | null) => void;
  confirmLoading: boolean;
  onClose: () => void;
  runAction: (action: KubeObjectAction) => Promise<boolean>;
}) {
  return (
    <Modal
      open={open}
      centered
      title={`Scale ${fullKindLabel} / ${detail.name}`}
      okText="Apply scale"
      okButtonProps={{ disabled: scaleValue == null }}
      confirmLoading={confirmLoading}
      onCancel={onClose}
      // oxlint-disable-next-line typescript/no-misused-promises -- antd awaits the promise for its loading state
      onOk={async () => {
        if (scaleValue == null) return;
        const ok = await runAction({ kind: "scale", replicas: scaleValue });
        if (ok) onClose();
      }}
    >
      <p className="muted" style={{ marginTop: 0 }}>
        Set desired replicas for{" "}
        <Mono>{detail.namespace ? `${detail.namespace}/${detail.name}` : detail.name}</Mono>.
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span>Replicas</span>
        <InputNumber
          min={0}
          max={200}
          value={scaleValue}
          onChange={(val) => setScaleValue(typeof val === "number" ? val : null)}
        />
        <span className="dim">Current spec: {desiredReplicas}</span>
      </div>
      {scaleValue === 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 12 }}
          title="Scaling to 0 will stop all Pods managed by this workload."
        />
      ) : null}
    </Modal>
  );
}
