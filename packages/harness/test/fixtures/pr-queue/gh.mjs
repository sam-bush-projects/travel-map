// Fake `gh` for pr-queue.test.ts. See README.md.
import { appendFileSync, readFileSync } from "node:fs";

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const { PR_QUEUE_FIXTURE: fixture, PR_QUEUE_LOG: log } = process.env;
if (!fixture || !log) fail("fake gh: PR_QUEUE_FIXTURE and PR_QUEUE_LOG must be set");
appendFileSync(log, `${JSON.stringify(args)}\n`);
if (args[0] !== "api") fail(`fake gh: unsupported command: gh ${args.join(" ")}`);

/** Flags of `gh api` that take a value, so their value is not the path. */
const WITH_VALUE = new Set(
  "-H --header -X --method -f --raw-field -F --field -q --jq -t --template --hostname --input --cache -p --preview".split(
    " ",
  ),
);
const target = args.find(
  (arg, i) => i > 0 && !arg.startsWith("-") && !WITH_VALUE.has(args[i - 1] ?? ""),
);
if (!target) fail("fake gh: gh api needs a path");
const [path = "", query = ""] = target.replace(/^\//, "").split("?");
const pageField = args.find((arg) => arg.startsWith("page="));
const page = Number(new URLSearchParams(pageField ?? query).get("page") ?? 1);

/** @type {Record<string, unknown[]>} */
const pages = JSON.parse(readFileSync(fixture, "utf8"));
let body = /** @type {any} */ (pages[path]?.[page - 1]);
if (body?.$calls) {
  // The log already holds this call.
  const calls = readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.includes(`"${path}"`) || line.includes(`"${path}?`)).length;
  body = body.$calls[Math.min(calls, body.$calls.length) - 1];
}
if (body === undefined) fail("gh: Not Found (HTTP 404)");
if (body.$fail) {
  const { stdout = "", stderr, status = 1 } = body.$fail;
  process.stdout.write(stdout);
  process.stderr.write(`${stderr}\n`);
  process.exit(status);
}
process.stdout.write(JSON.stringify(body));
