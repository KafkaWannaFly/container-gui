import { describe, expect, it } from "vitest";
import { hasControlChars, logTextChunks, plainLogText } from "./ansi";

describe("hasControlChars", () => {
  it("returns false for plain text and true for ESC or CR", () => {
    expect(hasControlChars("plain log line")).toBe(false);
    expect(hasControlChars("line with\ttab and\nnewline")).toBe(false);
    expect(hasControlChars("\x1b[31merror\x1b[0m")).toBe(true);
    expect(hasControlChars("progress 50%\rprogress 100%")).toBe(true);
  });
});

describe("plainLogText", () => {
  it("returns plain text unchanged", () => {
    expect(plainLogText("server listening on :8080")).toBe("server listening on :8080");
  });

  it("strips ANSI color escapes and non-SGR terminal control sequences", () => {
    expect(plainLogText("\x1b[32mINFO\x1b[0m ready")).toBe("INFO ready");
    expect(plainLogText("\x1b]0;Window Title\x07hello")).toBe("hello");
    expect(plainLogText("\x1bM\r[  OK  ] Started service.")).toBe("[  OK  ] Started service.");
  });

  it("resolves carriage-return progress overwrites and strips trailing CR", () => {
    expect(plainLogText("downloading 10%\rdownloading 100%")).toBe("downloading 100%");
    expect(plainLogText("hello world\r\n")).toBe("hello world\n");
    expect(plainLogText("short\r")).toBe("short");
  });
});

describe("logTextChunks", () => {
  it("returns a single unstyled chunk for plain text", () => {
    const chunks = logTextChunks("hello world");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toBe("hello world");
    expect(chunks[0]?.fg).toBeFalsy();
  });

  it("parses SGR color codes into styled chunks and strips non-color escapes", () => {
    const chunks = logTextChunks("\x1b[31mERR\x1b[0m \x1b]0;title\x07ok");
    expect(chunks.map((c) => c.content)).toEqual(["ERR", " ok"]);
    expect(chunks[0]?.fg).toBeTruthy();
    expect(chunks[1]?.fg).toBeFalsy();
  });

  it("resolves carriage returns and omits empty chunks", () => {
    expect(logTextChunks("")).toEqual([]);
    expect(logTextChunks("\x1b[32m\x1b[0m")).toEqual([]);
    const chunks = logTextChunks("frame1\r\x1b[32mframe2\x1b[0m");
    expect(chunks.map((c) => c.content).join("")).toBe("frame2");
  });
});
