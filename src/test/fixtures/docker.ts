import containerStatsFixture from "../../../test-data/ipc/ContainerStats.json";
import containerSummaryFixture from "../../../test-data/ipc/ContainerSummary.json";
import environmentReportFixture from "../../../test-data/ipc/EnvironmentReport.json";
import environmentReportMinimalFixture from "../../../test-data/ipc/EnvironmentReport.minimal.json";
import imageItemFixture from "../../../test-data/ipc/ImageItem.json";
import imagePullProgressFixture from "../../../test-data/ipc/ImagePullProgress.json";
import pruneImagesResultFixture from "../../../test-data/ipc/PruneImagesResult.json";
import systemInfoFixture from "../../../test-data/ipc/SystemInfo.json";
import volumeItemFixture from "../../../test-data/ipc/VolumeItem.json";
import volumeItemUnmeasuredFixture from "../../../test-data/ipc/VolumeItem.unmeasured.json";
import type {
  ContainerStats,
  ContainerSummary,
  EnvironmentReport,
  ImageItem,
  ImagePullProgress,
  PruneImagesResult,
  SystemInfo,
  VolumeItem,
} from "../../types/docker";

export function makeContainer(overrides: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    ...structuredClone<ContainerSummary>(containerSummaryFixture),
    ...overrides,
  };
}

export function makeContainerStats(overrides: Partial<ContainerStats> = {}): ContainerStats {
  return {
    ...structuredClone<ContainerStats>(containerStatsFixture),
    ...overrides,
  };
}

export function makeSystemInfo(overrides: Partial<SystemInfo> = {}): SystemInfo {
  return {
    ...structuredClone<SystemInfo>(systemInfoFixture),
    ...overrides,
  };
}

export function makeImage(overrides: Partial<ImageItem> = {}): ImageItem {
  return {
    ...structuredClone<ImageItem>(imageItemFixture),
    ...overrides,
  };
}

export function makeImagePullProgress(overrides: Partial<ImagePullProgress> = {}): ImagePullProgress {
  return {
    ...structuredClone<ImagePullProgress>(imagePullProgressFixture),
    ...overrides,
  };
}

export function makePruneImagesResult(overrides: Partial<PruneImagesResult> = {}): PruneImagesResult {
  return {
    ...structuredClone<PruneImagesResult>(pruneImagesResultFixture),
    ...overrides,
  };
}

export function makeVolume(overrides: Partial<VolumeItem> = {}): VolumeItem {
  return {
    ...structuredClone<VolumeItem>(volumeItemFixture),
    ...overrides,
  };
}

export function makeUnmeasuredVolume(overrides: Partial<VolumeItem> = {}): VolumeItem {
  return {
    ...structuredClone<VolumeItem>(volumeItemUnmeasuredFixture),
    ...overrides,
  };
}

export type EnvironmentReportOverrides = Omit<Partial<EnvironmentReport>, "wsl"> & {
  wsl?: Partial<EnvironmentReport["wsl"]>;
};

export function makeEnvironmentReport(overrides: EnvironmentReportOverrides = {}): EnvironmentReport {
  const base = structuredClone<EnvironmentReport>(environmentReportFixture);
  return {
    ...base,
    ...overrides,
    wsl: {
      ...base.wsl,
      ...overrides.wsl,
    },
  };
}

export function makeMinimalEnvironmentReport(overrides: EnvironmentReportOverrides = {}): EnvironmentReport {
  const base = structuredClone<EnvironmentReport>(environmentReportMinimalFixture);
  return {
    ...base,
    ...overrides,
    wsl: {
      ...base.wsl,
      ...overrides.wsl,
    },
  };
}
