import type { IconPack, IconPackId } from "./types";

export const ICON_PACKS: readonly IconPack[] = (
  [
    {
      id: "vscode-icons",
      name: "VSCode Icons",
      description: "VS Code file & resource icons with Codicons",
      keywords: "vscode-icon vscode icons codicon",
    },
    {
      id: "catppuccin",
      name: "Catppuccin",
      description: "Soothing pastel icons from Catppuccin",
      keywords: "catppuccin pastel",
    },
    {
      id: "material-icon-theme",
      name: "Material Icon Theme",
      description: "Material Design file, folder & resource icons",
      keywords: "material icon theme google",
    },
    {
      id: "fluent-color",
      name: "Fluent UI Color",
      description: "Microsoft Windows 11 multi-color gradient icons",
      keywords: "fluent ui color microsoft windows 11",
    },
    {
      id: "icon-park",
      name: "IconPark",
      description: "ByteDance multi-tone colored interface icons",
      keywords: "iconpark icon-park multicolor bytedance",
    },
    {
      id: "streamline-color",
      name: "Streamline Color",
      description: "Duotone colorful vector interface icons",
      keywords: "streamline color duotone flat",
    },
    {
      id: "lucide",
      name: "Lucide",
      description: "Clean, consistent 2px stroke vector icons",
      keywords: "lucide stroke monochrome",
    },
    {
      id: "withicons-soft3d",
      name: "With Icons Soft 3D",
      description: "Soft, inflated 3D multicolor icons",
      keywords: "withicons soft 3d multicolor",
    },
    {
      id: "withicons-sticker",
      name: "With Icons Sticker",
      description: "Sticker-style multicolor icons",
      keywords: "withicons sticker multicolor",
    },
    {
      id: "withicons-anime",
      name: "With Icons Anime",
      description: "Anime-style multicolor icons",
      keywords: "withicons anime multicolor",
    },
    {
      id: "withicons-glass",
      name: "With Icons Glass",
      description: "Translucent glass-style multicolor icons",
      keywords: "withicons glass translucent multicolor",
    },
    {
      id: "withicons-gothic",
      name: "With Icons Gothic",
      description: "Gothic-style multicolor icons",
      keywords: "withicons gothic multicolor",
    },
    {
      id: "withicons-pastel",
      name: "With Icons Pastel",
      description: "Soft pastel multicolor icons",
      keywords: "withicons pastel multicolor",
    },
  ] satisfies IconPack[]
).toSorted((a, b) => a.name.localeCompare(b.name));

export function getIconPack(id: IconPackId): IconPack {
  return ICON_PACKS.find((p) => p.id === id) ?? ICON_PACKS[0]!;
}
