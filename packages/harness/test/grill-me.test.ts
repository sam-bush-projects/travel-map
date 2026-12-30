import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headings, parseFrontmatter, sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const GRILL_ME = ".claude/skills/grill-me/SKILL.md";
const TEMPLATE = "docs/briefs/_template.md";
const BRIEF_SECTIONS = [
  "Goal",
  "Who it is for",
  "Success looks like",
  "In",
  "Out",
  "How it works",
  "Decisions",
  "Assumptions",
  "Specs to write",
];

/** A repo file's text, or "" when the file does not exist. */
function read(path: string): string {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
}

/** True when one sentence (or line) of `text` matches every pattern. */
function sentenceWith(text: string, ...patterns: RegExp[]): boolean {
  return text.split(/(?<=[.!?;])\s+|\n/).some((s) => patterns.every((p) => p.test(s)));
}

describe("grill-me", () => {
  it("AC-2: grill-me Steps look up facts and ask for decisions in numbered rounds with recommended answers", () => {
    const text = read(GRILL_ME);
    expect(text, `${GRILL_ME} exists`).not.toBe("");
    const steps = sectionText(text, "Steps");
    const rules: Array<[string, RegExp[]]> = [
      ["look up facts", [/\blooks?\b.*\bup\b/i, /\bfacts?\b/i]],
      ["ask only for decisions", [/\bask/i, /\bonly\b/i, /\bdecisions?\b/i]],
      ["ask in rounds", [/\bask/i, /\brounds\b/i]],
      ["number the questions", [/\bnumber(s|ed)?\b/i, /\bquestions?\b/i]],
      [
        "a recommended answer with each",
        [/\b(each|every)\b/i, /\brecommended answer\b/i, /\breason\b/i],
      ],
      [
        "hold back a question that depends on an open one",
        [/\bdepends?\b/i, /\b(open|unanswered)\b/i, /\b(waits?|later|hold|held)\b/i],
      ],
      [
        "unanswered questions become assumptions",
        [/\b(open|unanswered)\b/i, /\bassumptions?\b/i, /\b(becomes?|turns?|record|write)/i],
      ],
    ];
    for (const [rule, patterns] of rules) {
      expect(sentenceWith(steps, ...patterns), `Steps say: ${rule}`).toBe(true);
    }
  });

  it("AC-2: grill-me Never forbids code, tests or a spec during the interview, and agreed without a yes", () => {
    const text = read(GRILL_ME);
    expect(text, `${GRILL_ME} exists`).not.toBe("");
    const never = sectionText(text, "Never");
    expect(
      sentenceWith(never, /\bwrit/i, /\bcode\b/i, /\btests?\b/i, /\bspec\b/i, /\binterview\b/i),
      "Never forbids writing code, tests or a spec during the interview",
    ).toBe(true);
    expect(
      sentenceWith(never, /status: agreed/, /\b(without|before|until)\b/i, /\byes\b/i),
      "Never forbids status: agreed without the person's yes",
    ).toBe(true);
  });

  it("AC-3: the brief template is a draft with the nine sections in order, and Steps name it", () => {
    const template = read(TEMPLATE);
    expect(template, `${TEMPLATE} exists`).not.toBe("");
    const { data, body } = parseFrontmatter(template);
    expect(data.status).toBe("draft");
    expect(headings(body, 2)).toEqual(BRIEF_SECTIONS);

    const steps = sectionText(read(GRILL_ME), "Steps");
    expect(steps, "grill-me Steps name the template").toContain(TEMPLATE);
    expect(steps, "grill-me Steps name the brief's path").toContain("docs/briefs/<slug>.md");
  });

  it("AC-4: write-spec Steps start from an agreed brief only, and still work without one", () => {
    const steps = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps");
    expect(
      sentenceWith(steps, /\bbrief\b/i, /status: agreed/, /\bonly\b/i),
      "a brief is used only when it says status: agreed",
    ).toBe(true);
    expect(
      sentenceWith(steps, /\bassumptions?\b/i, /\bopen questions?\b/i),
      "the brief's assumptions become open questions",
    ).toBe(true);
    expect(
      sentenceWith(
        steps,
        /\b(no|without)( an?| such)?( agreed)? brief\b/i,
        /\bwork from the request\b/i,
      ),
      "Steps say what to do with no brief",
    ).toBe(true);
  });

  it("AC-4: the README first-feature step and the bootstrap prompt's skill list name grill-me", () => {
    const step = /^\d+\. .*\bstart\b.*first feature.*$/im.exec(read("README.md"))?.[0] ?? "";
    expect(step, "README has a first-feature step").not.toBe("");
    expect(step, "README first-feature step names grill-me").toContain("`grill-me`");

    const prompt = read("docs/harness-bootstrap-prompt.md");
    const start = prompt.indexOf("### Layer 6: Skills");
    expect(start, "bootstrap prompt has the Layer 6: Skills section").toBeGreaterThanOrEqual(0);
    const skills = prompt.slice(start).split(/\n##+ /)[0] ?? "";
    expect(skills, "bootstrap prompt's skill list names grill-me").toMatch(/^\s*- `grill-me`/m);
  });

  it("AC-6: write-spec Steps run grill-me before the spec file for a new idea with no agreed brief", () => {
    const steps = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps");
    const rules: Array<[string, RegExp[]]> = [
      [
        "with no agreed brief, decide whether the request is a new idea",
        [/\b(no|without)( an)? agreed brief\b/i, /\bnew idea\b/i],
      ],
      [
        "for a new idea, run grill-me before writing the spec file",
        [/\bnew idea\b/i, /\bruns?\b/i, /grill-me/, /\bbefore\b/i, /\bspec\b/i],
      ],
      [
        "say in one line that it starts with a few questions",
        [/\bone line\b/i, /\bfew questions\b/i],
      ],
      [
        "an unclear case is a new idea",
        [/\b(unclear|can't tell|cannot tell|in doubt)\b/i, /\bnew\b/i],
      ],
      ["only the person can skip the interview", [/\bonly\b/i, /\b(person|human)\b/i, /\bskip/i]],
      ["after a skip, each guess becomes an open question", [/\bguess/i, /\bopen questions?\b/i]],
    ];
    for (const [rule, patterns] of rules) {
      expect(sentenceWith(steps, ...patterns), `Steps say: ${rule}`).toBe(true);
    }
  });

  it("AC-6: write-spec Steps name the requests that are not new ideas", () => {
    const steps = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps");
    const notNew = [/\bnew ideas?\b/i, /\b(not|isn't|aren't)\b/i];
    const kinds: Array<[string, RegExp[]]> = [
      ["a fix", [/\bfix(es)?\b/i]],
      ["a change to something a spec covers", [/\bchanges?\b/i, /\bspec\b/i, /\bcover/i]],
      ["a template port", [/\btemplate ports?\b/i]],
      ["a lesson from a retro", [/\bretro\b/i, /\blessons?\b/i]],
    ];
    for (const [kind, patterns] of kinds) {
      expect(sentenceWith(steps, ...notNew, ...patterns), `not a new idea: ${kind}`).toBe(true);
    }
  });

  it("AC-6: write-spec Steps no longer only suggest grill-me once", () => {
    const steps = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps");
    expect(steps, "write-spec has Steps").not.toBe("");
    expect(steps).not.toMatch(/\bsuggest\b[^.\n]*grill-me[^.\n]*\bonce\b/i);
  });

  it("AC-7: grill-me's description says to use it when a human brings a new idea", () => {
    const { data } = parseFrontmatter(read(GRILL_ME));
    expect(
      sentenceWith(String(data.description), /\buse\b/i, /\b(human|person)\b/i, /\bnew idea\b/i),
      "description names a human with a new idea",
    ).toBe(true);
  });

  it("AC-7: grill-me Steps keep the restatement and the final yes when the idea is clear", () => {
    const steps = sectionText(read(GRILL_ME), "Steps");
    const evenWhenClear = [/\bclear\b/i, /\b(always|even|still|never skip)\b/i];
    expect(
      sentenceWith(steps, ...evenWhenClear, /\brestat/i),
      "a clear idea is still restated",
    ).toBe(true);
    expect(
      sentenceWith(steps, ...evenWhenClear, /\bfinal (yes|question)\b|what you want to build/i),
      "a clear idea still gets the final yes",
    ).toBe(true);
  });

  it("AC-7: grill-me Steps go back to write-spec with the agreed brief when it started the interview", () => {
    const steps = sectionText(read(GRILL_ME), "Steps");
    const startedByWriteSpec = [/write-spec/, /\b(started|began)\b/i];
    expect(
      sentenceWith(steps, ...startedByWriteSpec, /\b(back|return)/i, /\bagreed brief\b/i),
      "go back to write-spec with the agreed brief",
    ).toBe(true);
    expect(
      sentenceWith(steps, ...startedByWriteSpec, /\bwithout asking\b/i),
      "go back without asking whether to go on",
    ).toBe(true);
  });

  it("AC-8: the AGENTS.md Skills row for grill-me says a new idea starts with it", () => {
    const row = /^\| `grill-me`\s*\|.*$/m.exec(read("AGENTS.md"))?.[0] ?? "";
    expect(row, "AGENTS.md has a grill-me row").not.toBe("");
    expect(row).toMatch(/\bnew idea\b/i);
  });

  it("AC-8: the README first-feature step says a new idea starts with grill-me", () => {
    const step = /^\d+\. .*\bstart\b.*first feature.*$/im.exec(read("README.md"))?.[0] ?? "";
    expect(step, "README has a first-feature step").not.toBe("");
    expect(
      sentenceWith(step, /\bnew idea\b/i, /grill-me/, /\b(starts?|begins?|first)\b/i),
      "a new idea starts with grill-me",
    ).toBe(true);
  });

  it("AC-8: the bootstrap prompt's grill-me entry says a new idea starts with it, not optional", () => {
    const entry = /^\s*- `grill-me`.*$/m.exec(read("docs/harness-bootstrap-prompt.md"))?.[0] ?? "";
    expect(entry, "bootstrap prompt's skill list has grill-me").not.toBe("");
    expect(
      sentenceWith(entry, /\bnew idea\b/i, /\b(starts?|begins?|first)\b/i),
      "a new idea starts with grill-me",
    ).toBe(true);
    expect(entry).not.toMatch(/\boptional\b/i);
  });
});
