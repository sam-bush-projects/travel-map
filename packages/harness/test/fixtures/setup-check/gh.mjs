// Fake `gh` for setup-check.test.ts. Answers `gh api <path>` from recorded JSON.
//
// The test puts a `gh` shell wrapper on PATH that runs this file with node.
// SETUP_CHECK_FIXTURE names the scenario directory. `gh api <path>` prints
// `<scenario>/<file>.json`, where <file> is the path without its leading `/`
// or query string, with every `/` replaced by `__`
// (`repos/o/r/rulesets/1` → `repos__o__r__rulesets__1.json`).
// A path with no file fails like gh does on an HTTP error: a message on stderr
// and exit 1. The status is 404, unless `<scenario>/_errors.json` maps the
// file name (without `.json`) to another status, such as 403.
// `gh auth status` exits 0. Anything else exits 1.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Flags of `gh api` that take a value, so their value is not the path. */
const WITH_VALUE = new Set([
  "-H",
  "--header",
  "-X",
  "--method",
  "-f",
  "--raw-field",
  "-F",
  "--field",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--hostname",
  "--input",
  "--cache",
  "-p",
  "--preview",
]);

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const command = args[0];

if (command === "auth" && args[1] === "status") {
  process.stdout.write("github.com\n  ✓ Logged in to github.com account fake (keyring)\n");
  process.exit(0);
}

if (command !== "api") fail(`fake gh: unsupported command: gh ${args.join(" ")}`);

const scenario = process.env.SETUP_CHECK_FIXTURE;
if (!scenario) fail("fake gh: SETUP_CHECK_FIXTURE is not set");

/** @type {string | undefined} */
let path;
for (let i = 1; i < args.length; i++) {
  const arg = args[i] ?? "";
  if (WITH_VALUE.has(arg)) {
    i++;
    continue;
  }
  if (arg.startsWith("-")) continue;
  path = arg;
  break;
}
if (!path) fail("fake gh: gh api needs a path");

const name = path.replace(/^\//, "").replace(/\?.*$/, "").split("/").join("__");
const file = join(scenario, `${name}.json`);

if (!existsSync(file)) {
  const errorsFile = join(scenario, "_errors.json");
  /** @type {Record<string, number>} */
  const errors = existsSync(errorsFile) ? JSON.parse(readFileSync(errorsFile, "utf8")) : {};
  const status = errors[name] ?? 404;
  const text = status === 403 ? "Resource not accessible by integration" : "Not Found";
  fail(`gh: ${text} (HTTP ${status})`);
}

process.stdout.write(readFileSync(file, "utf8"));
