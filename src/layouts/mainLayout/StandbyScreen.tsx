import { Button, Result } from "antd";
import { ReloadOutlined } from "../../components/icons";

interface StandbyScreenProps {
  message: string | null | undefined;
  onOpenSetup: () => void;
  onRetry: () => void;
}

export default function StandbyScreen({ message, onOpenSetup, onRetry }: StandbyScreenProps) {
  return (
    <div style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
      <Result
        status="warning"
        title="Container engine not reachable"
        subTitle={
          message ??
          "No Docker-compatible engine is running. Install a backend-only engine, or retry if it is starting up."
        }
        extra={
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <Button type="primary" onClick={onOpenSetup}>
              Set up container engine
            </Button>
            <Button icon={<ReloadOutlined />} onClick={onRetry}>
              Retry now
            </Button>
          </div>
        }
      />
    </div>
  );
}
