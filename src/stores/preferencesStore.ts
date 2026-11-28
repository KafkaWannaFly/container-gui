import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { readLegacyJSON, zodStorage } from "./persist";

const LogsPreferencesSchema = z.object({
  stamps: z.string(),
  wrap: z.boolean(),
  pretty: z.boolean(),
});

const ImageViewSchema = z.enum(["dockerfile", "layers"]);
const ImageLayersSchema = z.enum(["table", "raw"]);

const ImagePreferencesSchema = z.object({
  view: ImageViewSchema,
  layers: ImageLayersSchema,
  wrap: z.boolean(),
});

const FilesPreferencesSchema = z.object({
  hidden: z.boolean(),
  wrap: z.boolean(),
});

const ExecPreferencesSchema = z.object({
  cheatsheet: z.boolean(),
});

const PreferencesSchema = z.object({
  logs: LogsPreferencesSchema,
  image: ImagePreferencesSchema,
  files: FilesPreferencesSchema,
  exec: ExecPreferencesSchema,
  sections: z.record(z.string(), z.array(z.string())),
});

export type LogsPreferences = z.infer<typeof LogsPreferencesSchema>;
export type ImageView = z.infer<typeof ImageViewSchema>;
export type ImageLayers = z.infer<typeof ImageLayersSchema>;
export type ImagePreferences = z.infer<typeof ImagePreferencesSchema>;
export type FilesPreferences = z.infer<typeof FilesPreferencesSchema>;
export type ExecPreferences = z.infer<typeof ExecPreferencesSchema>;
type Preferences = z.infer<typeof PreferencesSchema>;

interface PreferencesState extends Preferences {
  setLogs: (patch: Partial<LogsPreferences>) => void;
  setImage: (patch: Partial<ImagePreferences>) => void;
  setFiles: (patch: Partial<FilesPreferences>) => void;
  setExec: (patch: Partial<ExecPreferences>) => void;
  /** Collapse or expand one section inside a page scope. */
  toggleSection: (scope: string, id: string) => void;
  /** Replace the closed-section list for a page scope. */
  setSections: (scope: string, ids: string[]) => void;
}

const DEFAULTS: Preferences = {
  logs: { stamps: "local", wrap: true, pretty: true },
  image: { view: "dockerfile", layers: "table", wrap: false },
  files: { hidden: false, wrap: false },
  exec: { cheatsheet: true },
  sections: {},
};

const LEGACY_SECTION_SCOPES = [
  "info.sections",
  "image.sections",
  "image-detail.overview",
  "image-detail.sections",
  "volume-detail.overview",
] as const;

/**
 * Preferences written before this store existed used one localStorage key per
 * setting; read them once so the first launch after the refactor keeps them.
 */
const legacy: Preferences = {
  logs: {
    stamps: readLegacyJSON("logs.timestamps", z.string()) ?? DEFAULTS.logs.stamps,
    wrap: readLegacyJSON("logs.wrap", z.boolean()) ?? DEFAULTS.logs.wrap,
    pretty: readLegacyJSON("logs.pretty", z.boolean()) ?? DEFAULTS.logs.pretty,
  },
  image: {
    view: readLegacyJSON("image.view", ImageViewSchema) ?? DEFAULTS.image.view,
    layers: readLegacyJSON("image.layers", ImageLayersSchema) ?? DEFAULTS.image.layers,
    wrap: readLegacyJSON("image.wrap", z.boolean()) ?? DEFAULTS.image.wrap,
  },
  files: {
    hidden: readLegacyJSON("files.hidden", z.boolean()) ?? DEFAULTS.files.hidden,
    wrap: readLegacyJSON("files.wrap", z.boolean()) ?? DEFAULTS.files.wrap,
  },
  exec: {
    cheatsheet: readLegacyJSON("exec.cheatsheet", z.boolean()) ?? DEFAULTS.exec.cheatsheet,
  },
  sections: Object.fromEntries(
    LEGACY_SECTION_SCOPES.flatMap((scope) => {
      const closed = readLegacyJSON(scope, z.array(z.string()));
      return closed ? [[scope, closed]] : [];
    }),
  ),
};

/** Persisted UI preferences shared by views (logs, image, files, exec). */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...legacy,
      setLogs: (patch) => set((state) => ({ logs: { ...state.logs, ...patch } })),
      setImage: (patch) => set((state) => ({ image: { ...state.image, ...patch } })),
      setFiles: (patch) => set((state) => ({ files: { ...state.files, ...patch } })),
      setExec: (patch) => set((state) => ({ exec: { ...state.exec, ...patch } })),
      toggleSection: (scope, id) =>
        set((state) => {
          const closed = state.sections[scope] ?? [];
          const next = closed.includes(id) ? closed.filter((item) => item !== id) : [...closed, id];
          return { sections: { ...state.sections, [scope]: next } };
        }),
      setSections: (scope, ids) => set((state) => ({ sections: { ...state.sections, [scope]: ids } })),
    }),
    {
      name: "cgui:preferences",
      storage: zodStorage(PreferencesSchema),
      partialize: (state) => ({
        logs: state.logs,
        image: state.image,
        files: state.files,
        exec: state.exec,
        sections: state.sections,
      }),
    },
  ),
);

export function useLogsPreferences() {
  const logs = usePreferencesStore((state) => state.logs);
  const setLogs = usePreferencesStore((state) => state.setLogs);
  return { ...logs, setLogs };
}

export function useImagePreferences() {
  const image = usePreferencesStore((state) => state.image);
  const setImage = usePreferencesStore((state) => state.setImage);
  return { ...image, setImage };
}

export function useFilesPreferences() {
  const files = usePreferencesStore((state) => state.files);
  const setFiles = usePreferencesStore((state) => state.setFiles);
  return { ...files, setFiles };
}

export function useExecPreferences() {
  const exec = usePreferencesStore((state) => state.exec);
  const setExec = usePreferencesStore((state) => state.setExec);
  return { ...exec, setExec };
}
