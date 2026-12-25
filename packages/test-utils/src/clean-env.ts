/** Variables that make git or CI scripts act on the wrong repository or event. */
const LEAKY = [
  /^GIT_/,
  /^GITHUB_EVENT_/,
  /^GITHUB_OUTPUT$/,
  /^GITHUB_ENV$/,
  /^GITHUB_STEP_SUMMARY$/,
];

/**
 * A copy of the environment without inherited git and CI variables.
 * Use it for every child process that runs git or repo scripts: git exports
 * GIT_DIR and GIT_INDEX_FILE to hooks, so without this a test's temporary repo
 * acts on the real one when tests run under `git commit`.
 */
export function cleanEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(base).filter(([key]) => !LEAKY.some((re) => re.test(key))),
  );
}
