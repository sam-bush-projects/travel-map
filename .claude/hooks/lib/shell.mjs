// A small POSIX-ish shell tokenizer for the guards. No dependencies.
// It is not a shell: it is good enough to find words and command positions in
// the commands an agent writes. Hooks prevent accidents; they are not a
// security boundary.

/**
 * One word of a simple command, after quote removal.
 * @typedef {object} Word
 * @property {string} text The word without its quotes.
 * @property {boolean} redirect True when the word is the target of a redirection (`> out`, `< in`).
 */

/** Characters that end a word and the simple command around it. */
const COMMAND_ENDS = new Set([";", "|", "&", "(", ")", "`"]);

/**
 * Splits a command line into simple commands. A new command starts at the
 * beginning, after `;`, `&&`, `||`, `|`, `&`, a newline, `(`, `)`, `$(` or a
 * backtick. Quotes and backslashes are removed. Heredoc bodies (`<<EOF`,
 * `<<'EOF'`, `<<-EOF`) and comments are dropped.
 *
 * Throws on an unterminated quote, so a guard that calls it fails closed.
 * @param {string} source
 * @returns {Word[][]}
 */
export function parseCommands(source) {
  /** @type {Word[][]} */
  const commands = [];
  /** @type {Word[]} */
  let current = [];
  let word = "";
  let inWord = false;
  let redirectNext = false;
  /** @type {{ stripTabs: boolean } | null} */
  let heredocNext = null;
  /** @type {Array<{ delimiter: string, stripTabs: boolean }>} */
  const pending = [];
  const n = source.length;
  let i = 0;

  const endWord = () => {
    if (!inWord) return;
    if (heredocNext) {
      pending.push({ delimiter: word, stripTabs: heredocNext.stripTabs });
      heredocNext = null;
    } else {
      current.push({ text: word, redirect: redirectNext });
      redirectNext = false;
    }
    word = "";
    inWord = false;
  };

  const endCommand = () => {
    endWord();
    if (current.length > 0) commands.push(current);
    current = [];
  };

  /** Skips the bodies of the heredocs opened on the line that just ended. */
  const skipHeredocs = () => {
    for (const { delimiter, stripTabs } of pending) {
      while (i < n) {
        const nl = source.indexOf("\n", i);
        const line = source.slice(i, nl === -1 ? n : nl);
        i = nl === -1 ? n : nl + 1;
        if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
      }
    }
    pending.length = 0;
  };

  while (i < n) {
    const c = /** @type {string} */ (source[i]);
    const next = source[i + 1];

    if (c === "\\") {
      if (next !== undefined && next !== "\n") {
        word += next;
        inWord = true;
      }
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = source.indexOf("'", i + 1);
      if (end === -1) throw new Error("unterminated single quote");
      word += source.slice(i + 1, end);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      inWord = true;
      i++;
      for (;;) {
        if (i >= n) throw new Error("unterminated double quote");
        const d = /** @type {string} */ (source[i]);
        if (d === '"') {
          i++;
          break;
        }
        const e = source[i + 1];
        if (d === "\\" && e !== undefined && '"\\$`\n'.includes(e)) {
          if (e !== "\n") word += e;
          i += 2;
          continue;
        }
        word += d;
        i++;
      }
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      endWord();
      i++;
      continue;
    }
    if (c === "\n") {
      endCommand();
      i++;
      skipHeredocs();
      continue;
    }
    if (c === "#" && !inWord) {
      const nl = source.indexOf("\n", i);
      i = nl === -1 ? n : nl;
      continue;
    }
    if (c === "$" && next === "(") {
      endCommand();
      i += 2;
      continue;
    }
    if (c === "&" && next === ">") {
      endWord();
      i += source[i + 2] === ">" ? 3 : 2;
      redirectNext = true;
      continue;
    }
    if (COMMAND_ENDS.has(c)) {
      endCommand();
      i++;
      // `&&`, `||`, `;;`, `|&`
      if ((c === next && (c === "&" || c === "|" || c === ";")) || (c === "|" && next === "&")) i++;
      continue;
    }
    if (c === "<" || c === ">") {
      endWord();
      if (c === "<" && next === "<" && source[i + 2] !== "<") {
        i += 2;
        let stripTabs = false;
        if (source[i] === "-") {
          stripTabs = true;
          i++;
        }
        heredocNext = { stripTabs };
        continue;
      }
      i++;
      while (i < n && "<>&|".includes(/** @type {string} */ (source[i]))) i++;
      redirectNext = true;
      continue;
    }
    word += c;
    inWord = true;
    i++;
  }
  endCommand();
  return commands;
}

/** Upper bound on the words one brace expansion may produce. */
const MAX_EXPANSIONS = 256;

/**
 * Expands `{a,b}` braces the way a shell does: `.env{,.local}` gives `.env`
 * and `.env.local`. Braces without a top-level comma (`{{.title}}`, `${HOME}`)
 * stay as they are.
 * @param {string} word
 * @returns {string[]}
 */
export function expandBraces(word) {
  for (let open = word.indexOf("{"); open !== -1; open = word.indexOf("{", open + 1)) {
    let depth = 0;
    /** @type {number[]} */
    const commas = [];
    let close = -1;
    for (let j = open; j < word.length; j++) {
      const ch = word[j];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          close = j;
          break;
        }
      } else if (ch === "," && depth === 1) commas.push(j);
    }
    if (close === -1) return [word];
    if (commas.length === 0) continue;

    const prefix = word.slice(0, open);
    const suffix = word.slice(close + 1);
    const bounds = [open, ...commas, close];
    /** @type {string[]} */
    const out = [];
    for (let k = 0; k + 1 < bounds.length; k++) {
      const alt = word.slice(/** @type {number} */ (bounds[k]) + 1, bounds[k + 1]);
      for (const expanded of expandBraces(prefix + alt + suffix)) {
        out.push(expanded);
        if (out.length >= MAX_EXPANSIONS) return out;
      }
    }
    return out;
  }
  return [word];
}

/** Commands that run the command after them. */
const WRAPPERS = new Set(["env", "command", "exec", "nohup", "time", "sudo", "xargs"]);

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/**
 * The words of a command from its command name on: leading assignments,
 * redirections and wrappers such as `env` are skipped.
 * @param {string[]} words
 */
export function fromCommandName(words) {
  let i = 0;
  while (i < words.length) {
    const w = /** @type {string} */ (words[i]);
    if (ASSIGNMENT.test(w)) i++;
    else if (WRAPPERS.has(w.split("/").pop() ?? w)) {
      i++;
      while (i < words.length && /** @type {string} */ (words[i]).startsWith("-")) i++;
    } else break;
  }
  return words.slice(i);
}

/**
 * The git arguments from the subcommand on: global options such as `-C <dir>`
 * and `-c <k=v>` are skipped.
 * @param {string[]} args
 */
export function gitSubcommand(args) {
  let j = 0;
  while (j < args.length && /** @type {string} */ (args[j]).startsWith("-")) {
    const opt = /** @type {string} */ (args[j]);
    j += ["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(opt) ? 2 : 1;
  }
  return args.slice(j);
}
