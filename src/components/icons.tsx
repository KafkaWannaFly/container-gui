import { addCollection, Icon } from "@iconify/react";
import { type ComponentType, type CSSProperties, type HTMLAttributes, useSyncExternalStore } from "react";
import { useAppearanceStore } from "../stores/appearanceStore";
import type { IconPackId } from "../theme/antdTheme";
import type { FsEntry } from "../types/docker";

type IconSpec = string | { icon: string; color?: string };

const loadedPacks = new Set<IconPackId>();
const loadingPromises = new Map<IconPackId, Promise<void>>();
const packListeners = new Set<() => void>();

function subscribePackStore(listener: () => void) {
  packListeners.add(listener);
  return () => {
    packListeners.delete(listener);
  };
}

export function ensureIconPackLoaded(pack: IconPackId): Promise<void> {
  if (loadedPacks.has(pack)) return Promise.resolve();
  const existing = loadingPromises.get(pack);
  if (existing) return existing;
  const loader =
    pack === "vscode-icons"
      ? import("virtual:iconify-pack/vscode-icons")
      : pack === "catppuccin"
        ? import("virtual:iconify-pack/catppuccin")
        : pack === "material-icon-theme"
          ? import("virtual:iconify-pack/material-icon-theme")
          : pack === "fluent-color"
            ? import("virtual:iconify-pack/fluent-color")
            : pack === "icon-park"
              ? import("virtual:iconify-pack/icon-park")
              : pack === "streamline-color"
                ? import("virtual:iconify-pack/streamline-color")
                : pack === "withicons-soft3d"
                  ? import("virtual:iconify-pack/withicons-soft3d")
                  : pack === "withicons-sticker"
                    ? import("virtual:iconify-pack/withicons-sticker")
                    : pack === "withicons-anime"
                      ? import("virtual:iconify-pack/withicons-anime")
                      : pack === "withicons-glass"
                        ? import("virtual:iconify-pack/withicons-glass")
                        : pack === "withicons-gothic"
                          ? import("virtual:iconify-pack/withicons-gothic")
                          : pack === "withicons-pastel"
                            ? import("virtual:iconify-pack/withicons-pastel")
                            : import("virtual:iconify-pack/lucide");
  const promise = loader.then((mod) => {
    for (const collection of mod.default) {
      addCollection(collection);
    }
    loadedPacks.add(pack);
    for (const listener of packListeners) {
      listener();
    }
    return undefined;
  });
  loadingPromises.set(pack, promise);
  return promise;
}

function useIconPackReady(pack: IconPackId): boolean {
  const ready = useSyncExternalStore(subscribePackStore, () => loadedPacks.has(pack));
  if (!ready) {
    void ensureIconPackLoaded(pack);
  }
  return ready;
}

