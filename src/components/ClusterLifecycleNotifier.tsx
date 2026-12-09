import { App } from "antd";
import { useEffect } from "react";
import { useClusterLifecycleStore } from "../stores/clusterLifecycleStore";

/** Turns lifecycle store notices into non-blocking toasts. Mount once. */
export default function ClusterLifecycleNotifier() {
  const { message } = App.useApp();
  const notice = useClusterLifecycleStore((state) => state.notice);

  useEffect(() => {
    if (notice) message[notice.kind](notice.text);
  }, [notice, message]);

  return null;
}
