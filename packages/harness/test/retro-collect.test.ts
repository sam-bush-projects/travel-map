import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const fixturesDir = join(import.meta.dirname, "fixtures/retro");
const fixture = (name: string) => join(fixturesDir, name);

const SINCE = "2026-12-07";
const HEADING = /^## Retro data: 2026-12-07 to \d{4}-\d{2}-\d{2}$/m;
const COLUMNS = [
  "PR",
  "Title",
  "Agent commits",
  "Human commits",
  "CI runs",
  "Red runs",
  "Review rounds",
  "Bot comments",
  "Core lines",
  "Flag",
];
/** What "no flag" may look like in the Flag cell. */
const NO_FLAG = ["", "-", "—"];

/** Runs the collector from the repo root, the way `pnpm retro:collect` does. */
const collect = (args: string[]) =>
  spawnSync(process.execPath, ["scripts/retro-collect.mjs", ...args], {
    cwd: repoRoot,
    env: cleanEnv(),
    encoding: "utf8",
  });

const detail = (r: ReturnType<typeof collect>) =>
  `status: ${r.status}\nstdout: ${JSON.stringify(r.stdout)}\nstderr: ${JSON.stringify(r.stderr)}`;

/**
 * Splits a Markdown table line into trimmed cells, left escaped. `\` and the
 * character after it are one unit, so `\|` stays in its cell and `\\|` ends one.
 */
const cells = (line: string) => {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return (`${inner}|`.match(/(?:\\.|[^\\|])*\|/g) ?? []).map((c) => c.slice(0, -1).trim());
};

/** The output's table: its header cells and one object per row, keyed by header. */
function table(stdout: string): { header: string[]; rows: Array<Record<string, string>> } {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  const [header = "", , ...rows] = lines;
  const keys = cells(header);
  return {
    header: keys,
    rows: rows.map((r) => {
      const values = cells(r);
      return Object.fromEntries(keys.map((k, i) => [k, values[i] ?? ""]));
    }),
  };
}

/** The row whose PR cell names PR `n` (`101`, `#101` or a link to it). */
function row(stdout: string, n: number): Record<string, string> | undefined {
  return table(stdout).rows.find((r) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(r.PR ?? ""));
}

/** Runs the collector on a fixture and checks it exited 0. */
function collectOk(name: string) {
  const result = collect(["--since", SINCE, "--input", fixture(name)]);
  expect(result.status, detail(result)).toBe(0);
  return result;
}

/** Checks a failed run: exit 1, exactly one stderr line, starting `retro-collect:`. */
function expectError(result: ReturnType<typeof collect>) {
  expect(result.status, detail(result)).toBe(1);
  const lines = result.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
  expect(lines, `exactly one stderr line\n${detail(result)}`).toHaveLength(1);
  expect(lines[0], detail(result)).toMatch(/^retro-collect:/);
}

