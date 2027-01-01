import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";
import { migrateWith, readLegacyJSON, retireLegacyKeys, zodStorage } from "./persist";

const ImageViewSchema = z.enum(["dockerfile", "layers"]);
const ImageLayersSchema = z.enum(["table", "raw"]);

const DEFAULTS = {
  logs: { stamps: "local", wrap: true, pretty: true, maxStreams: 30 as number | null },
  image: { view: "dockerfile" as const, layers: "table" as const, wrap: false },
  files: { hidden: false, wrap: false },
  exec: { cheatsheet: true },
  system: { closeToTray: true, autoStart: false },
  sections: {} as Record<string, string[]>,
};

// Every field falls back to its default on its own, so one bad value does not
// discard the rest of the saved preferences.
const LogsPreferencesSchema = z.object({
  stamps: z.string().catch(DEFAULTS.logs.stamps),
  wrap: z.boolean().catch(DEFAULTS.logs.wrap),
  pretty: z.boolean().catch(DEFAULTS.logs.pretty),
  // Positive integer stream budget on /logs, or null for no limit.
  maxStreams: z.number().int().min(1).nullable().catch(DEFAULTS.logs.maxStreams),
});

const ImagePreferencesSchema = z.object({
  view: ImageViewSchema.catch(DEFAULTS.image.view),
  layers: ImageLayersSchema.catch(DEFAULTS.image.layers),
  wrap: z.boolean().catch(DEFAULTS.image.wrap),
});

const FilesPreferencesSchema = z.object({
  hidden: z.boolean().catch(DEFAULTS.files.hidden),
  wrap: z.boolean().catch(DEFAULTS.files.wrap),
});

const ExecPreferencesSchema = z.object({
  cheatsheet: z.boolean().catch(DEFAULTS.exec.cheatsheet),
});

const SystemPreferencesSchema = z.object({
  closeToTray: z.boolean().catch(DEFAULTS.system.closeToTray),
  autoStart: z.boolean().catch(DEFAULTS.system.autoStart),
});

const PreferencesSchema = z.object({
  logs: LogsPreferencesSchema.catch(DEFAULTS.logs),
  image: ImagePreferencesSchema.catch(DEFAULTS.image),
  files: FilesPreferencesSchema.catch(DEFAULTS.files),
  exec: ExecPreferencesSchema.catch(DEFAULTS.exec),
  system: SystemPreferencesSchema.catch(DEFAULTS.system),
  sections: z.record(z.string(), z.array(z.string())).catch(DEFAULTS.sections),
});

const PERSIST_VERSION = 1;
export type LogsPreferences = z.infer<typeof LogsPreferencesSchema>;
export type ImageView = z.infer<typeof ImageViewSchema>;
export type ImageLayers = z.infer<typeof ImageLayersSchema>;
export type ImagePreferences = z.infer<typeof ImagePreferencesSchema>;
export type FilesPreferences = z.infer<typeof FilesPreferencesSchema>;
export type ExecPreferences = z.infer<typeof ExecPreferencesSchema>;
export type SystemPreferences = z.infer<typeof SystemPreferencesSchema>;
type Preferences = z.infer<typeof PreferencesSchema>;

interface PreferencesState extends Preferences {
  setLogs: (patch: Partial<LogsPreferences>) => void;
  setImage: (patch: Partial<ImagePreferences>) => void;
  setFiles: (patch: Partial<FilesPreferences>) => void;
  setExec: (patch: Partial<ExecPreferences>) => void;
  setSystem: (patch: Partial<SystemPreferences>) => void;
  /** Collapse or expand one section inside a page scope. */
  toggleSection: (scope: string, id: string) => void;
  /** Replace the closed-section list for a page scope. */
  setSections: (scope: string, ids: string[]) => void;
}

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
    maxStreams: DEFAULTS.logs.maxStreams,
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
  system: { ...DEFAULTS.system },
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
      setSystem: (patch) => set((state) => ({ system: { ...state.system, ...patch } })),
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
      version: PERSIST_VERSION,
      storage: zodStorage(PreferencesSchema, PERSIST_VERSION),
      migrate: migrateWith(PreferencesSchema, () => legacy),
      partialize: (state) => ({
        logs: state.logs,
        image: state.image,
        files: state.files,
        exec: state.exec,
        system: state.system,
        sections: state.sections,
      }),
    },
  ),
);

retireLegacyKeys(usePreferencesStore, [
  "logs.timestamps",
  "logs.wrap",
  "logs.pretty",
  "image.view",
  "image.layers",
  "image.wrap",
  "files.hidden",
  "files.wrap",
  "exec.cheatsheet",
  ...LEGACY_SECTION_SCOPES,
]);

export function useLogsPreferences() {
  return usePreferencesStore(useShallow((state) => ({ ...state.logs, setLogs: state.setLogs })));
}

export function useImagePreferences() {
  return usePreferencesStore(useShallow((state) => ({ ...state.image, setImage: state.setImage })));
}

export function useFilesPreferences() {
  return usePreferencesStore(useShallow((state) => ({ ...state.files, setFiles: state.setFiles })));
}

export function useExecPreferences() {
  return usePreferencesStore(useShallow((state) => ({ ...state.exec, setExec: state.setExec })));
}

export function useSystemPreferences() {
  return usePreferencesStore(useShallow((state) => ({ ...state.system, setSystem: state.setSystem })));
}
