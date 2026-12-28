import { Button, Empty, Result, Spin } from "antd";
import { ReloadOutlined } from "../../../components/icons";
import type { ClusterSelection } from "./useWorkspaceState";

export function WorkspaceEmptyState({
  selection,
  isLoading,
  isError,
  isFetching,
  errorMessage,
  onRetry,
}: {
  selection: ClusterSelection | null;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  errorMessage: string | undefined;
  onRetry: () => void;
}) {
  if (!selection) {
    return (
      <div className="k8s-fill-empty">
        <Empty description="Select a Kubernetes cluster in the status bar" />
      </div>
    );
  }
  if (!selection.endpoint) {
    return (
      <div className="k8s-fill-empty">
        <Empty description="This cluster is stopped. Start it, then refresh." />
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className="k8s-fill-empty">
        <Spin />
      </div>
    );
  }
  if (isError && !isFetching) {
    return (
      <div className="k8s-fill-empty">
        <Result
          status="warning"
          title="Snapshot unavailable"
          subTitle={errorMessage}
          extra={
            <Button icon={<ReloadOutlined />} onClick={onRetry}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <div className="k8s-fill-empty">
      <Empty description="No snapshot" />
    </div>
  );
}