describe("learning-loop", () => {
  it("AC-1: week.json gives the heading, the totals line and one row per merged PR with the counts the fixture implies", () => {
    const result = collectOk("week.json");
    const out = result.stdout;
    expect(out, detail(result)).toMatch(HEADING);
    expect(out, detail(result)).toContain(
      "Totals: 4 PRs, 5 agent commits, 2 human commits, 9 CI runs, 1 red runs, 1 bot comments, 2 flagged.",
    );

    const { header, rows } = table(out);
    expect(header, "table columns").toEqual(COLUMNS);
    expect(rows, "one row per PR merged since 2026-12-07").toHaveLength(4);
    expect(row(out, 100), "#100 was closed without merging").toBeUndefined();
    expect(row(out, 99), "#99 was merged before --since").toBeUndefined();

    const expected = {
      101: ["Add widget check", "2", "0", "3", "0", "2", "0"],
      102: ["Fix spec index parser", "1", "1", "3", "1", "1", "0"],
      103: ["Docs: clarify hook unlock", "1", "1", "2", "0", "?", "1"],
      104: ["Record vertical-slices AC-12 results", "1", "0", "1", "0", "?", "0"],
    };
    for (const [pr, [title, agent, human, ci, red, rounds, bots]] of Object.entries(expected)) {
      const r = row(out, Number(pr));
      expect(r, `row for #${pr}\n${detail(result)}`).toBeDefined();
      expect(r?.Title, `#${pr} title`).toContain(title);
      expect(r?.["Agent commits"], `#${pr} agent commits`).toBe(agent);
      expect(r?.["Human commits"], `#${pr} human commits`).toBe(human);
      expect(r?.["CI runs"], `#${pr} CI runs`).toBe(ci);
      expect(r?.["Red runs"], `#${pr} red runs`).toBe(red);
      expect(r?.["Review rounds"], `#${pr} review rounds`).toBe(rounds);
      expect(r?.["Bot comments"], `#${pr} bot comments`).toBe(bots);
    }
  });

  it("AC-2: PRs that share a branch name count only the check runs on their own commit SHAs, re-runs included", () => {
    const result = collectOk("shared-branch.json");
    const out = result.stdout;
    expect(out, detail(result)).toMatch(HEADING);
    expect(table(out).rows).toHaveLength(2);

    const first = row(out, 110);
    expect(first, `row for #110\n${detail(result)}`).toBeDefined();
    expect(first?.["CI runs"], "#110: failed check plus its green re-run").toBe("2");
    expect(first?.["Red runs"], "#110: the failed run").toBe("1");

    const second = row(out, 111);
    expect(second, `row for #111\n${detail(result)}`).toBeDefined();
    expect(second?.["CI runs"], "#111: runs on its two commits only").toBe("3");
    expect(second?.["Red runs"], "#111: the timed_out run").toBe("1");
  });

  it("AC-3: a human commit after an agent commit is flagged `human fix` (with `red CI` for red runs); agent-only and green has no flag", () => {
    const result = collectOk("week.json");
    const out = result.stdout;

    expect(row(out, 102)?.Flag, `#102 flag\n${detail(result)}`).toBe("human fix, red CI");
    expect(NO_FLAG, `#101 (agent only, green) has no flag\n${detail(result)}`).toContain(
      row(out, 101)?.Flag,
    );
    // #103's human commit comes before its first agent commit: not a hand fix.
    expect(NO_FLAG, `#103 (human commit first, green) has no flag\n${detail(result)}`).toContain(
      row(out, 103)?.Flag,
    );
  });

  it("AC-4: review rounds are `?` with no `Reviewer (in session)` line, and 2 for `round 2 of 2`", () => {
    const result = collectOk("week.json");
    expect(row(result.stdout, 103)?.["Review rounds"], "#103 has no Reviewer line").toBe("?");
    expect(row(result.stdout, 101)?.["Review rounds"], "#101 says round 2 of 2").toBe("2");
  });

  it("AC-4: the PR template's unfilled `Reviewer (in session)` placeholder reads as `?`", () => {
    const result = collectOk("template-placeholder.json");
    expect(row(result.stdout, 120)?.["Review rounds"], detail(result)).toBe("?");
  });

  it("AC-5: no PRs merged since the date prints `No PRs merged since 2026-12-07.` and exits 0", () => {
    const result = collectOk("empty-week.json");
    expect(result.stdout, detail(result)).toContain("No PRs merged since 2026-12-07.");
    expect(table(result.stdout).rows, "no table rows").toHaveLength(0);
  });

  it("AC-6: no --since exits 1 with one retro-collect: line", () => {
    expectError(collect(["--input", fixture("week.json")]));
  });

  it("AC-6: --since 2026-13-40 exits 1 with one retro-collect: line", () => {
    expectError(collect(["--since", "2026-13-40", "--input", fixture("week.json")]));
  });

  it("AC-6: --since yesterday exits 1 with one retro-collect: line", () => {
    expectError(collect(["--since", "yesterday", "--input", fixture("week.json")]));
  });

  it("AC-6: a missing --input file exits 1 with one retro-collect: line", () => {
    expectError(collect(["--since", SINCE, "--input", fixture("does-not-exist.json")]));
  });

  it("AC-6: an --input file that is not JSON exits 1 with one retro-collect: line", () => {
    expectError(collect(["--since", SINCE, "--input", fixture("not-json.txt")]));
  });
});

describe("vertical-slices", () => {
  it("AC-10: the table has a Core lines column before Flag that leaves out lockfile and test/fixtures lines, `?` without file stats", () => {
    const result = collectOk("week.json");
    const out = result.stdout;
    const { header } = table(out);
    expect(header, "Core lines sits right before Flag").toEqual(COLUMNS);
    expect(header.at(-2), "second to last column").toBe("Core lines");

    // #101: widget.ts 30+10 counts; pnpm-lock.yaml 400+100 and test/fixtures/widget.json 200 do not.
    expect(row(out, 101)?.["Core lines"], `#101 core lines\n${detail(result)}`).toBe("40");
    // #102: parser.ts 12+3 and test/parser.test.ts 5 (not a fixture) count.
    expect(row(out, 102)?.["Core lines"], `#102 core lines\n${detail(result)}`).toBe("20");
    // #103 has no file stats.
    expect(row(out, 103)?.["Core lines"], `#103 has no file stats\n${detail(result)}`).toBe("?");
    expect(row(out, 104)?.["Core lines"], `#104 core lines\n${detail(result)}`).toBe("10");
  });

  it("AC-10: a PR whose title starts with Record is flagged `follow-up` and counts as flagged; the others keep their flags", () => {
    const result = collectOk("week.json");
    expect(row(result.stdout, 104)?.Flag, `#104 flag\n${detail(result)}`).toBe("follow-up");
    expect(row(result.stdout, 102)?.Flag, "#102 keeps its flag").toBe("human fix, red CI");
    expect(NO_FLAG, "#101 has no flag").toContain(row(result.stdout, 101)?.Flag);
    expect(NO_FLAG, "#103 has no flag").toContain(row(result.stdout, 103)?.Flag);
    expect(result.stdout, detail(result)).toContain("2 flagged.");
  });
});

