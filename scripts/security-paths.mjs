// Matching rules for the list of paths whose changes need a security review.

/** The list, from the repo root. */
export const LIST = ".github/security-paths.txt";

/**
 * The globs in the list; blank lines and `#` comments are ignored.
 * @param {string} text
 * @returns {string[]}
 */
export function parsePatterns(text) {
  const lines = text.split("\n").map((line) => line.trim());
  return lines.filter((line) => line !== "" && !line.startsWith("#"));
}

/**
 * The globs in the list at a commit; none if the commit has no list.
 * @param {string} commit
 * @param {(...args: string[]) => string} git Runs git and returns its stdout.
 * @returns {string[]}
 */
export function patternsAt(commit, git) {
  const found = git("ls-tree", "--full-tree", "--name-only", commit, LIST);
  return found === "" ? [] : parsePatterns(git("show", `${commit}:${LIST}`));
}

/**
 * Turns a glob into a RegExp. Not `path.matchesGlob`: its `**` skips names that start with a dot.
 * @param {string} glob
 * @returns {RegExp}
 */
function toRegExp(glob) {
  const source = glob.replace(/\*\*\/|\*\*|[*?]|[\\^$.+()[\]{}|]/g, (token) => {
    if (token === "**/") return "(?:.*/)?";
    if (token === "**") return ".*";
    if (token === "*") return "[^/]*";
    return token === "?" ? "[^/]" : `\\${token}`;
  });
  return new RegExp(`^${source}$`, "s");
}

/**
 * Whether /security-review has nothing to say about a file: Markdown, and tests. GitHub and
 * Claude Code run a file under `.github/` or `.claude/` whatever its name, so those count.
 * @param {string} path
 * @returns {boolean}
 */
function isExempt(path) {
  if (path.endsWith(".md")) return true;
  return !/^\.(github|claude)\//.test(path) && /\.(test|spec)\.[^/]*$/.test(path);
}

/**
 * The paths that need a security review, in the order given.
 * @param {string[]} paths Repo-relative paths, `/`-separated.
 * @param {string[]} patterns
 * @returns {string[]}
 */
export function sensitivePaths(paths, patterns) {
  const globs = patterns.map(toRegExp);
  return paths.filter((path) => !isExempt(path) && globs.some((glob) => glob.test(path)));
}
