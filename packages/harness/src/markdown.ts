import { parse } from "yaml";

export interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
}

/** Splits a `---` YAML frontmatter block from a markdown document. */
export function parseFrontmatter(text: string): Frontmatter {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const data = (parse(match[1] ?? "") ?? {}) as Record<string, unknown>;
  return { data, body: text.slice(match[0].length) };
}

/** Text of every heading at `level` (2 = `##`), outside fenced code blocks. */
export function headings(markdown: string, level: number): string[] {
  const prefix = `${"#".repeat(level)} `;
  const found: string[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) inFence = !inFence;
    else if (!inFence && line.startsWith(prefix)) found.push(line.slice(prefix.length).trim());
  }
  return found;
}

/** Splits a markdown table row into trimmed cells. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * Rows of the first table under the `##` heading named `heading`,
 * as objects keyed by the table's header cells.
 */
export function tableUnder(markdown: string, heading: string): Array<Record<string, string>> {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  const section = end === -1 ? rest : rest.slice(0, end);
  const tableLines = section.filter((l) => l.trim().startsWith("|"));
  const [header, , ...rows] = tableLines;
  if (!header) return [];
  const keys = cells(header);
  return rows.map((row) => {
    const values = cells(row);
    return Object.fromEntries(keys.map((k, i) => [k, values[i] ?? ""]));
  });
}

/** Text under the `##` heading named `heading`, up to the next `##` heading. Empty if absent. */
export function sectionText(markdown: string, heading: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}
