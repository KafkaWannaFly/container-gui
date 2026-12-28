import { getCurrentWindow } from "@tauri-apps/api/window";
import { Button } from "antd";
import { useEffect, useState } from "react";
import { BorderOutlined, CloseOutlined, MinusOutlined, RestoreOutlined } from "../../components/icons";
import { hostPlatform } from "../../lib/platform";

/** macOS keeps its native title bar buttons. */
export default function WindowControls() {
  return hostPlatform() === "macos" ? null : <CaptionButtons />;
}

function CaptionButtons() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    let disposed = false;
    void win.setDecorations(false).catch(() => {});
    const sync = () => {
      void win
        .isMaximized()
        .then((val) => {
          if (!disposed) setMaximized(val);
        })
        .catch(() => {});
    };
    sync();
    const unlistenPromise = win.onResized(sync);
    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  const win = getCurrentWindow();

  return (
    <div className="win-controls">
      <Button
        type="text"
        className="win-btn"
        aria-label="Minimize"
        title="Minimize"
        icon={<MinusOutlined style={{ fontSize: 10 }} />}
        onClick={() => void win.minimize()}
      />
      <Button
        type="text"
        className="win-btn"
        aria-label={maximized ? "Restore" : "Maximize"}
        title={maximized ? "Restore" : "Maximize"}
        icon={
          maximized ? (
            <RestoreOutlined style={{ fontSize: 10 }} />
          ) : (
            <BorderOutlined style={{ fontSize: 10 }} />
          )
        }
        onClick={() => void win.toggleMaximize()}
      />
      <Button
        type="text"
        className="win-btn close"
        aria-label="Close"
        title="Close"
        icon={<CloseOutlined style={{ fontSize: 10 }} />}
        onClick={() => void win.close()}
      />
    </div>
  );
}
