import { describe, expect, it } from "vitest";
import {
  buildConfigMapEntries,
  decodeBase64Bytes,
  decodeBase64Utf8,
  formatDotEnv,
  formatSize,
  hasControlChars,
  parseDockerConfigAuths,
  parsePemBlocks,
  parseTlsSecretInfo,
  sanitizeFileName,
} from "./shared";

describe("configSecret/shared", () => {
  describe("formatSize", () => {
    it("returns '0 B' for non-positive byte counts", () => {
      expect(formatSize(0)).toBe("0 B");
      expect(formatSize(-5)).toBe("0 B");
    });

    it("formats positive byte counts", () => {
      expect(formatSize(512)).toBe("512 B");
      expect(formatSize(2048)).toContain("2");
    });
  });

  describe("sanitizeFileName", () => {
    it("replaces Windows-illegal path characters", () => {
      expect(sanitizeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe("a_b_c_d_e_f_g_h_i_j");
    });

    it("falls back to value.txt for empty string", () => {
      expect(sanitizeFileName("")).toBe("value.txt");
    });
  });

  describe("hasControlChars", () => {
    it("allows tabs, LF, and CR", () => {
      expect(hasControlChars("hello\tworld\r\n")).toBe(false);
    });

    it("detects NUL and other low ASCII control bytes", () => {
      expect(hasControlChars("abc\u0000def")).toBe(true);
      expect(hasControlChars("abc\u0007")).toBe(true);
    });
  });

  describe("decodeBase64Bytes and decodeBase64Utf8", () => {
    it("decodes valid UTF-8 base64", () => {
      const b64 = btoa("hello world");
      const decoded = decodeBase64Utf8(b64);
      expect(decoded.text).toBe("hello world");
      expect(decoded.bytes).toBe(11);
      expect(decoded.isBinary).toBe(false);
      expect(decoded.rawBytes).toBeInstanceOf(Uint8Array);
    });

    it("marks invalid base64 gracefully as raw text", () => {
      expect(decodeBase64Bytes("!!!not-base64!!!")).toBeNull();
      const decoded = decodeBase64Utf8("!!!not-base64!!!");
      expect(decoded.text).toBe("!!!not-base64!!!");
      expect(decoded.rawBytes).toBeNull();
      expect(decoded.isBinary).toBe(false);
    });

    it("marks non-UTF-8 bytes as binary", () => {
      // 0xFF 0xFE in base64 is //4=
      const decoded = decodeBase64Utf8("//4=");
      expect(decoded.isBinary).toBe(true);
      expect(decoded.bytes).toBe(2);
    });
  });

  describe("buildConfigMapEntries and formatDotEnv", () => {
    it("merges text and binaryData sorted by key", () => {
      const entries = buildConfigMapEntries({ z: "last", a: "first" }, { b: btoa("bin-text") });
      expect(entries.map((e) => e.key)).toEqual(["a", "b", "z"]);
      expect(entries[1]?.kind).toBe("binary");
      expect(entries[1]?.decodedPreview).toBe("bin-text");
    });

    it("quotes values with whitespace, empty strings, or special chars in .env output", () => {
      const entries = buildConfigMapEntries(
        {
          PLAIN: "abc123",
          EMPTY: "",
          SPACED: "hello world",
          HASH: "foo#bar",
        },
        { BIN: btoa("ignored") },
      );
      expect(formatDotEnv(entries)).toBe(
        ['EMPTY=""', 'HASH="foo#bar"', "PLAIN=abc123", 'SPACED="hello world"'].join("\n"),
      );
    });
  });

  describe("parsePemBlocks and parseTlsSecretInfo", () => {
    const sampleCert = `-----BEGIN CERTIFICATE-----\n${btoa("cert-body")}\n-----END CERTIFICATE-----`;
    const sampleKey = `-----BEGIN PRIVATE KEY-----\n${btoa("key-body")}\n-----END PRIVATE KEY-----`;

    it("parses PEM blocks and extracts DER bytes", () => {
      const blocks = parsePemBlocks(`${sampleCert}\n${sampleCert}`);
      expect(blocks).toHaveLength(2);
      expect(blocks[0]?.label).toBe("CERTIFICATE");
      expect(blocks[0]?.derBytes?.length).toBe(9);
    });

    it("returns null for non-TLS secrets", () => {
      expect(parseTlsSecretInfo("Opaque", { "tls.crt": btoa(sampleCert) })).toBeNull();
    });

    it("parses TLS secret with cert and key", () => {
      const info = parseTlsSecretInfo("kubernetes.io/tls", {
        "tls.crt": btoa(sampleCert),
        "tls.key": btoa(sampleKey),
      });
      expect(info).not.toBeNull();
      expect(info?.certCount).toBe(1);
      expect(info?.keyHeader).toBe("PRIVATE KEY");
      expect(info?.keyBytes).toBe(sampleKey.length);
    });
  });

  describe("parseDockerConfigAuths", () => {
    it("extracts explicit username/password and falls back to base64 auth field", () => {
      const json = JSON.stringify({
        auths: {
          "ghcr.io": { username: "alice", password: "secret" },
          "registry.example.com": { auth: btoa("bob:p@ss:word") },
        },
      });
      const rows = parseDockerConfigAuths(btoa(json));
      expect(rows).toEqual([
        { key: "ghcr.io", registry: "ghcr.io", username: "alice", password: "secret" },
        {
          key: "registry.example.com",
          registry: "registry.example.com",
          username: "bob",
          password: "p@ss:word",
        },
      ]);
    });

    it("returns empty array for invalid JSON", () => {
      expect(parseDockerConfigAuths(btoa("{broken"))).toEqual([]);
    });
  });
});
