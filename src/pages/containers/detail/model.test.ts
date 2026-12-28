import { describe, expect, it } from "vitest";
import type { ContainerInspect, ImageInspect } from "../../../types/docker";
import {
  composeOf,
  containerName,
  cpuLimit,
  envRows,
  isSecret,
  LABEL_COMPOSE_FILES,
  LABEL_COMPOSE_PROJECT,
  LABEL_COMPOSE_SERVICE,
  pidsLimit,
  platformOf,
} from "./model";

function makeContainer(overrides: Partial<ContainerInspect> = {}): ContainerInspect {
  return {
    Id: "abcdef1234567890fedcba",
    ...overrides,
  };
}

describe("containerName", () => {
  it("strips a leading slash and falls back to the 12-char Id when Name is missing or empty", () => {
    expect(containerName(makeContainer({ Name: "/api-1" }))).toBe("api-1");
    expect(containerName(makeContainer({ Name: "plain-name" }))).toBe("plain-name");
    expect(containerName(makeContainer({ Name: "/" }))).toBe("abcdef123456");
    expect(containerName(makeContainer({ Name: undefined }))).toBe("abcdef123456");
  });
});

describe("composeOf", () => {
  it("returns null when the container has no compose project label", () => {
    expect(composeOf(makeContainer())).toBeNull();
    expect(composeOf(makeContainer({ Config: { Labels: { foo: "bar" } } }))).toBeNull();
  });

  it("extracts project, service, and config files with empty-string defaults", () => {
    expect(
      composeOf(
        makeContainer({
          Config: {
            Labels: {
              [LABEL_COMPOSE_PROJECT]: "shop",
              [LABEL_COMPOSE_SERVICE]: "web",
              [LABEL_COMPOSE_FILES]: "/srv/compose.yaml",
            },
          },
        }),
      ),
    ).toEqual({ project: "shop", service: "web", files: "/srv/compose.yaml" });

    expect(composeOf(makeContainer({ Config: { Labels: { [LABEL_COMPOSE_PROJECT]: "shop" } } }))).toEqual({
      project: "shop",
      service: "",
      files: "",
    });
  });
});

describe("cpuLimit and pidsLimit", () => {
  it("computes CPU limit from NanoCpus first, then CpuQuota/CpuPeriod, else null", () => {
    expect(
      cpuLimit(
        makeContainer({ HostConfig: { NanoCpus: 1_500_000_000, CpuQuota: 50_000, CpuPeriod: 100_000 } }),
      ),
    ).toBe(1.5);
    expect(cpuLimit(makeContainer({ HostConfig: { CpuQuota: 200_000, CpuPeriod: 100_000 } }))).toBe(2);
    expect(cpuLimit(makeContainer({ HostConfig: { CpuQuota: -1, CpuPeriod: 100_000 } }))).toBeNull();
    expect(cpuLimit(makeContainer({ HostConfig: { CpuQuota: 100_000, CpuPeriod: 0 } }))).toBeNull();
    expect(cpuLimit(makeContainer())).toBeNull();
  });

  it("returns positive PidsLimit and null for 0, -1, or unset", () => {
    expect(pidsLimit(makeContainer({ HostConfig: { PidsLimit: 256 } }))).toBe(256);
    expect(pidsLimit(makeContainer({ HostConfig: { PidsLimit: 0 } }))).toBeNull();
    expect(pidsLimit(makeContainer({ HostConfig: { PidsLimit: -1 } }))).toBeNull();
    expect(pidsLimit(makeContainer())).toBeNull();
  });
});

describe("platformOf", () => {
  it("builds os/arch(/variant) from image inspect, falling back to container Platform or em-dash", () => {
    const armImage: ImageInspect = { Id: "img1", Os: "linux", Architecture: "arm64", Variant: "v8" };
    const amdImage: ImageInspect = { Id: "img2", Os: "linux", Architecture: "amd64" };

    expect(platformOf(makeContainer({ Platform: "linux" }), armImage)).toBe("linux/arm64/v8");
    expect(platformOf(makeContainer({ Platform: "linux" }), amdImage)).toBe("linux/amd64");
    expect(platformOf(makeContainer({ Platform: "linux" }), undefined)).toBe("linux");
    expect(platformOf(makeContainer(), undefined)).toBe("—");
  });
});

describe("isSecret", () => {
  it("detects secret-looking key names and URLs with embedded credentials", () => {
    expect(isSecret("DB_PASSWORD", "123")).toBe(true);
    expect(isSecret("JWT_SECRET", "abc")).toBe(true);
    expect(isSecret("ACCESS_TOKEN", "xyz")).toBe(true);
    expect(isSecret("SIGNING_KEY", "xyz")).toBe(true);
    expect(isSecret("APIKEY", "xyz")).toBe(true);
    expect(isSecret("DATABASE_URL", "postgres://admin:s3cr3t@db:5432/app")).toBe(true);
  });

  it("does not flag ordinary variables or credential-free URLs", () => {
    expect(isSecret("NODE_ENV", "production")).toBe(false);
    expect(isSecret("KEY_COUNT", "5")).toBe(false);
    expect(isSecret("API_URL", "https://api.example.com/v1")).toBe(false);
  });
});

describe("envRows", () => {
  it("classifies image vs compose/runtime env vars, preserves '=' in values, and flags secrets", () => {
    const image: ImageInspect = {
      Id: "img",
      Config: { Env: ["PATH=/usr/bin", "APP_ENV=dev"] },
    };
    const composeCtr = makeContainer({
      Config: {
        Labels: { [LABEL_COMPOSE_PROJECT]: "demo" },
        Env: ["PATH=/usr/bin", "APP_ENV=prod", "OPTS=a=b=c", "BARE_VAR", "API_TOKEN=tok123"],
      },
    });

    expect(envRows(composeCtr, image)).toEqual([
      { key: "PATH", value: "/usr/bin", source: "image", secret: false },
      { key: "APP_ENV", value: "prod", source: "compose", secret: false },
      { key: "OPTS", value: "a=b=c", source: "compose", secret: false },
      { key: "BARE_VAR", value: "", source: "compose", secret: false },
      { key: "API_TOKEN", value: "tok123", source: "compose", secret: true },
    ]);

    const standaloneCtr = makeContainer({ Config: { Env: ["FOO=bar"] } });
    expect(envRows(standaloneCtr, undefined)).toEqual([
      { key: "FOO", value: "bar", source: "runtime", secret: false },
    ]);
  });
});