describe("agent-commits", () => {
  it("AC-1: a commit authored by noreply@anthropic.com with no trailer counts as an agent commit", () => {
    const result = collectOk("agent-author.json");
    const r = row(result.stdout, 201);
    expect(r, `row for #201\n${detail(result)}`).toBeDefined();
    expect(r?.["Agent commits"], `#201 agent commits\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], "#201 human commits").toBe("0");
  });

  it("AC-2: a Co-Authored-By: Claude trailer still marks an agent commit; a commit with neither is human", () => {
    const result = collectOk("agent-author.json");
    const r = row(result.stdout, 202);
    expect(r, `row for #202\n${detail(result)}`).toBeDefined();
    expect(r?.["Agent commits"], `#202 trailer commit is agent\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], "#202 commit with neither is human").toBe("1");
  });

  it("AC-3: an author-only agent commit then a human commit is flagged `human fix`, matching the author email in any case", () => {
    const result = collectOk("agent-author.json");
    const r = row(result.stdout, 203);
    expect(r?.["Agent commits"], `#203 agent commits\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], "#203 human commits").toBe("1");
    expect(r?.Flag, `#203 flag\n${detail(result)}`).toBe("human fix");
  });

  it("AC-3: a PR with only author-only agent commits has no `human fix` flag", () => {
    const result = collectOk("agent-author.json");
    const r = row(result.stdout, 204);
    expect(r?.["Agent commits"], `#204 agent commits\n${detail(result)}`).toBe("2");
    expect(r?.["Human commits"], "#204 human commits").toBe("0");
    expect(NO_FLAG, `#204 flag\n${detail(result)}`).toContain(r?.Flag);
  });
});

describe("retro-collect-accuracy", () => {
  /** The row for PR `n` of accuracy.json. */
  const accuracyRow = (n: number) => {
    const result = collectOk("accuracy.json");
    const r = row(result.stdout, n);
    expect(r, `row for #${n}\n${detail(result)}`).toBeDefined();
    return { r, result };
  };

  it("AC-1: a two-parent commit by a human counts in neither column and sets no `human fix`", () => {
    const { r, result } = accuracyRow(301);
    expect(r?.["Agent commits"], `#301 agent commits\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], `#301 human commits\n${detail(result)}`).toBe("0");
    expect(NO_FLAG, `#301 flag\n${detail(result)}`).toContain(r?.Flag);
    expect(r?.["CI runs"], "#301: check runs on the merge commit still count").toBe("2");
  });

  it("AC-1: a one-parent human commit titled `Merge duplicate rows` counts as human, flagged `human fix`", () => {
    const { r, result } = accuracyRow(302);
    expect(r?.["Agent commits"], `#302 agent commits\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], `#302 human commits\n${detail(result)}`).toBe("1");
    expect(r?.Flag, `#302 flag\n${detail(result)}`).toBe("human fix");
  });

  it("AC-2: a cancelled run counts under CI runs but is not red", () => {
    const { r, result } = accuracyRow(303);
    expect(r?.["CI runs"], `#303 CI runs\n${detail(result)}`).toBe("2");
    expect(r?.["Red runs"], `#303 red runs\n${detail(result)}`).toBe("0");
    expect(NO_FLAG, `#303 flag\n${detail(result)}`).toContain(r?.Flag);
  });

  it("AC-2: `failure` and `timed_out` are both red and set `red CI`", () => {
    const { r, result } = accuracyRow(304);
    expect(r?.["Red runs"], `#304 red runs\n${detail(result)}`).toBe("2");
    expect(r?.Flag, `#304 flag\n${detail(result)}`).toBe("red CI");
  });

  it("AC-3: a Dependabot commit after an agent commit counts in neither column, in any email case", () => {
    const { r, result } = accuracyRow(305);
    expect(r?.["Agent commits"], `#305 agent commits\n${detail(result)}`).toBe("1");
    expect(r?.["Human commits"], `#305 human commits\n${detail(result)}`).toBe("0");
    expect(NO_FLAG, `#305 flag\n${detail(result)}`).toContain(r?.Flag);
  });

  it("AC-4: a backslash before a pipe in a title is escaped; the row has as many cells as the header", () => {
    const { r, result } = accuracyRow(306);
    expect(r?.Title, `#306 title\n${detail(result)}`).toBe(String.raw`Escape a\\\|b`);
    // Counted on the raw line: `table()` drops cells past the header's.
    const line = result.stdout.split(/\r?\n/).find((l) => l.startsWith("| #306 |")) ?? "";
    expect(cells(line), `#306 cells\n${detail(result)}`).toHaveLength(COLUMNS.length);
  });
});

describe("commit-conventions", () => {
  it("AC-8: `Record …` is flagged `follow-up` at the title's start or after a type prefix, not elsewhere", () => {
    const result = collectOk("follow-up.json");
    const flag = (n: number) => {
      const r = row(result.stdout, n);
      expect(r, `row for #${n}\n${detail(result)}`).toBeDefined();
      return r?.Flag;
    };
    expect(flag(401), `#401 "Record x"\n${detail(result)}`).toBe("follow-up");
    expect(flag(402), `#402 "docs(specs): record x"\n${detail(result)}`).toBe("follow-up");
    expect(NO_FLAG, `#403 "docs: add a record type"\n${detail(result)}`).toContain(flag(403));
    expect(result.stdout, detail(result)).toContain("2 flagged.");
  });
});

describe("retro-collect-week", () => {
  const input = (name: string) => ["--input", fixture(name)];
  const week = ["--since", SINCE, "--until", "2026-12-13"];

  it("AC-1: --until keeps the PRs merged up to the end of that UTC date, in the rows, totals and heading", () => {
    const result = collect([...week, ...input("until.json")]);
    expect(result.status, detail(result)).toBe(0);
    expect(result.stdout).toMatch(/^## Retro data: 2026-12-07 to 2026-12-13$/m);
    expect(table(result.stdout).rows.map((r) => r.PR)).toEqual(["#501"]);
    expect(result.stdout).toContain(
      "Totals: 1 PRs, 1 agent commits, 0 human commits, 1 CI runs, 0 red runs, 0 bot comments, 0 flagged.",
    );
    const open = collectOk("until.json");
    expect(table(open.stdout).rows.map((r) => r.PR)).toEqual(["#501", "#502"]);
  });

  it("AC-1: no PR in the range prints `No PRs merged from <since> to <until>.` and exits 0", () => {
    const result = collect([...week, ...input("empty-week.json")]);
    expect(result.status, detail(result)).toBe(0);
    expect(result.stdout).toContain("No PRs merged from 2026-12-07 to 2026-12-13.");
    expect(table(result.stdout).rows).toHaveLength(0);
  });

  it("AC-1: an --until equal to --since keeps that one day", () => {
    const args = ["--since", "2026-12-13", "--until", "2026-12-13", ...input("until.json")];
    const result = collect(args);
    expect(result.status, detail(result)).toBe(0);
    expect(table(result.stdout).rows.map((r) => r.PR)).toEqual(["#501"]);
  });

  it.each([
    ["no value, last", [...input("until.json"), "--since", SINCE, "--until"]],
    ["no value, before a flag", ["--since", SINCE, "--until", ...input("until.json")]],
    ["not a real date", ["--since", SINCE, "--until", "2026-13-40", ...input("until.json")]],
    ["before --since", ["--since", SINCE, "--until", "2026-12-06", ...input("until.json")]],
  ])("AC-2: --until %s exits 1 with one retro-collect: line about it", (_, args) => {
    const result = collect(args);
    expectError(result);
    expect(result.stderr, detail(result)).toContain("--until");
    // Not the refusal every unknown flag already gets.
    expect(result.stderr, detail(result)).not.toContain("unknown argument");
  });

  it.each([
    [601, "a comment mark in inline code above `pass, round 2 of 2`", "2"],
    [602, "`pass, 3 rounds` in a CRLF body", "3"],
    [603, "`no blocking findings in round 1 or round 2`", "2"],
    [604, "`3 rounds, the finding from round 1 is fixed`", "3"],
    [605, "`not run: only Markdown` with no bullet", "0"],
    [606, "`not run` on a line with a round number", "0"],
    [607, "a sentence that only mentions the line", "?"],
    [608, "a real comment around the line", "?"],
    [609, "no reviewer line", "?"],
    [610, "a higher round before a lower one", "2"],
    [611, "`pass, round 2 of 2` with `not run` later on the line", "2"],
    [612, "`pass, 1 round`", "1"],
    [613, "a comment mark in double backticks above `pass, round 2 of 2`", "2"],
    [614, "`pass, slice 1 round 2`", "2"],
    [615, "`pass after PR #20 round 2`", "2"],
    [616, "`pass, 3 round 1 findings fixed`", "1"],
    [617, "`pass, 21 round`", "?"],
  ])("AC-4: #%i, %s, shows %s review rounds", (pr, _, rounds) => {
    const result = collectOk("review-rounds.json");
    expect(row(result.stdout, pr)?.["Review rounds"], detail(result)).toBe(rounds);
  });
});
