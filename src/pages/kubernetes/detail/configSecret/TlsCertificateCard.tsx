import { Button, Descriptions } from "antd";
import { useEffect, useMemo, useState } from "react";
import { CopyOutlined, DownloadOutlined } from "../../../../components/icons";
import { Mono, Pill } from "../../../../components/ui";
import { formatSize, type ParsedPemInfo, sanitizeFileName } from "./shared";

function useLeafSha256Fingerprint(leafDer: Uint8Array | null): string | null {
  const [fingerprint, setFingerprint] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!leafDer || typeof crypto === "undefined" || !crypto.subtle) {
      return undefined;
    }
    const derCopy = new Uint8Array(leafDer);
    void crypto.subtle
      .digest("SHA-256", derCopy)
      .then((buf) => {
        if (!active) return;
        const hex = [...new Uint8Array(buf)]
          .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
          .join(":");
        setFingerprint(hex);
      })
      .catch(() => {
        if (active) setFingerprint(null);
      });
    return () => {
      active = false;
    };
  }, [leafDer]);

  return fingerprint;
}

export function TlsCertificateCard({
  secretName,
  info,
  onCopy,
  onSave,
}: {
  secretName: string;
  info: ParsedPemInfo;
  onCopy: (text: string, label: string) => void;
  onSave: (filename: string, contents: string) => void;
}) {
  const leafDer = useMemo(
    () => info.blocks.find((b) => b.label === "CERTIFICATE" && b.derBytes)?.derBytes ?? null,
    [info.blocks],
  );
  const fingerprint = useLeafSha256Fingerprint(leafDer);

  const blockLabels = [...new Set(info.blocks.map((b) => b.label))];
  const hasPem = info.blocks.length > 0;

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">TLS Certificate Inspector (tls.crt)</h3>
        {hasPem ? (
          <Pill tone="teal">
            {info.certCount} certificate{info.certCount === 1 ? "" : "s"}
          </Pill>
        ) : (
          <Pill tone="amber">Non-PEM payload</Pill>
        )}
        <span className="spacer" />
        <Button size="small" icon={<CopyOutlined />} onClick={() => onCopy(info.pemText, "tls.crt PEM")}>
          Copy PEM
        </Button>
        <Button
          size="small"
          icon={<DownloadOutlined />}
          onClick={() => onSave(`${sanitizeFileName(secretName)}-tls.crt`, info.pemText)}
        >
          Download PEM
        </Button>
      </div>
      <div
        style={{
          border: "1px solid color-mix(in srgb, var(--teal) 35%, transparent)",
          borderRadius: 8,
          background: "color-mix(in srgb, var(--teal) 5%, transparent)",
          padding: 12,
        }}
      >
        <Descriptions
          column={1}
          size="small"
          bordered
          items={[
            {
              key: "presence",
              label: "PEM Status",
              children: hasPem ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Pill tone="green">Valid PEM structure</Pill>
                  {blockLabels.map((lbl) => (
                    <Pill key={lbl} tone="neutral">
                      <Mono>{lbl}</Mono>
                    </Pill>
                  ))}
                </span>
              ) : (
                <Pill tone="amber">No PEM headers detected</Pill>
              ),
            },
            {
              key: "certs",
              label: "Certificate Chain",
              children: (
                <Mono>
                  {info.certCount} certificate block{info.certCount === 1 ? "" : "s"} ·{" "}
                  {formatSize(info.byteSize)}
                  {leafDer ? ` (leaf DER: ${formatSize(leafDer.length)})` : ""}
                </Mono>
              ),
            },
            ...(fingerprint
              ? [
                  {
                    key: "sha256",
                    label: "Leaf SHA-256 Fingerprint",
                    children: (
                      <button
                        type="button"
                        className="copyable mono"
                        style={{ wordBreak: "break-all", textAlign: "left" }}
                        onClick={() => onCopy(fingerprint, "SHA-256 fingerprint")}
                      >
                        <span>{fingerprint}</span>
                        <CopyOutlined />
                      </button>
                    ),
                  },
                ]
              : []),
            {
              key: "private-key",
              label: "Private Key (tls.key)",
              children:
                info.keyBytes != null ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Pill tone="coral">{info.keyHeader ?? "Present"}</Pill>
                    <span className="mono dim">{formatSize(info.keyBytes)} (masked below)</span>
                  </span>
                ) : (
                  <span className="dim">Not present in Secret</span>
                ),
            },
          ]}
        />
      </div>
    </div>
  );
}
