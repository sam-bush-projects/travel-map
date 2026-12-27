#!/bin/sh
# Launcher for the Claude Code hooks and status line: run.sh <hook|statusline>
# Hooks start in a bare /bin/sh without the user's profile, so this finds node
# itself, then pipes stdin into .claude/hooks/<hook>.mjs.
#
# - AI_BOOTSTRAP_HOOKS=off: every hook allows at once (the unlock). It also
#   blanks the status line.
# - AI_BOOTSTRAP_REVIEW_GATE=off: review-gate alone allows at once.
# - HARNESS_NODE: path to a node binary, tried first.
# - HARNESS_NODE_DIRS: test-only. A colon-separated list of directories that
#   replaces the fallback directories (/opt/node*/bin, /usr/local/bin).
# - No node found: the guards deny (fail closed), the other hooks warn and allow,
#   and statusline prints nothing.

hook=$1

case $hook in
  secrets-guard | merge-guard | review-gate) guard=1 ;;
  after-edit | stop-check | review-record | usage-watch | statusline) guard=0 ;;
  *)
    echo "hooks: unknown hook '$hook'" >&2
    exit 2
    ;;
esac

if [ "${AI_BOOTSTRAP_HOOKS:-}" = "off" ]; then
  cat >/dev/null 2>&1
  exit 0
fi

if [ "$hook" = review-gate ] && [ "${AI_BOOTSTRAP_REVIEW_GATE:-}" = "off" ]; then
  cat >/dev/null 2>&1
  exit 0
fi

hooks_dir=$(cd "$(dirname "$0")" && pwd) || exit 2
root=$(dirname "$(dirname "$hooks_dir")")

major=
if [ -r "$root/.nvmrc" ]; then
  major=$(tr -d ' \t\r' <"$root/.nvmrc" | sed -e 's/^v//' -e 's/\..*//' -e 'q')
fi

# Prints the first usable node binary, or fails.
find_node() {
  if [ -n "${HARNESS_NODE:-}" ] && [ -f "$HARNESS_NODE" ] && [ -x "$HARNESS_NODE" ]; then
    echo "$HARNESS_NODE"
    return 0
  fi

  found=$(command -v node 2>/dev/null) && [ -f "$found" ] && [ -x "$found" ] && {
    echo "$found"
    return 0
  }

  # The .nvmrc version under fnm, nvm, asdf and Volta.
  if [ -n "$major" ]; then
    for base in \
      "${FNM_DIR:-${HOME:+$HOME/.local/share/fnm}}" \
      "${HOME:+$HOME/.fnm}"; do
      [ -n "$base" ] || continue
      for candidate in "$base"/node-versions/v"$major".*/installation/bin/node; do
        [ -x "$candidate" ] && { echo "$candidate"; return 0; }
      done
    done
    nvm=${NVM_DIR:-${HOME:+$HOME/.nvm}}
    if [ -n "$nvm" ]; then
      for candidate in "$nvm"/versions/node/v"$major".*/bin/node; do
        [ -x "$candidate" ] && { echo "$candidate"; return 0; }
      done
    fi
    asdf=${ASDF_DATA_DIR:-${HOME:+$HOME/.asdf}}
    if [ -n "$asdf" ]; then
      for candidate in "$asdf"/installs/nodejs/"$major".*/bin/node; do
        [ -x "$candidate" ] && { echo "$candidate"; return 0; }
      done
    fi
    volta=${VOLTA_HOME:-${HOME:+$HOME/.volta}}
    if [ -n "$volta" ]; then
      for candidate in "$volta"/tools/image/node/"$major".*/bin/node; do
        [ -x "$candidate" ] && { echo "$candidate"; return 0; }
      done
    fi
  fi

  # Fallback directories, or the test-only replacement.
  if [ -n "${HARNESS_NODE_DIRS+set}" ]; then
    old_ifs=$IFS
    IFS=:
    for dir in $HARNESS_NODE_DIRS; do
      [ -n "$dir" ] && [ -f "$dir/node" ] && [ -x "$dir/node" ] && {
        IFS=$old_ifs
        echo "$dir/node"
        return 0
      }
    done
    IFS=$old_ifs
  else
    for candidate in "/opt/node$major/bin/node" /opt/node*/bin/node /usr/local/bin/node; do
      [ -f "$candidate" ] && [ -x "$candidate" ] && { echo "$candidate"; return 0; }
    done
  fi
  return 1
}

if ! node=$(find_node); then
  cat >/dev/null 2>&1
  if [ "$guard" = 1 ]; then
    echo "hooks: $hook denied this call because node was not found, and the guards fail closed." \
      "Set HARNESS_NODE to a node binary, or have a human restart Claude Code with" \
      "AI_BOOTSTRAP_HOOKS=off (see the Hooks section of AGENTS.md)." >&2
    exit 2
  fi
  [ "$hook" = statusline ] && exit 0
  printf '{"systemMessage":"hooks: warning: %s skipped: node was not found. Set HARNESS_NODE to a node binary."}\n' "$hook"
  exit 0
fi

PATH=$(dirname "$node"):$PATH
export PATH

"$node" "$hooks_dir/$hook.mjs"
status=$?

if [ "$guard" = 1 ] && [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then
  echo "hooks: $hook exited with status $status, so the call is denied (the guards fail closed)." >&2
  exit 2
fi
exit "$status"
