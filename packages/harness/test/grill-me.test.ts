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
});
