import { Button, Tooltip } from "antd";
import { CommandOutlined } from "../../components/icons";
import { useCommandPaletteStore } from "../../stores/commandPaletteStore";

export default function CommandButton() {
  const togglePalette = useCommandPaletteStore((state) => state.togglePalette);
  return (
    <Tooltip title="Command palette (F1)">
      <Button
        type="text"
        size="small"
        aria-label="Command palette"
        icon={<CommandOutlined />}
        onClick={togglePalette}
      />
    </Tooltip>
  );
}
