import { existsSync } from "node:fs";
import { join } from "node:path";
import { headings, sectionText } from "./markdown.js";

/** Every in-repo link in `bootstrap.md` starts with this: raw files on `main`. */
export const RAW_PREFIX = "https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/";

/** The public URL humans give their agent. */
export const BOOTSTRAP_URL = `${RAW_PREFIX}bootstrap.md`;

/** The H2 sections `bootstrap.md` must have, in this order. */
const SECTIONS = ["Before you start", "Pick a path", "Never", "Report"] as const;

/** Each item the Never section must name, and the words that count as naming it. */
const NEVER_ITEMS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "merging", pattern: /\bmerg/i },
  { name: "force-push", pattern: /force[- ]push/i },
  { name: "secrets", pattern: /\bsecret/i },
  { name: "repository settings", pattern: /repository settings/i },
  { name: "pushing unasked", pattern: /unless the human asks|\bunasked\b/i },
];

/** The URL in a "Fetch and follow the instructions at <url>" line, or "" if there is none. */
function promptUrl(text: string): string {
  return /Fetch and follow the instructions at (\S+)/.exec(text)?.[1] ?? "";
}

/** Errors for a missing prompt line or one with another URL. */
function checkPrompt(text: string, where: string): string[] {
  const url = promptUrl(text);
  if (url === "")
    return [`${where}: no one-line prompt ("Fetch and follow the instructions at …")`];
  if (url !== BOOTSTRAP_URL)
    return [`${where}: the prompt URL is ${url}, expected ${BOOTSTRAP_URL}`];
  return [];
}

/** Markdown link targets and bare URLs, outside code spans and fenced code. */
function links(text: string): string[] {
  const prose = text.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");
  const found = new Set<string>();
  for (const m of prose.matchAll(/\]\(([^)\s]+)\)/g)) found.add(m[1] ?? "");
  for (const m of prose.matchAll(/https?:\/\/[^\s)<>\]"'`]+/g)) {
    found.add((m[0] ?? "").replace(/[.,;:!?]+$/, ""));
  }
  found.delete("");
  return [...found];
}

/** An error for a link that points into this repo the wrong way, or undefined. */
function checkLink(link: string, root: string): string | undefined {
  if (link.startsWith(RAW_PREFIX)) {
    const path = link.slice(RAW_PREFIX.length).replace(/[#?].*$/, "");
    if (path === "" || !existsSync(join(root, path))) {
      return `link ${link}: ${path || "(empty path)"} does not exist in the working tree`;
    }
    return undefined;
  }
  if (
    /^(?:https?:\/\/(?:raw\.githubusercontent\.com|github\.com)\/[^/]+\/ai-bootstrap)(?:[/?#]|$)/i.test(
      link,
    )
  ) {
    return `link ${link}: points into ai-bootstrap but is not a raw URL under ${RAW_PREFIX}`;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith("#")) return undefined;
  return `link ${link}: relative; use an absolute raw URL under ${RAW_PREFIX}`;
}

/**
 * Checks `bootstrap.md` (agent-setup AC-1, AC-2): one H1, the prompt with the public URL,
 * the H2 sections in order, both paths, every Never item, and in-repo links as raw URLs
 * to files under `root`. Returns one error per problem; empty when valid.
 */
export function checkBootstrap(text: string, root: string): string[] {
  const errors: string[] = [];

  const h1 = headings(text, 1);
  if (h1.length !== 1) errors.push(`H1: expected exactly one, found ${h1.length}`);

  errors.push(...checkPrompt(text, "bootstrap.md"));

  const h2 = headings(text, 2);
  let last = -1;
  for (const section of SECTIONS) {
    const at = h2.indexOf(section);
    if (at === -1) errors.push(`section "${section}": missing H2`);
    else if (at < last)
      errors.push(`section "${section}": out of order (expected ${SECTIONS.join(", ")})`);
    else last = at;
  }

  const paths = sectionText(text, "Pick a path");
  for (const p of ["A", "B"]) {
    const named = new RegExp(`^#{3,}\\s+${p}\\.|\\bpath ${p}\\b`, "im");
    if (!named.test(paths)) errors.push(`section "Pick a path": does not name path ${p}`);
  }

  const never = sectionText(text, "Never");
  for (const item of NEVER_ITEMS) {
    if (!item.pattern.test(never)) errors.push(`section "Never": does not name ${item.name}`);
  }

  for (const link of links(text)) {
    const error = checkLink(link, root);
    if (error) errors.push(error);
  }
  return errors;
}

/**
 * Checks `README.md` "Use it for a new project" (agent-setup AC-3): the one-line prompt
 * with the public URL, and path A step 2 telling a copied project to delete `bootstrap.md`.
 */
export function checkReadmePrompt(readme: string): string[] {
  const section = sectionText(readme, "Use it for a new project");
  if (section === "") return ['README.md: no "Use it for a new project" section'];
  const errors = checkPrompt(section, 'README.md "Use it for a new project"');
  const step2 = /^2\. [\s\S]*?(?=^3\. )/m.exec(section)?.[0] ?? "";
  if (!step2.includes("bootstrap.md") || !/\bdelete\b/i.test(step2)) {
    errors.push("README.md path A step 2: must tell a copied project to delete bootstrap.md");
  }
  return errors;
}
