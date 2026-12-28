import { useMemo, useState } from "react";
import { CollapseAllButton, useSections } from "../../../components/Section";
import { useSearch } from "../../../components/ui";
import { buildMountsByVolume, collectEnvRows, parseVolume } from "./env-volumes/helpers";
import { PodEnvSection } from "./env-volumes/PodEnvSection";
import { PodVolumesSection } from "./env-volumes/PodVolumesSection";
import { asArray, asRecord, type KubeDetailTabProps } from "./types";

export { collectEnvRows, type EnvVarRow } from "./env-volumes/helpers";

const SECTIONS = ["pod-volumes", "pod-env"] as const;

export function EnvVolumesTab({ detail, onCopy, onNavigateObject }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.pod-env-volumes", SECTIONS);
  const search = useSearch();
  const [revealedState, setRevealedState] = useState<{ scope: string; keys: string[] }>({
    scope: detail.id,
    keys: [],
  });
  const revealed = revealedState.scope === detail.id ? revealedState.keys : [];
  const setRevealed = (next: string[] | ((prev: string[]) => string[])) => {
    setRevealedState((prev) => {
      const base = prev.scope === detail.id ? prev.keys : [];
      return { scope: detail.id, keys: typeof next === "function" ? next(base) : next };
    });
  };

  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const allContainers = useMemo(
    () => [
      ...asArray(spec.initContainers).map(asRecord),
      ...asArray(spec.containers).map(asRecord),
      ...asArray(spec.ephemeralContainers).map(asRecord),
    ],
    [spec],
  );

  const volumeRows = useMemo(() => {
    const mountsByVol = buildMountsByVolume(allContainers);
    return asArray(spec.volumes).map((raw, idx) => parseVolume(asRecord(raw), mountsByVol, idx));
  }, [allContainers, spec]);

  const allEnvRows = useMemo(() => collectEnvRows(allContainers), [allContainers]);

  const filteredEnv = useMemo(
    () =>
      allEnvRows.filter((row) =>
        search.matchAny(
          row.container,
          row.name,
          row.secret ? "" : row.value,
          row.sourceKind,
          row.sourceDetail,
          row.refName ?? "",
        ),
      ),
    [allEnvRows, search],
  );

  const secretKeys = useMemo(() => allEnvRows.filter((r) => r.secret).map((r) => r.key), [allEnvRows]);
  const allSecretsRevealed = secretKeys.length > 0 && secretKeys.every((key) => revealed.includes(key));

  const toggleReveal = (key: string) =>
    setRevealed((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <PodVolumesSection
        volumeRows={volumeRows}
        namespace={detail.namespace}
        section={section}
        onNavigateObject={onNavigateObject}
      />

      <PodEnvSection
        allEnvCount={allEnvRows.length}
        filteredEnv={filteredEnv}
        secretKeys={secretKeys}
        allSecretsRevealed={allSecretsRevealed}
        revealed={revealed}
        onSetRevealed={setRevealed}
        onToggleReveal={toggleReveal}
        search={search}
        namespace={detail.namespace}
        section={section}
        onNavigateObject={onNavigateObject}
        onCopy={onCopy}
      />
    </div>
  );
}

export default EnvVolumesTab;
