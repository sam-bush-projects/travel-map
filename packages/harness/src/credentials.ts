/** A credential shape: `prefix` for `checkMcpConfig()`, `pattern` for `scanCredentials()`. */
export interface TokenShape {
  /** The name a scan reports. */
  name: string;
  /** The literal text every token of this shape starts with. */
  prefix: string;
  /** A full token: the prefix, a real-length body, and a boundary before it. */
  pattern: RegExp;
}

/**
 * Nothing that can appear inside base64 or an identifier may come before a
 * token, so hashes in `pnpm-lock.yaml` do not match. `\b` is not enough: `+`
 * and `/` are word boundaries but base64 characters. `=` is allowed before a
 * token (`NAME=token`): in base64 it is only end padding.
 */
const BEFORE = "(?<![A-Za-z0-9+/_-])";
const shape = (name: string, prefix: string, body: string): TokenShape => ({
  name,
  prefix,
  pattern: new RegExp(BEFORE + body),
});

/** The token shapes shared by the credential scan and the MCP config check (docs/specs/guardrails.md). */
export const TOKEN_SHAPES: readonly TokenShape[] = [
  ...["ghp_", "gho_", "ghu_", "ghs_", "ghr_"].map((p) => shape(p, p, `${p}[A-Za-z0-9]{36,}`)),
  shape("github_pat_", "github_pat_", "github_pat_[A-Za-z0-9_]{82,}"),
  shape("sk-ant-", "sk-", "sk-ant-[A-Za-z0-9_-]{20,}"),
  shape("xox[abprs]-", "xox", "xox[abprs]-[A-Za-z0-9-]{10,}"),
  shape("AKIA", "AKIA", "AKIA[0-9A-Z]{16}"),
  { name: "private key", prefix: "-----BEGIN", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

/** A line holding this marker is skipped, for fixtures that need a fake token. */
const ALLOW_MARKER = "credential-scan" + ": allow";

/**
 * Scans files for token shapes. Returns `path:line: <shape>` for each shape
 * found on a line, lines counted from 1. An empty list means no match.
 */
export function scanCredentials(files: { path: string; text: string }[]): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    text.split(/\r?\n/).forEach((line, i) => {
      if (line.includes(ALLOW_MARKER)) return;
      for (const s of TOKEN_SHAPES) {
        if (s.pattern.test(line)) found.push(`${path}:${i + 1}: ${s.name}`);
      }
    });
  }
  return found;
}