const ICON_MAP = {
  ApartmentOutlined: {
    "vscode-icons": "vscode-icons:file-type-docker2",
    catppuccin: "catppuccin:workflow",
    "material-icon-theme": "material-icon-theme:tree",
    "fluent-color": "fluent-color:org-20",
    "icon-park": "icon-park:network-tree",
    "streamline-color": "streamline-color:hierarchy-2-flat",
    lucide: "lucide:network",
    "withicons-soft3d": "withicons-soft3d:network",
    "withicons-sticker": "withicons-sticker:network",
    "withicons-anime": "withicons-anime:network",
    "withicons-glass": "withicons-glass:network",
    "withicons-gothic": "withicons-gothic:network",
    "withicons-pastel": "withicons-pastel:network",
  },
  ApiOutlined: {
    "vscode-icons": "codicon:plug",
    catppuccin: { icon: "lucide:plug", color: "var(--ctp-teal)" },
    "material-icon-theme": { icon: "codicon:plug", color: "var(--teal)" },
    "fluent-color": "icon-park:api",
    "icon-park": "icon-park:api",
    "streamline-color": "streamline-color:electric-cord-1-flat",
    lucide: "lucide:plug",
    "withicons-soft3d": "withicons-soft3d:plug",
    "withicons-sticker": "withicons-sticker:plug",
    "withicons-anime": "withicons-anime:plug",
    "withicons-glass": "withicons-glass:plug",
    "withicons-gothic": "withicons-gothic:plug",
    "withicons-pastel": "withicons-pastel:plug",
  },
  ArrowLeftOutlined: {
    "vscode-icons": "codicon:arrow-left",
    catppuccin: { icon: "lucide:arrow-left", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:arrow-left",
    "fluent-color": "icon-park:arrow-left",
    "icon-park": "icon-park:arrow-left",
    "streamline-color": "icon-park:arrow-left",
    lucide: "lucide:arrow-left",
    "withicons-soft3d": "withicons-soft3d:arrow-left",
    "withicons-sticker": "withicons-sticker:arrow-left",
    "withicons-anime": "withicons-anime:arrow-left",
    "withicons-glass": "withicons-glass:arrow-left",
    "withicons-gothic": "withicons-gothic:arrow-left",
    "withicons-pastel": "withicons-pastel:arrow-left",
  },
  ArrowUpOutlined: {
    "vscode-icons": "codicon:arrow-up",
    catppuccin: { icon: "lucide:arrow-up", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:arrow-up",
    "fluent-color": "icon-park:arrow-up",
    "icon-park": "icon-park:arrow-up",
    "streamline-color": "icon-park:arrow-up",
    lucide: "lucide:arrow-up",
    "withicons-soft3d": "withicons-soft3d:arrow-up",
    "withicons-sticker": "withicons-sticker:arrow-up",
    "withicons-anime": "withicons-anime:arrow-up",
    "withicons-glass": "withicons-glass:arrow-up",
    "withicons-gothic": "withicons-gothic:arrow-up",
    "withicons-pastel": "withicons-pastel:arrow-up",
  },
  BlockOutlined: {
    "vscode-icons": "vscode-icons:folder-type-images",
    catppuccin: "catppuccin:image",
    "material-icon-theme": "material-icon-theme:image",
    "fluent-color": "fluent-color:layer-diagonal-person-20",
    "icon-park": "icon-park:layers",
    "streamline-color": "streamline-color:archive-box-flat",
    lucide: "lucide:layers",
    "withicons-soft3d": "withicons-soft3d:layers",
    "withicons-sticker": "withicons-sticker:layers",
    "withicons-anime": "withicons-anime:layers",
    "withicons-glass": "withicons-glass:layers",
    "withicons-gothic": "withicons-gothic:layers",
    "withicons-pastel": "withicons-pastel:layers",
  },
  BuildOutlined: {
    "vscode-icons": { icon: "codicon:tools", color: "var(--amber)" },
    catppuccin: "catppuccin:rocket",
    "material-icon-theme": "material-icon-theme:rocket",
    "fluent-color": "fluent-color:wrench-20",
    "icon-park": "icon-park:tool",
    "streamline-color": "streamline-color:wrench-flat",
    lucide: "lucide:hammer",
    "withicons-soft3d": "withicons-soft3d:hammer",
    "withicons-sticker": "withicons-sticker:hammer",
    "withicons-anime": "withicons-anime:hammer",
    "withicons-glass": "withicons-glass:hammer",
    "withicons-gothic": "withicons-gothic:hammer",
    "withicons-pastel": "withicons-pastel:hammer",
  },
  CaretRightOutlined: {
    "vscode-icons": "codicon:triangle-right",
    catppuccin: { icon: "lucide:chevron-right", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:triangle-right",
    "fluent-color": "icon-park:right-one",
    "icon-park": "icon-park:right-one",
    "streamline-color": "streamline-color:next",
    lucide: "lucide:chevron-right",
    "withicons-soft3d": "withicons-soft3d:chevron-right",
    "withicons-sticker": "withicons-sticker:chevron-right",
    "withicons-anime": "withicons-anime:chevron-right",
    "withicons-glass": "withicons-glass:chevron-right",
    "withicons-gothic": "withicons-gothic:chevron-right",
    "withicons-pastel": "withicons-pastel:chevron-right",
  },
  CheckCircleOutlined: {
    "vscode-icons": { icon: "codicon:pass", color: "var(--green)" },
    catppuccin: "catppuccin:todo",
    "material-icon-theme": "material-icon-theme:todo",
    "fluent-color": "fluent-color:checkmark-circle-20",
    "icon-park": "icon-park:check-one",
    "streamline-color": "streamline-color:check-flat",
    lucide: "lucide:circle-check",
    "withicons-soft3d": "withicons-soft3d:check-circle",
    "withicons-sticker": "withicons-sticker:check-circle",
    "withicons-anime": "withicons-anime:check-circle",
    "withicons-glass": "withicons-glass:check-circle",
    "withicons-gothic": "withicons-gothic:check-circle",
    "withicons-pastel": "withicons-pastel:check-circle",
  },
  CheckOutlined: {
    "vscode-icons": "codicon:check",
    catppuccin: { icon: "lucide:check", color: "var(--ctp-green)" },
    "material-icon-theme": { icon: "codicon:check", color: "var(--green)" },
    "fluent-color": "fluent-color:checkmark-circle-20",
    "icon-park": "icon-park:check",
    "streamline-color": "streamline-color:check-flat",
    lucide: "lucide:check",
    "withicons-soft3d": "withicons-soft3d:check",
    "withicons-sticker": "withicons-sticker:check",
    "withicons-anime": "withicons-anime:check",
    "withicons-glass": "withicons-glass:check",
    "withicons-gothic": "withicons-gothic:check",
    "withicons-pastel": "withicons-pastel:check",
  },
  ClearOutlined: {
    "vscode-icons": "codicon:clear-all",
    catppuccin: { icon: "lucide:brush-cleaning", color: "var(--ctp-mauve)" },
    "material-icon-theme": { icon: "codicon:clear-all", color: "var(--violet)" },
    "fluent-color": "fluent-color:paint-brush-20",
    "icon-park": "icon-park:clear",
    "streamline-color": "streamline-color:recycle-1-flat",
    lucide: "lucide:brush-cleaning",
    "withicons-soft3d": "withicons-soft3d:paintbrush",
    "withicons-sticker": "withicons-sticker:paintbrush",
    "withicons-anime": "withicons-anime:paintbrush",
    "withicons-glass": "withicons-glass:paintbrush",
    "withicons-gothic": "withicons-gothic:paintbrush",
    "withicons-pastel": "withicons-pastel:paintbrush",
  },
  CloudDownloadOutlined: {
    "vscode-icons": { icon: "codicon:cloud-download", color: "var(--teal)" },
    catppuccin: { icon: "lucide:cloud-download", color: "var(--ctp-teal)" },
    "material-icon-theme": { icon: "codicon:cloud-download", color: "var(--teal)" },
    "fluent-color": "fluent-color:cloud-20",
    "icon-park": "icon-park:cloud-storage",
    "streamline-color": "streamline-color:cloud-flat",
    lucide: "lucide:cloud-download",
    "withicons-soft3d": "withicons-soft3d:cloud-download",
    "withicons-sticker": "withicons-sticker:cloud-download",
    "withicons-anime": "withicons-anime:cloud-download",
    "withicons-glass": "withicons-glass:cloud-download",
    "withicons-gothic": "withicons-gothic:cloud-download",
    "withicons-pastel": "withicons-pastel:cloud-download",
  },
  CodeOutlined: {
    "vscode-icons": "vscode-icons:file-type-shell",
    catppuccin: "catppuccin:bash",
    "material-icon-theme": "material-icon-theme:console",
    "fluent-color": "fluent-color:code-block-20",
    "icon-park": "icon-park:terminal",
    "streamline-color": "streamline-color:command-flat",
    lucide: "lucide:terminal",
    "withicons-soft3d": "withicons-soft3d:terminal",
    "withicons-sticker": "withicons-sticker:terminal",
    "withicons-anime": "withicons-anime:terminal",
    "withicons-glass": "withicons-glass:terminal",
    "withicons-gothic": "withicons-gothic:terminal",
    "withicons-pastel": "withicons-pastel:terminal",
  },
  CodeSandboxOutlined: {
    "vscode-icons": "vscode-icons:file-type-docker",
    catppuccin: "catppuccin:docker",
    "material-icon-theme": "material-icon-theme:docker",
    "fluent-color": "fluent-color:apps-20",
    "icon-park": "icon-park:cube-three",
    "streamline-color": "streamline-color:container-flat",
    lucide: "lucide:box",
    "withicons-soft3d": "withicons-soft3d:package",
    "withicons-sticker": "withicons-sticker:package",
    "withicons-anime": "withicons-anime:package",
    "withicons-glass": "withicons-glass:package",
    "withicons-gothic": "withicons-gothic:package",
    "withicons-pastel": "withicons-pastel:package",
  },
  ColumnHeightOutlined: {
    "vscode-icons": "codicon:unfold",
    catppuccin: { icon: "lucide:chevrons-up-down", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:unfold",
    "fluent-color": "icon-park:expand-down",
    "icon-park": "icon-park:expand-down",
    "streamline-color": "streamline-color:expand-flat",
    lucide: "lucide:chevrons-up-down",
    "withicons-soft3d": "withicons-soft3d:chevrons-up-down",
    "withicons-sticker": "withicons-sticker:chevrons-up-down",
    "withicons-anime": "withicons-anime:chevrons-up-down",
    "withicons-glass": "withicons-glass:chevrons-up-down",
    "withicons-gothic": "withicons-gothic:chevrons-up-down",
    "withicons-pastel": "withicons-pastel:chevrons-up-down",
  },
  CopyOutlined: {
    "vscode-icons": "codicon:copy",
    catppuccin: { icon: "lucide:copy", color: "var(--ctp-blue)" },
    "material-icon-theme": { icon: "codicon:copy", color: "var(--teal)" },
    "fluent-color": "fluent-color:clipboard-20",
    "icon-park": "icon-park:copy",
    "streamline-color": "streamline-color:clipboard-check-flat",
    lucide: "lucide:copy",
    "withicons-soft3d": "withicons-soft3d:copy",
    "withicons-sticker": "withicons-sticker:copy",
    "withicons-anime": "withicons-anime:copy",
    "withicons-glass": "withicons-glass:copy",
    "withicons-gothic": "withicons-gothic:copy",
    "withicons-pastel": "withicons-pastel:copy",
  },
  DeleteOutlined: {
    "vscode-icons": "codicon:trash",
    catppuccin: { icon: "lucide:trash-2", color: "var(--ctp-red)" },
    "material-icon-theme": { icon: "codicon:trash", color: "var(--coral)" },
    "fluent-color": "fluent-color:dismiss-circle-20",
    "icon-park": "icon-park:delete",
    "streamline-color": "streamline-color:delete-1-flat",
    lucide: "lucide:trash-2",
    "withicons-soft3d": "withicons-soft3d:trash-2",
    "withicons-sticker": "withicons-sticker:trash-2",
    "withicons-anime": "withicons-anime:trash-2",
    "withicons-glass": "withicons-glass:trash-2",
    "withicons-gothic": "withicons-gothic:trash-2",
    "withicons-pastel": "withicons-pastel:trash-2",
  },
  DisconnectOutlined: {
    "vscode-icons": { icon: "codicon:debug-disconnect", color: "var(--coral)" },
    catppuccin: { icon: "lucide:unplug", color: "var(--ctp-peach)" },
    "material-icon-theme": { icon: "codicon:debug-disconnect", color: "var(--amber)" },
    "fluent-color": "icon-park:unlink",
    "icon-park": "icon-park:unlink",
    "streamline-color": "streamline-color:broken-link-2-flat",
    lucide: "lucide:unplug",
    "withicons-soft3d": "withicons-soft3d:unplug",
    "withicons-sticker": "withicons-sticker:unplug",
    "withicons-anime": "withicons-anime:unplug",
    "withicons-glass": "withicons-glass:unplug",
    "withicons-gothic": "withicons-gothic:unplug",
    "withicons-pastel": "withicons-pastel:unplug",
  },
  DownOutlined: {
    "vscode-icons": "codicon:chevron-down",
    catppuccin: { icon: "lucide:chevron-down", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:chevron-down",
    "fluent-color": "icon-park:down",
    "icon-park": "icon-park:down",
    "streamline-color": "icon-park:down",
    lucide: "lucide:chevron-down",
    "withicons-soft3d": "withicons-soft3d:chevron-down",
    "withicons-sticker": "withicons-sticker:chevron-down",
    "withicons-anime": "withicons-anime:chevron-down",
    "withicons-glass": "withicons-glass:chevron-down",
    "withicons-gothic": "withicons-gothic:chevron-down",
    "withicons-pastel": "withicons-pastel:chevron-down",
  },
  DownloadOutlined: {
    "vscode-icons": "codicon:desktop-download",
    catppuccin: { icon: "lucide:download", color: "var(--ctp-teal)" },
    "material-icon-theme": { icon: "codicon:desktop-download", color: "var(--teal)" },
    "fluent-color": "icon-park:download",
    "icon-park": "icon-park:download",
    "streamline-color": "streamline-color:download-circle-flat",
    lucide: "lucide:download",
    "withicons-soft3d": "withicons-soft3d:download",
    "withicons-sticker": "withicons-sticker:download",
    "withicons-anime": "withicons-anime:download",
    "withicons-glass": "withicons-glass:download",
    "withicons-gothic": "withicons-gothic:download",
    "withicons-pastel": "withicons-pastel:download",
  },
  EnterOutlined: {
    "vscode-icons": "codicon:newline",
    catppuccin: { icon: "lucide:corner-down-left", color: "var(--ctp-peach)" },
    "material-icon-theme": { icon: "codicon:newline", color: "var(--amber)" },
    "fluent-color": "icon-park:enter-key",
    "icon-park": "icon-park:enter-key",
    "streamline-color": "streamline-color:return-2-flat",
    lucide: "lucide:corner-down-left",
    "withicons-soft3d": "withicons-soft3d:corner-down-left",
    "withicons-sticker": "withicons-sticker:corner-down-left",
    "withicons-anime": "withicons-anime:corner-down-left",
    "withicons-glass": "withicons-glass:corner-down-left",
    "withicons-gothic": "withicons-gothic:corner-down-left",
    "withicons-pastel": "withicons-pastel:corner-down-left",
  },
  ExpandAltOutlined: {
    "vscode-icons": "codicon:screen-full",
    catppuccin: { icon: "lucide:maximize-2", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:screen-full",
    "fluent-color": "icon-park:full-screen",
    "icon-park": "icon-park:full-screen",
    "streamline-color": "streamline-color:expand-flat",
    lucide: "lucide:maximize-2",
    "withicons-soft3d": "withicons-soft3d:maximize-2",
    "withicons-sticker": "withicons-sticker:maximize-2",
    "withicons-anime": "withicons-anime:maximize-2",
    "withicons-glass": "withicons-glass:maximize-2",
    "withicons-gothic": "withicons-gothic:maximize-2",
    "withicons-pastel": "withicons-pastel:maximize-2",
  },
  ExportOutlined: {
    "vscode-icons": "codicon:link-external",
    catppuccin: { icon: "lucide:external-link", color: "var(--ctp-teal)" },
    "material-icon-theme": { icon: "codicon:link-external", color: "var(--teal)" },
    "fluent-color": "icon-park:share",
    "icon-park": "icon-park:share",
    "streamline-color": "streamline-color:share-link-flat",
    lucide: "lucide:external-link",
    "withicons-soft3d": "withicons-soft3d:external-link",
    "withicons-sticker": "withicons-sticker:external-link",
    "withicons-anime": "withicons-anime:external-link",
    "withicons-glass": "withicons-glass:external-link",
    "withicons-gothic": "withicons-gothic:external-link",
    "withicons-pastel": "withicons-pastel:external-link",
  },
  EyeInvisibleOutlined: {
    "vscode-icons": "codicon:eye-closed",
    catppuccin: { icon: "lucide:eye-off", color: "var(--ctp-mauve)" },
    "material-icon-theme": { icon: "codicon:eye-closed", color: "var(--violet)" },
    "fluent-color": "icon-park:preview-close",
    "icon-park": "icon-park:preview-close",
    "streamline-color": "streamline-color:invisible-1-flat",
    lucide: "lucide:eye-off",
    "withicons-soft3d": "withicons-soft3d:eye-off",
    "withicons-sticker": "withicons-sticker:eye-off",
    "withicons-anime": "withicons-anime:eye-off",
    "withicons-glass": "withicons-glass:eye-off",
    "withicons-gothic": "withicons-gothic:eye-off",
    "withicons-pastel": "withicons-pastel:eye-off",
  },
  EyeOutlined: {
    "vscode-icons": "codicon:eye",
    catppuccin: { icon: "lucide:eye", color: "var(--ctp-mauve)" },
    "material-icon-theme": { icon: "codicon:eye", color: "var(--violet)" },
    "fluent-color": "icon-park:preview-open",
    "icon-park": "icon-park:preview-open",
    "streamline-color": "streamline-color:eye-optic-flat",
    lucide: "lucide:eye",
    "withicons-soft3d": "withicons-soft3d:eye",
    "withicons-sticker": "withicons-sticker:eye",
    "withicons-anime": "withicons-anime:eye",
    "withicons-glass": "withicons-glass:eye",
    "withicons-gothic": "withicons-gothic:eye",
    "withicons-pastel": "withicons-pastel:eye",
  },
  FileOutlined: {
    "vscode-icons": "vscode-icons:default-file",
    catppuccin: "catppuccin:file",
    "material-icon-theme": "material-icon-theme:document",
    "fluent-color": "fluent-color:document-20",
    "icon-park": "icon-park:file-addition",
    "streamline-color": "streamline-color:new-file-flat",
    lucide: "lucide:file",
    "withicons-soft3d": "withicons-soft3d:file",
    "withicons-sticker": "withicons-sticker:file",
    "withicons-anime": "withicons-anime:file",
    "withicons-glass": "withicons-glass:file",
    "withicons-gothic": "withicons-gothic:file",
    "withicons-pastel": "withicons-pastel:file",
  },
  FileTextOutlined: {
    "vscode-icons": "vscode-icons:file-type-log",
    catppuccin: "catppuccin:log",
    "material-icon-theme": "material-icon-theme:log",
    "fluent-color": "fluent-color:document-text-20",
    "icon-park": "icon-park:file-text",
    "streamline-color": "streamline-color:new-file-flat",
    lucide: "lucide:file-text",
    "withicons-soft3d": "withicons-soft3d:file-text",
    "withicons-sticker": "withicons-sticker:file-text",
    "withicons-anime": "withicons-anime:file-text",
    "withicons-glass": "withicons-glass:file-text",
    "withicons-gothic": "withicons-gothic:file-text",
    "withicons-pastel": "withicons-pastel:file-text",
  },
  FolderOpenOutlined: {
    "vscode-icons": "vscode-icons:default-folder-opened",
    catppuccin: "catppuccin:folder-open",
    "material-icon-theme": "material-icon-theme:folder-base-open",
    "fluent-color": "fluent-color:document-folder-20",
    "icon-park": "icon-park:folder-open",
    "streamline-color": "streamline-color:folder-check-flat",
    lucide: "lucide:folder-open",
    "withicons-soft3d": "withicons-soft3d:folder-open",
    "withicons-sticker": "withicons-sticker:folder-open",
    "withicons-anime": "withicons-anime:folder-open",
    "withicons-glass": "withicons-glass:folder-open",
    "withicons-gothic": "withicons-gothic:folder-open",
    "withicons-pastel": "withicons-pastel:folder-open",
  },
  FolderOutlined: {
    "vscode-icons": "vscode-icons:default-folder",
    catppuccin: "catppuccin:folder",
    "material-icon-theme": "material-icon-theme:folder-base",
    "fluent-color": "fluent-color:document-folder-20",
    "icon-park": "icon-park:folder-close",
    "streamline-color": "streamline-color:folder-check-flat",
    lucide: "lucide:folder",
    "withicons-soft3d": "withicons-soft3d:folder",
    "withicons-sticker": "withicons-sticker:folder",
    "withicons-anime": "withicons-anime:folder",
    "withicons-glass": "withicons-glass:folder",
    "withicons-gothic": "withicons-gothic:folder",
    "withicons-pastel": "withicons-pastel:folder",
  },
  HddOutlined: {
    "vscode-icons": "vscode-icons:file-type-db",
    catppuccin: "catppuccin:database",
    "material-icon-theme": "material-icon-theme:database",
    "fluent-color": "fluent-color:database-20",
    "icon-park": "icon-park:hard-disk",
    "streamline-color": "streamline-color:database-flat",
    lucide: "lucide:hard-drive",
    "withicons-soft3d": "withicons-soft3d:hard-drive",
    "withicons-sticker": "withicons-sticker:hard-drive",
    "withicons-anime": "withicons-anime:hard-drive",
    "withicons-glass": "withicons-glass:hard-drive",
    "withicons-gothic": "withicons-gothic:hard-drive",
    "withicons-pastel": "withicons-pastel:hard-drive",
  },
  HistoryOutlined: {
    "vscode-icons": "codicon:history",
    catppuccin: { icon: "lucide:history", color: "var(--ctp-yellow)" },
    "material-icon-theme": { icon: "codicon:history", color: "var(--amber)" },
    "fluent-color": "fluent-color:history-20",
    "icon-park": "icon-park:history",
    "streamline-color": "streamline-color:circle-clock-flat",
    lucide: "lucide:history",
    "withicons-soft3d": "withicons-soft3d:history",
    "withicons-sticker": "withicons-sticker:history",
    "withicons-anime": "withicons-anime:history",
    "withicons-glass": "withicons-glass:history",
    "withicons-gothic": "withicons-gothic:history",
    "withicons-pastel": "withicons-pastel:history",
  },
  InfoCircleOutlined: {
    "vscode-icons": { icon: "codicon:info", color: "var(--teal)" },
    catppuccin: { icon: "lucide:info", color: "var(--ctp-blue)" },
    "material-icon-theme": { icon: "codicon:info", color: "var(--teal)" },
    "fluent-color": "fluent-color:question-circle-20",
    "icon-park": "icon-park:info",
    "streamline-color": "streamline-color:information-circle-flat",
    lucide: "lucide:info",
    "withicons-soft3d": "withicons-soft3d:info-circle",
    "withicons-sticker": "withicons-sticker:info-circle",
    "withicons-anime": "withicons-anime:info-circle",
    "withicons-glass": "withicons-glass:info-circle",
    "withicons-gothic": "withicons-gothic:info-circle",
    "withicons-pastel": "withicons-pastel:info-circle",
  },
  LineChartOutlined: {
    "vscode-icons": { icon: "codicon:graph-line", color: "var(--teal)" },
    catppuccin: { icon: "lucide:chart-line", color: "var(--ctp-mauve)" },
    "material-icon-theme": { icon: "codicon:graph-line", color: "var(--violet)" },
    "fluent-color": "fluent-color:data-line-20",
    "icon-park": "icon-park:chart-line",
    "streamline-color": "streamline-color:graph-flat",
    lucide: "lucide:chart-line",
    "withicons-soft3d": "withicons-soft3d:chart-line",
    "withicons-sticker": "withicons-sticker:chart-line",
    "withicons-anime": "withicons-anime:chart-line",
    "withicons-glass": "withicons-glass:chart-line",
    "withicons-gothic": "withicons-gothic:chart-line",
    "withicons-pastel": "withicons-pastel:chart-line",
  },
  LinkOutlined: {
    "vscode-icons": "codicon:link",
    catppuccin: "catppuccin:url",
    "material-icon-theme": "material-icon-theme:url",
    "fluent-color": "fluent-color:link-20",
    "icon-park": "icon-park:link",
    "streamline-color": "streamline-color:link-chain-flat",
    lucide: "lucide:link",
    "withicons-soft3d": "withicons-soft3d:link",
    "withicons-sticker": "withicons-sticker:link",
    "withicons-anime": "withicons-anime:link",
    "withicons-glass": "withicons-glass:link",
    "withicons-gothic": "withicons-gothic:link",
    "withicons-pastel": "withicons-pastel:link",
  },
  LockOutlined: {
    "vscode-icons": "codicon:lock",
    catppuccin: "catppuccin:lock",
    "material-icon-theme": "material-icon-theme:lock",
    "fluent-color": "fluent-color:lock-closed-20",
    "icon-park": "icon-park:lock",
    "streamline-color": "streamline-color:key-flat",
    lucide: "lucide:lock",
    "withicons-soft3d": "withicons-soft3d:lock",
    "withicons-sticker": "withicons-sticker:lock",
    "withicons-anime": "withicons-anime:lock",
    "withicons-glass": "withicons-glass:lock",
    "withicons-gothic": "withicons-gothic:lock",
    "withicons-pastel": "withicons-pastel:lock",
  },
  MenuFoldOutlined: {
    "vscode-icons": "codicon:layout-sidebar-right-off",
    catppuccin: { icon: "lucide:panel-right-close", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:layout-sidebar-right-off",
    "fluent-color": "icon-park:menu-fold",
    "icon-park": "icon-park:menu-fold",
    "streamline-color": "streamline-color:layout-window-1-flat",
    lucide: "lucide:panel-right-close",
    "withicons-soft3d": "withicons-soft3d:panel-right-close",
    "withicons-sticker": "withicons-sticker:panel-right-close",
    "withicons-anime": "withicons-anime:panel-right-close",
    "withicons-glass": "withicons-glass:panel-right-close",
    "withicons-gothic": "withicons-gothic:panel-right-close",
    "withicons-pastel": "withicons-pastel:panel-right-close",
  },
  MenuUnfoldOutlined: {
    "vscode-icons": "codicon:layout-sidebar-right",
    catppuccin: { icon: "lucide:panel-right-open", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:layout-sidebar-right",
    "fluent-color": "icon-park:menu-unfold",
    "icon-park": "icon-park:menu-unfold",
    "streamline-color": "streamline-color:layout-window-2-flat",
    lucide: "lucide:panel-right-open",
    "withicons-soft3d": "withicons-soft3d:panel-right",
    "withicons-sticker": "withicons-sticker:panel-right",
    "withicons-anime": "withicons-anime:panel-right",
    "withicons-glass": "withicons-glass:panel-right",
    "withicons-gothic": "withicons-gothic:panel-right",
    "withicons-pastel": "withicons-pastel:panel-right",
  },
  MinusCircleOutlined: {
    "vscode-icons": { icon: "codicon:stop-circle", color: "var(--coral)" },
    catppuccin: { icon: "lucide:circle-stop", color: "var(--ctp-red)" },
    "material-icon-theme": { icon: "codicon:stop-circle", color: "var(--coral)" },
    "fluent-color": "fluent-color:error-circle-20",
    "icon-park": "icon-park:reduce-one",
    "streamline-color": "streamline-color:button-stop-flat",
    lucide: "lucide:circle-stop",
    "withicons-soft3d": "withicons-soft3d:circle-stop",
    "withicons-sticker": "withicons-sticker:circle-stop",
    "withicons-anime": "withicons-anime:circle-stop",
    "withicons-glass": "withicons-glass:circle-stop",
    "withicons-gothic": "withicons-gothic:circle-stop",
    "withicons-pastel": "withicons-pastel:circle-stop",
  },
  MinusOutlined: {
    "vscode-icons": "codicon:remove",
    catppuccin: { icon: "lucide:minus", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:remove",
    "fluent-color": "icon-park:minus",
    "icon-park": "icon-park:minus",
    "streamline-color": "icon-park:minus",
    lucide: "lucide:minus",
    "withicons-soft3d": "codicon:remove",
    "withicons-sticker": "codicon:remove",
    "withicons-anime": "codicon:remove",
    "withicons-glass": "codicon:remove",
    "withicons-gothic": "codicon:remove",
    "withicons-pastel": "codicon:remove",
  },
  MoreOutlined: {
    "vscode-icons": "codicon:kebab-vertical",
    catppuccin: { icon: "lucide:ellipsis-vertical", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:kebab-vertical",
    "fluent-color": "icon-park:more-one",
    "icon-park": "icon-park:more-one",
    "streamline-color": "streamline-color:horizontal-menu-circle-flat",
    lucide: "lucide:ellipsis-vertical",
    "withicons-soft3d": "withicons-soft3d:more-vertical",
    "withicons-sticker": "withicons-sticker:more-vertical",
    "withicons-anime": "withicons-anime:more-vertical",
    "withicons-glass": "withicons-glass:more-vertical",
    "withicons-gothic": "withicons-gothic:more-vertical",
    "withicons-pastel": "withicons-pastel:more-vertical",
  },
  PauseCircleOutlined: {
    "vscode-icons": { icon: "codicon:debug-pause", color: "var(--amber)" },
    catppuccin: { icon: "lucide:circle-pause", color: "var(--ctp-yellow)" },
    "material-icon-theme": { icon: "codicon:debug-pause", color: "var(--amber)" },
    "fluent-color": "icon-park:pause-one",
    "icon-park": "icon-park:pause-one",
    "streamline-color": "streamline-color:button-pause-2-flat",
    lucide: "lucide:circle-pause",
    "withicons-soft3d": "withicons-soft3d:circle-pause",
    "withicons-sticker": "withicons-sticker:circle-pause",
    "withicons-anime": "withicons-anime:circle-pause",
    "withicons-glass": "withicons-glass:circle-pause",
    "withicons-gothic": "withicons-gothic:circle-pause",
    "withicons-pastel": "withicons-pastel:circle-pause",
  },
  PlayCircleOutlined: {
    "vscode-icons": { icon: "codicon:play-circle", color: "var(--green)" },
    catppuccin: { icon: "lucide:circle-play", color: "var(--ctp-green)" },
    "material-icon-theme": { icon: "codicon:play-circle", color: "var(--green)" },
    "fluent-color": "fluent-color:fast-forward-circle-24",
    "icon-park": "icon-park:play",
    "streamline-color": "streamline-color:button-play-flat",
    lucide: "lucide:circle-play",
    "withicons-soft3d": "withicons-soft3d:circle-play",
    "withicons-sticker": "withicons-sticker:circle-play",
    "withicons-anime": "withicons-anime:circle-play",
    "withicons-glass": "withicons-glass:circle-play",
    "withicons-gothic": "withicons-gothic:circle-play",
    "withicons-pastel": "withicons-pastel:circle-play",
  },
  PlusOutlined: {
    "vscode-icons": "codicon:add",
    catppuccin: { icon: "lucide:plus", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:add",
    "fluent-color": "fluent-color:add-circle-20",
    "icon-park": "icon-park:plus",
    "streamline-color": "streamline-color:add-1-flat",
    lucide: "lucide:plus",
    "withicons-soft3d": "withicons-soft3d:plus",
    "withicons-sticker": "withicons-sticker:plus",
    "withicons-anime": "withicons-anime:plus",
    "withicons-glass": "withicons-glass:plus",
    "withicons-gothic": "withicons-gothic:plus",
    "withicons-pastel": "withicons-pastel:plus",
  },
  PoweroffOutlined: {
    "vscode-icons": { icon: "codicon:debug-stop", color: "var(--coral)" },
    catppuccin: { icon: "lucide:power", color: "var(--ctp-red)" },
    "material-icon-theme": { icon: "codicon:debug-stop", color: "var(--coral)" },
    "fluent-color": "icon-park:power",
    "icon-park": "icon-park:power",
    "streamline-color": "streamline-color:button-power-1-flat",
    lucide: "lucide:power",
    "withicons-soft3d": "withicons-soft3d:power",
    "withicons-sticker": "withicons-sticker:power",
    "withicons-anime": "withicons-anime:power",
    "withicons-glass": "withicons-glass:power",
    "withicons-gothic": "withicons-gothic:power",
    "withicons-pastel": "withicons-pastel:power",
  },
  QuestionCircleOutlined: {
    "vscode-icons": "codicon:question",
    catppuccin: { icon: "lucide:circle-question-mark", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:question",
    "fluent-color": "fluent-color:question-circle-20",
    "icon-park": "icon-park:help",
    "streamline-color": "streamline-color:help-question-1-flat",
    lucide: "lucide:circle-question-mark",
    "withicons-soft3d": "withicons-soft3d:help-circle",
    "withicons-sticker": "withicons-sticker:help-circle",
    "withicons-anime": "withicons-anime:help-circle",
    "withicons-glass": "withicons-glass:help-circle",
    "withicons-gothic": "withicons-gothic:help-circle",
    "withicons-pastel": "withicons-pastel:help-circle",
  },
  ReloadOutlined: {
    "vscode-icons": "codicon:refresh",
    catppuccin: { icon: "lucide:rotate-cw", color: "var(--ctp-blue)" },
    "material-icon-theme": { icon: "codicon:refresh", color: "var(--teal)" },
    "fluent-color": "fluent-color:arrow-sync-20",
    "icon-park": "icon-park:refresh",
    "streamline-color": "streamline-color:arrow-reload-horizontal-1-flat",
    lucide: "lucide:rotate-cw",
    "withicons-soft3d": "withicons-soft3d:rotate-cw",
    "withicons-sticker": "withicons-sticker:rotate-cw",
    "withicons-anime": "withicons-anime:rotate-cw",
    "withicons-glass": "withicons-glass:rotate-cw",
    "withicons-gothic": "withicons-gothic:rotate-cw",
    "withicons-pastel": "withicons-pastel:rotate-cw",
  },
  RightOutlined: {
    "vscode-icons": "codicon:chevron-right",
    catppuccin: { icon: "lucide:chevron-right", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:chevron-right",
    "fluent-color": "icon-park:right",
    "icon-park": "icon-park:right",
    "streamline-color": "streamline-color:next",
    lucide: "lucide:chevron-right",
    "withicons-soft3d": "withicons-soft3d:chevron-right",
    "withicons-sticker": "withicons-sticker:chevron-right",
    "withicons-anime": "withicons-anime:chevron-right",
    "withicons-glass": "withicons-glass:chevron-right",
    "withicons-gothic": "withicons-gothic:chevron-right",
    "withicons-pastel": "withicons-pastel:chevron-right",
  },
  SearchOutlined: {
    "vscode-icons": "codicon:search",
    catppuccin: "catppuccin:search",
    "material-icon-theme": "material-icon-theme:search",
    "fluent-color": "fluent-color:search-visual-20",
    "icon-park": "icon-park:search",
    "streamline-color": "streamline-color:magnifying-glass-flat",
    lucide: "lucide:search",
    "withicons-soft3d": "withicons-soft3d:search",
    "withicons-sticker": "withicons-sticker:search",
    "withicons-anime": "withicons-anime:search",
    "withicons-glass": "withicons-glass:search",
    "withicons-gothic": "withicons-gothic:search",
    "withicons-pastel": "withicons-pastel:search",
  },
  SettingOutlined: {
    "vscode-icons": "vscode-icons:file-type-config",
    catppuccin: "catppuccin:config",
    "material-icon-theme": "material-icon-theme:settings",
    "fluent-color": "fluent-color:settings-20",
    "icon-park": "icon-park:setting-two",
    "streamline-color": "streamline-color:cog-flat",
    lucide: "lucide:settings",
    "withicons-soft3d": "withicons-soft3d:settings",
    "withicons-sticker": "withicons-sticker:settings",
    "withicons-anime": "withicons-anime:settings",
    "withicons-glass": "withicons-glass:settings",
    "withicons-gothic": "withicons-gothic:settings",
    "withicons-pastel": "withicons-pastel:settings",
  },
  ShrinkOutlined: {
    "vscode-icons": "codicon:screen-normal",
    catppuccin: { icon: "lucide:minimize-2", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:screen-normal",
    "fluent-color": "icon-park:off-screen",
    "icon-park": "icon-park:off-screen",
    "streamline-color": "streamline-color:arrow-shrink-flat",
    lucide: "lucide:minimize-2",
    "withicons-soft3d": "withicons-soft3d:minimize-2",
    "withicons-sticker": "withicons-sticker:minimize-2",
    "withicons-anime": "withicons-anime:minimize-2",
    "withicons-glass": "withicons-glass:minimize-2",
    "withicons-gothic": "withicons-gothic:minimize-2",
    "withicons-pastel": "withicons-pastel:minimize-2",
  },
  BorderOutlined: {
    "vscode-icons": "codicon:chrome-maximize",
    catppuccin: { icon: "lucide:square", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:chrome-maximize",
    "fluent-color": "icon-park:full-screen",
    "icon-park": "icon-park:full-screen",
    "streamline-color": "icon-park:full-screen",
    lucide: "lucide:square",
    "withicons-soft3d": "codicon:chrome-maximize",
    "withicons-sticker": "codicon:chrome-maximize",
    "withicons-anime": "codicon:chrome-maximize",
    "withicons-glass": "codicon:chrome-maximize",
    "withicons-gothic": "codicon:chrome-maximize",
    "withicons-pastel": "codicon:chrome-maximize",
  },
  CloseOutlined: {
    "vscode-icons": "codicon:close",
    catppuccin: { icon: "lucide:x", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:close",
    "fluent-color": "icon-park:close",
    "icon-park": "icon-park:close",
    "streamline-color": "icon-park:close",
    lucide: "lucide:x",
    "withicons-soft3d": "codicon:close",
    "withicons-sticker": "codicon:close",
    "withicons-anime": "codicon:close",
    "withicons-glass": "codicon:close",
    "withicons-gothic": "codicon:close",
    "withicons-pastel": "codicon:close",
  },
  CommandOutlined: {
    "vscode-icons": "codicon:terminal-cmd",
    catppuccin: { icon: "lucide:command", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:terminal-cmd",
    "fluent-color": "icon-park:command",
    "icon-park": "icon-park:command",
    "streamline-color": "streamline-color:command-flat",
    lucide: "lucide:command",
    "withicons-soft3d": "withicons-soft3d:command",
    "withicons-sticker": "withicons-sticker:command",
    "withicons-anime": "withicons-anime:command",
    "withicons-glass": "withicons-glass:command",
    "withicons-gothic": "withicons-gothic:command",
    "withicons-pastel": "withicons-pastel:command",
  },
  RestoreOutlined: {
    "vscode-icons": "codicon:chrome-restore",
    catppuccin: { icon: "lucide:copy", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:chrome-restore",
    "fluent-color": "icon-park:off-screen",
    "icon-park": "icon-park:off-screen",
    "streamline-color": "icon-park:off-screen",
    lucide: "lucide:copy",
    "withicons-soft3d": "codicon:chrome-restore",
    "withicons-sticker": "codicon:chrome-restore",
    "withicons-anime": "codicon:chrome-restore",
    "withicons-glass": "codicon:chrome-restore",
    "withicons-gothic": "codicon:chrome-restore",
    "withicons-pastel": "codicon:chrome-restore",
  },
  StopOutlined: {
    "vscode-icons": { icon: "codicon:circle-slash", color: "var(--coral)" },
    catppuccin: { icon: "lucide:ban", color: "var(--ctp-red)" },
    "material-icon-theme": { icon: "codicon:circle-slash", color: "var(--coral)" },
    "fluent-color": "fluent-color:dismiss-circle-20",
    "icon-park": "icon-park:forbid",
    "streamline-color": "streamline-color:button-stop-flat",
    lucide: "lucide:ban",
    "withicons-soft3d": "withicons-soft3d:ban",
    "withicons-sticker": "withicons-sticker:ban",
    "withicons-anime": "withicons-anime:ban",
    "withicons-glass": "withicons-glass:ban",
    "withicons-gothic": "withicons-gothic:ban",
    "withicons-pastel": "withicons-pastel:ban",
  },
  SyncOutlined: {
    "vscode-icons": "codicon:sync",
    catppuccin: { icon: "lucide:refresh-cw", color: "var(--ctp-blue)" },
    "material-icon-theme": { icon: "codicon:sync", color: "var(--teal)" },
    "fluent-color": "fluent-color:arrow-sync-20",
    "icon-park": "icon-park:sync",
    "streamline-color": "streamline-color:arrow-reload-horizontal-2-flat",
    lucide: "lucide:refresh-cw",
    "withicons-soft3d": "withicons-soft3d:refresh",
    "withicons-sticker": "withicons-sticker:refresh",
    "withicons-anime": "withicons-anime:refresh",
    "withicons-glass": "withicons-glass:refresh",
    "withicons-gothic": "withicons-gothic:refresh",
    "withicons-pastel": "withicons-pastel:refresh",
  },
  TableOutlined: {
    "vscode-icons": "codicon:table",
    catppuccin: { icon: "lucide:table", color: "var(--ctp-teal)" },
    "material-icon-theme": "material-icon-theme:table",
    "fluent-color": "fluent-color:table-20",
    "icon-park": "icon-park:table-file",
    "streamline-color": "icon-park:table-file",
    lucide: "lucide:table",
    "withicons-soft3d": "withicons-soft3d:table",
    "withicons-sticker": "withicons-sticker:table",
    "withicons-anime": "withicons-anime:table",
    "withicons-glass": "withicons-glass:table",
    "withicons-gothic": "withicons-gothic:table",
    "withicons-pastel": "withicons-pastel:table",
  },
  TagOutlined: {
    "vscode-icons": "codicon:tag",
    catppuccin: { icon: "lucide:tag", color: "var(--ctp-mauve)" },
    "material-icon-theme": { icon: "codicon:tag", color: "var(--violet)" },
    "fluent-color": "fluent-color:bookmark-20",
    "icon-park": "icon-park:tag-one",
    "streamline-color": "streamline-color:tag-flat",
    lucide: "lucide:tag",
    "withicons-soft3d": "withicons-soft3d:tag",
    "withicons-sticker": "withicons-sticker:tag",
    "withicons-anime": "withicons-anime:tag",
    "withicons-glass": "withicons-glass:tag",
    "withicons-gothic": "withicons-gothic:tag",
    "withicons-pastel": "withicons-pastel:tag",
  },
  VerticalAlignBottomOutlined: {
    "vscode-icons": "codicon:fold-down",
    catppuccin: { icon: "lucide:arrow-down-to-line", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:fold-down",
    "fluent-color": "icon-park:to-bottom",
    "icon-park": "icon-park:to-bottom",
    "streamline-color": "icon-park:to-bottom",
    lucide: "lucide:arrow-down-to-line",
    "withicons-soft3d": "withicons-soft3d:arrow-down-to-line",
    "withicons-sticker": "withicons-sticker:arrow-down-to-line",
    "withicons-anime": "withicons-anime:arrow-down-to-line",
    "withicons-glass": "withicons-glass:arrow-down-to-line",
    "withicons-gothic": "withicons-gothic:arrow-down-to-line",
    "withicons-pastel": "withicons-pastel:arrow-down-to-line",
  },
  VerticalAlignMiddleOutlined: {
    "vscode-icons": "codicon:fold",
    catppuccin: { icon: "lucide:chevrons-down-up", color: "var(--ctp-text)" },
    "material-icon-theme": "codicon:fold",
    "fluent-color": "icon-park:collapse-text-input",
    "icon-park": "icon-park:collapse-text-input",
    "streamline-color": "icon-park:collapse-text-input",
    lucide: "lucide:chevrons-down-up",
    "withicons-soft3d": "withicons-soft3d:chevrons-up-down",
    "withicons-sticker": "withicons-sticker:chevrons-up-down",
    "withicons-anime": "withicons-anime:chevrons-up-down",
    "withicons-glass": "withicons-glass:chevrons-up-down",
    "withicons-gothic": "withicons-gothic:chevrons-up-down",
    "withicons-pastel": "withicons-pastel:chevrons-up-down",
  },
  WarningOutlined: {
    "vscode-icons": { icon: "codicon:warning", color: "var(--amber)" },
    catppuccin: { icon: "lucide:triangle-alert", color: "var(--ctp-yellow)" },
    "material-icon-theme": { icon: "codicon:warning", color: "var(--amber)" },
    "fluent-color": "fluent-color:warning-20",
    "icon-park": "icon-park:attention",
    "streamline-color": "streamline-color:dangerous-zone-sign-flat",
    lucide: "lucide:triangle-alert",
    "withicons-soft3d": "withicons-soft3d:alert-triangle",
    "withicons-sticker": "withicons-sticker:alert-triangle",
    "withicons-anime": "withicons-anime:alert-triangle",
    "withicons-glass": "withicons-glass:alert-triangle",
    "withicons-gothic": "withicons-gothic:alert-triangle",
    "withicons-pastel": "withicons-pastel:alert-triangle",
  },
} satisfies Record<string, Record<IconPackId, IconSpec>>;

type IconName = keyof typeof ICON_MAP;

export interface AppIconProps extends HTMLAttributes<HTMLSpanElement> {
  rotate?: number;
  spin?: boolean;
  packOverride?: IconPackId;
}

function IconifySpan({
  spec,
  rotate,
  spin,
  style,
  className,
  ...rest
}: Omit<AppIconProps, "packOverride"> & { spec: IconSpec }) {
  const { icon, color } = typeof spec === "string" ? { icon: spec, color: undefined } : spec;
  const { color: styleColor, ...restStyle } = style ?? {};
  const resolvedColor = color !== undefined && styleColor !== "var(--lime)" ? color : styleColor;
  const transform =
    rotate !== undefined
      ? [style?.transform, `rotate(${rotate}deg)`].filter(Boolean).join(" ")
      : style?.transform;
  const mergedStyle: CSSProperties | undefined =
    style !== undefined || resolvedColor !== undefined || rotate !== undefined
      ? {
          ...restStyle,
          ...(resolvedColor !== undefined ? { "--icon-color": resolvedColor } : {}),
          ...(transform !== undefined ? { transform } : {}),
        }
      : undefined;
  const cls = ["anticon", spin ? "anticon-spin" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <span aria-hidden={rest["aria-label"] ? undefined : true} className={cls} style={mergedStyle} {...rest}>
      <Icon icon={icon} width="1em" height="1em" aria-hidden="true" />
    </span>
  );
}

function createPackIcon(name: IconName): ComponentType<AppIconProps> {
  function PackIcon({ packOverride, ...props }: AppIconProps) {
    const iconPackId = useAppearanceStore((state) => state.iconPackId);
    const activePack = packOverride ?? iconPackId;
    useIconPackReady(activePack);
    return <IconifySpan spec={ICON_MAP[name][activePack]} {...props} />;
  }
  PackIcon.displayName = name;
  return PackIcon;
}

export const ApartmentOutlined = createPackIcon("ApartmentOutlined");
export const ApiOutlined = createPackIcon("ApiOutlined");
export const ArrowLeftOutlined = createPackIcon("ArrowLeftOutlined");
export const ArrowUpOutlined = createPackIcon("ArrowUpOutlined");
export const BlockOutlined = createPackIcon("BlockOutlined");
export const BuildOutlined = createPackIcon("BuildOutlined");
export const CaretRightOutlined = createPackIcon("CaretRightOutlined");
export const CheckCircleOutlined = createPackIcon("CheckCircleOutlined");
export const CheckOutlined = createPackIcon("CheckOutlined");
export const ClearOutlined = createPackIcon("ClearOutlined");
export const CloudDownloadOutlined = createPackIcon("CloudDownloadOutlined");
export const CodeOutlined = createPackIcon("CodeOutlined");
export const CodeSandboxOutlined = createPackIcon("CodeSandboxOutlined");
export const ColumnHeightOutlined = createPackIcon("ColumnHeightOutlined");
export const CopyOutlined = createPackIcon("CopyOutlined");
export const DeleteOutlined = createPackIcon("DeleteOutlined");
export const DisconnectOutlined = createPackIcon("DisconnectOutlined");
export const DownOutlined = createPackIcon("DownOutlined");
export const DownloadOutlined = createPackIcon("DownloadOutlined");
export const EnterOutlined = createPackIcon("EnterOutlined");
export const ExpandAltOutlined = createPackIcon("ExpandAltOutlined");
export const ExportOutlined = createPackIcon("ExportOutlined");
export const EyeInvisibleOutlined = createPackIcon("EyeInvisibleOutlined");
export const EyeOutlined = createPackIcon("EyeOutlined");
export const FileOutlined = createPackIcon("FileOutlined");
export const FileTextOutlined = createPackIcon("FileTextOutlined");
export const FolderOpenOutlined = createPackIcon("FolderOpenOutlined");
export const FolderOutlined = createPackIcon("FolderOutlined");
export const HddOutlined = createPackIcon("HddOutlined");
export const HistoryOutlined = createPackIcon("HistoryOutlined");
export const InfoCircleOutlined = createPackIcon("InfoCircleOutlined");
export const LineChartOutlined = createPackIcon("LineChartOutlined");
export const LinkOutlined = createPackIcon("LinkOutlined");
export const LockOutlined = createPackIcon("LockOutlined");
export const MenuFoldOutlined = createPackIcon("MenuFoldOutlined");
export const MenuUnfoldOutlined = createPackIcon("MenuUnfoldOutlined");
export const MinusCircleOutlined = createPackIcon("MinusCircleOutlined");
export const MinusOutlined = createPackIcon("MinusOutlined");
export const MoreOutlined = createPackIcon("MoreOutlined");
export const PauseCircleOutlined = createPackIcon("PauseCircleOutlined");
export const PlayCircleOutlined = createPackIcon("PlayCircleOutlined");
export const PlusOutlined = createPackIcon("PlusOutlined");
export const PoweroffOutlined = createPackIcon("PoweroffOutlined");
export const QuestionCircleOutlined = createPackIcon("QuestionCircleOutlined");
export const ReloadOutlined = createPackIcon("ReloadOutlined");
export const RightOutlined = createPackIcon("RightOutlined");
export const SearchOutlined = createPackIcon("SearchOutlined");
export const SettingOutlined = createPackIcon("SettingOutlined");
export const ShrinkOutlined = createPackIcon("ShrinkOutlined");
export const BorderOutlined = createPackIcon("BorderOutlined");
export const CloseOutlined = createPackIcon("CloseOutlined");
export const CommandOutlined = createPackIcon("CommandOutlined");
export const RestoreOutlined = createPackIcon("RestoreOutlined");
export const StopOutlined = createPackIcon("StopOutlined");
export const SyncOutlined = createPackIcon("SyncOutlined");
export const TableOutlined = createPackIcon("TableOutlined");
export const TagOutlined = createPackIcon("TagOutlined");
export const VerticalAlignBottomOutlined = createPackIcon("VerticalAlignBottomOutlined");
export const VerticalAlignMiddleOutlined = createPackIcon("VerticalAlignMiddleOutlined");
export const WarningOutlined = createPackIcon("WarningOutlined");

type RichFsPack = "vscode-icons" | "catppuccin" | "material-icon-theme";

function isRichFsPack(pack: IconPackId): pack is RichFsPack {
  return pack === "vscode-icons" || pack === "catppuccin" || pack === "material-icon-theme";
}

function resolveFolderSpec(pack: RichFsPack, name: string, open: boolean, isRoot?: boolean): string | null {
  if (isRoot) {
    if (pack === "vscode-icons") {
      return open ? "vscode-icons:default-root-folder-opened" : "vscode-icons:default-root-folder";
    }
    if (pack === "material-icon-theme") {
      return open ? "material-icon-theme:folder-core-open" : "material-icon-theme:folder-core";
    }
    return open ? "catppuccin:root-open" : "catppuccin:root";
  }
  const lower = name.toLowerCase();
  if (lower === "etc" || lower === "conf" || lower === "config" || lower === ".config") {
    if (pack === "vscode-icons") {
      return open ? "vscode-icons:folder-type-config-opened" : "vscode-icons:folder-type-config";
    }
    if (pack === "material-icon-theme") {
      return open ? "material-icon-theme:folder-config-open" : "material-icon-theme:folder-config";
    }
    return open ? "catppuccin:folder-config-open" : "catppuccin:folder-config";
  }
  if (lower === "var" || lower === "log" || lower === "logs") {
    if (pack === "vscode-icons") {
      return open ? "vscode-icons:folder-type-log-opened" : "vscode-icons:folder-type-log";
    }
    if (pack === "material-icon-theme") {
      return open ? "material-icon-theme:folder-log-open" : "material-icon-theme:folder-log";
    }
    return open ? "catppuccin:folder-audit-open" : "catppuccin:folder-audit";
  }
  if (
    lower === "db" ||
    lower === "data" ||
    lower === "database" ||
    lower === "postgres" ||
    lower === "mysql" ||
    lower === "redis"
  ) {
    if (pack === "vscode-icons") {
      return open ? "vscode-icons:folder-type-db-opened" : "vscode-icons:folder-type-db";
    }
    if (pack === "material-icon-theme") {
      return open ? "material-icon-theme:folder-database-open" : "material-icon-theme:folder-database";
    }
    return open ? "catppuccin:folder-database-open" : "catppuccin:folder-database";
  }
  if (lower === "docker" || lower === ".docker") {
    if (pack === "vscode-icons") {
      return open ? "vscode-icons:folder-type-docker-opened" : "vscode-icons:folder-type-docker";
    }
    if (pack === "material-icon-theme") {
      return open ? "material-icon-theme:folder-docker-open" : "material-icon-theme:folder-docker";
    }
    return open ? "catppuccin:folder-docker-open" : "catppuccin:folder-docker";
  }
  return null;
}

function resolveFileSpec(pack: RichFsPack, name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.startsWith("dockerfile") || lower.endsWith(".dockerfile") || lower === ".dockerignore") {
    return pack === "vscode-icons"
      ? "vscode-icons:file-type-docker"
      : pack === "material-icon-theme"
        ? "material-icon-theme:docker"
        : "catppuccin:docker";
  }
  if (lower === "compose.yaml" || lower === "compose.yml" || lower.startsWith("docker-compose.")) {
    return pack === "vscode-icons"
      ? "vscode-icons:file-type-docker2"
      : pack === "material-icon-theme"
        ? "material-icon-theme:docker"
        : "catppuccin:docker-compose";
  }
  if (lower === ".env" || lower.startsWith(".env.") || lower.endsWith(".env")) {
    return pack === "vscode-icons"
      ? "vscode-icons:file-type-dotenv"
      : pack === "material-icon-theme"
        ? "material-icon-theme:tune"
        : "catppuccin:env";
  }
  if (
    lower === "hosts" ||
    lower === "hostname" ||
    lower === "resolv.conf" ||
    lower === "passwd" ||
    lower === "group" ||
    lower === "shadow" ||
    lower === "fstab" ||
    lower === "crontab"
  ) {
    return pack === "vscode-icons"
      ? "vscode-icons:file-type-config"
      : pack === "material-icon-theme"
        ? "material-icon-theme:settings"
        : "catppuccin:config";
  }
  if (lower === ".bashrc" || lower === ".bash_profile" || lower === ".profile" || lower === ".zshrc") {
    return pack === "vscode-icons"
      ? "vscode-icons:file-type-shell"
      : pack === "material-icon-theme"
        ? "material-icon-theme:console"
        : "catppuccin:bash";
  }
  const dot = lower.lastIndexOf(".");
  const ext = dot >= 0 ? lower.slice(dot + 1) : "";
  switch (ext) {
    case "json":
    case "jsonc":
    case "json5":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-json"
        : pack === "material-icon-theme"
          ? "material-icon-theme:json"
          : "catppuccin:json";
    case "yaml":
    case "yml":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-yaml"
        : pack === "material-icon-theme"
          ? "material-icon-theme:yaml"
          : "catppuccin:yaml";
    case "toml":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-toml"
        : pack === "material-icon-theme"
          ? "material-icon-theme:toml"
          : "catppuccin:toml";
    case "conf":
    case "cfg":
    case "ini":
    case "cnf":
    case "properties":
    case "service":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-config"
        : pack === "material-icon-theme"
          ? "material-icon-theme:settings"
          : "catppuccin:config";
    case "sh":
    case "bash":
    case "zsh":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-shell"
        : pack === "material-icon-theme"
          ? "material-icon-theme:console"
          : "catppuccin:bash";
    case "js":
    case "mjs":
    case "cjs":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-js"
        : pack === "material-icon-theme"
          ? "material-icon-theme:javascript"
          : "catppuccin:javascript";
    case "ts":
    case "mts":
    case "cts":
    case "tsx":
    case "jsx":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-typescript"
        : pack === "material-icon-theme"
          ? "material-icon-theme:typescript"
          : "catppuccin:typescript";
    case "py":
    case "pyc":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-python"
        : pack === "material-icon-theme"
          ? "material-icon-theme:python"
          : "catppuccin:python";
    case "go":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-go"
        : pack === "material-icon-theme"
          ? "material-icon-theme:go"
          : "catppuccin:go";
    case "md":
    case "markdown":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-markdown"
        : pack === "material-icon-theme"
          ? "material-icon-theme:markdown"
          : "catppuccin:markdown";
    case "log":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-log"
        : pack === "material-icon-theme"
          ? "material-icon-theme:log"
          : "catppuccin:log";
    case "sql":
    case "db":
    case "sqlite":
    case "sqlite3":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-sql"
        : pack === "material-icon-theme"
          ? "material-icon-theme:database"
          : "catppuccin:database";
    case "lock":
      return pack === "vscode-icons"
        ? "codicon:lock"
        : pack === "material-icon-theme"
          ? "material-icon-theme:lock"
          : "catppuccin:lock";
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
    case "ico":
    case "svg":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-image"
        : pack === "material-icon-theme"
          ? "material-icon-theme:image"
          : "catppuccin:image";
    case "so":
    case "bin":
    case "exe":
    case "o":
    case "a":
    case "wasm":
      return pack === "vscode-icons"
        ? "vscode-icons:file-type-binary"
        : pack === "material-icon-theme"
          ? "material-icon-theme:hex"
          : "catppuccin:binary";
    default:
      return null;
  }
}

export function FolderEntryIcon({
  name,
  open = false,
  isRoot = false,
  style,
}: {
  name: string;
  open?: boolean | undefined;
  isRoot?: boolean | undefined;
  style?: CSSProperties | undefined;
}) {
  const iconPackId = useAppearanceStore((state) => state.iconPackId);
  const ready = useIconPackReady(iconPackId);
  if (ready && isRichFsPack(iconPackId)) {
    const spec = resolveFolderSpec(iconPackId, name, open, isRoot);
    if (spec) return <IconifySpan spec={spec} style={style} />;
  }
  if (isRoot) return <HddOutlined style={style} />;
  return open ? <FolderOpenOutlined style={style} /> : <FolderOutlined style={style} />;
}

export function FileEntryIcon({ entry }: { entry: FsEntry }) {
  const iconPackId = useAppearanceStore((state) => state.iconPackId);
  const ready = useIconPackReady(iconPackId);
  const richPack = ready && isRichFsPack(iconPackId) ? iconPackId : null;

  if (entry.kind === "dir") {
    return (
      <FolderEntryIcon
        name={entry.name}
        style={iconPackId === "lucide" ? { color: "var(--fog)" } : undefined}
      />
    );
  }
  if (entry.kind === "link") {
    if (richPack) {
      return (
        <IconifySpan
          spec={
            richPack === "vscode-icons"
              ? { icon: "codicon:file-symlink-file", color: "var(--teal)" }
              : richPack === "material-icon-theme"
                ? "material-icon-theme:url"
                : "catppuccin:symlink"
          }
        />
      );
    }
    return <LinkOutlined style={{ color: "var(--teal)" }} />;
  }
  if (entry.kind === "char" || entry.kind === "block" || entry.kind === "fifo" || entry.kind === "socket") {
    return <ApiOutlined style={{ color: "var(--ash)" }} />;
  }
  if (richPack) {
    const spec = resolveFileSpec(richPack, entry.name);
    if (spec) return <IconifySpan spec={spec} />;
  }
  return <FileTextOutlined style={iconPackId === "lucide" ? { color: "var(--fog)" } : undefined} />;
}
