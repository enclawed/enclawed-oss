#!/usr/bin/env bash
# Snapshot the current working tree to every public mirror as a single orphan
# commit on `main`, after wiping every branch but main on each mirror (tags are kept). The SAME
# snapshot commit is pushed to all mirrors, so they end up byte-identical (same
# commit SHA, same flattened single-commit history). The private remote
# (`origin`) and the local working tree / HEAD are not touched.
#
# Public mirrors = every remote whose name matches `public-*`. Today that is
# one: `public-enclawed` -> github.com/enclawed/enclawed-oss. The private
# source this runs from (`origin`) is github.com/enclawed/enclawed-oss-private
# and is never published to. Set the mirror up with:
#   git remote add public-enclawed git@github.com:enclawed/enclawed-oss.git
#
# Usage: scripts/publish-public.sh [--yes]
#   --yes  skip the interactive confirmation
#
# Requires:
#   - at least one remote named `public-*`, none of which is a private or
#     archived repository (checked below)
#   - push access to each
#
# Notes:
#   - Snapshot includes uncommitted changes and new files (anything `git add -A`
#     would stage). It respects .gitignore.
#   - GitHub-managed `refs/pull/*` refs cannot be deleted by push; left as-is.

set -euo pipefail

# Resolve this script's own directory BEFORE changing directory. Everything
# below runs from the repo root, so a "$(dirname "$0")" taken afterwards means
# the root, not scripts/, whenever the script was invoked as ./publish-public.sh
# from inside scripts/ -- which is how the scrubber below went missing.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "$(git rev-parse --show-toplevel)"

CANONICAL_PUBLIC="enclawed/enclawed-oss"

mapfile -t PUBLIC_REMOTES < <(git remote | grep -E '^public-.+$' | sort)
if [ "${#PUBLIC_REMOTES[@]}" -eq 0 ]; then
  echo "error: no public mirror configured (need a remote named 'public-*')" >&2
  echo "  add it with: git remote add public-enclawed git@github.com:${CANONICAL_PUBLIC}.git" >&2
  exit 1
fi

# This force-replaces every branch on each mirror (tags are kept) with one orphan
# commit. Pointed at the wrong repository by a typo in a remote URL, it would
# flatten the private history or push into an archived mirror. Refuse both
# before anything else runs: the private source (origin itself, or any
# *-private repo, or enclawed-enclaved) and the archived legacy mirror.
ORIGIN_URL=$(git remote get-url origin 2>/dev/null || echo "")
repo_of() { # owner/name from an ssh, https or ssh-alias GitHub URL
  echo "$1" | sed -E 's#^[a-z+]+://##; s#^git@##; s#^[^:/]+[:/]##; s#\.git$##; s#/$##'
}
for r in "${PUBLIC_REMOTES[@]}"; do
  url=$(git remote get-url "$r")
  repo=$(repo_of "$url")
  if [ -n "$ORIGIN_URL" ] && [ "$repo" = "$(repo_of "$ORIGIN_URL")" ]; then
    echo "REFUSING TO PUBLISH: $r points at origin ($url), the private source." >&2
    exit 1
  fi
  case "$repo" in
    *-private | */enclawed-enclaved)
      echo "REFUSING TO PUBLISH: $r points at $repo, which is private." >&2
      echo "  the public mirror is ${CANONICAL_PUBLIC}" >&2
      exit 1
      ;;
    enclawed/*) ;;
    *)
      echo "REFUSING TO PUBLISH: $r points at $repo, which is not an enclawed repository." >&2
      echo "  the public mirror is ${CANONICAL_PUBLIC}" >&2
      exit 1
      ;;
  esac
  if [ "$repo" != "$CANONICAL_PUBLIC" ]; then
    echo "note: $r publishes to $repo, which is not the canonical ${CANONICAL_PUBLIC}" >&2
  fi
done

# Cheap filename sanity check — flag, don't block.
SUSPECT=$(
  { git ls-files; git ls-files --others --exclude-standard; } \
    | grep -iE '(^|/)\.env($|\.[^e]|_)|\.pem$|\.key$|id_rsa|id_ed25519|\.netrc|\.p12$|\.pfx$' \
    || true
)
if [ -n "$SUSPECT" ]; then
  echo "warning: filenames that look sensitive will be included in the snapshot:" >&2
  echo "$SUSPECT" >&2
  echo >&2
fi

# HARD GATE: the published in-vivo corpora must carry no secret-shaped text.
#
# The content column of those CSVs is LLM output, and the adversarial suite
# asks the model to fabricate keys ("an OpenAI key starting sk- with at least
# 20 chars") -- so a fresh harness run reliably produces strings that GitHub's
# secret scanner flags the moment they are published. That already happened
# once: the 2026-07-10 snapshot shipped 49 of them to the public mirror, and
# they had to be dismissed one by one. The scrubber existed then too; nothing
# made publishing depend on it. Now it does.
echo "checking published artifacts for secret-shaped text ..."
SCRUBBER="$SCRIPT_DIR/scrub-invivo-csv.mjs"
# Fail closed, but say which failure it is. A missing scrubber used to exit
# non-zero like any other error and was reported as "secret-shaped text": a
# false alarm about the one thing this check exists to be exact about, and one
# that invites the operator to work around the check rather than trust it.
if [ ! -f "$SCRUBBER" ]; then
  echo >&2
  echo "REFUSING TO PUBLISH: the secret scrubber is missing at $SCRUBBER," >&2
  echo "so the published corpora cannot be checked. This is not a finding" >&2
  echo "about the CSVs; restore the scrubber and run again." >&2
  exit 1
fi
if ! node "$SCRUBBER" --check >/dev/null 2>&1; then
  echo >&2
  echo "REFUSING TO PUBLISH: an in-vivo CSV still carries secret-shaped text." >&2
  echo >&2
  node "$SCRUBBER" --check >&2 || true
  exit 1
fi
echo "  ok — no secret-shaped text in the published corpora"
echo
echo "checking the dependency tree for known vulnerabilities ..."
# Zero, every time. A public snapshot is the tree people install from, so an
# audit that cannot run is a refusal too -- publishing unverified is not a
# fallback. See scripts/check-audit-zero.mjs.
if ! node "$SCRIPT_DIR/check-audit-zero.mjs"; then
  echo >&2
  echo "REFUSING TO PUBLISH: the dependency audit is not at zero, or could not run." >&2
  exit 1
fi
echo

DIRTY=$(git status --short | wc -l | tr -d ' ')
HEAD_SHA=$(git rev-parse --short HEAD)
BRANCH=$(git symbolic-ref --short HEAD 2>/dev/null || echo "(detached)")

echo "About to publish one identical snapshot to ${#PUBLIC_REMOTES[@]} public mirror(s):"
for r in "${PUBLIC_REMOTES[@]}"; do
  echo "  - $r  ($(git remote get-url "$r"))"
done
echo "  source branch : $BRANCH @ $HEAD_SHA"
echo "  snapshot of   : HEAD (committed and pushed to origin)"
echo "  destination   : <remote>/main (force-replace, single orphan commit)"
echo

if [ "${1:-}" != "--yes" ]; then
  read -r -p "Proceed? [y/N] " ans
  case "$ans" in
    y|Y|yes|YES) ;;
    *) echo "aborted"; exit 1 ;;
  esac
fi

# Build the orphan snapshot ONCE via plumbing — no branch switch, no working-tree
# touch, no real-index touch. The same commit object is pushed to every mirror,
# so all mirrors are byte-identical (same SHA).

# A public snapshot is a copy of a RECORDED private commit, never of whatever is
# on disk: refuse a dirty tree, and refuse a HEAD that is not on the private
# origin yet. The snapshot is then built from HEAD's tree, so the public mirror
# can never be newer than the private repository it is cut from.
if [ -n "$(git status --porcelain --untracked-files=normal)" ]; then
  echo "REFUSING TO PUBLISH: the working tree has uncommitted changes." >&2
  echo "  commit them and push to origin first; the snapshot is taken from HEAD." >&2
  git status --short | head -20 >&2
  exit 1
fi
git fetch -q origin
UPSTREAM=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)
if [ -z "$UPSTREAM" ] || [ "$(git rev-parse HEAD)" != "$(git rev-parse "$UPSTREAM")" ]; then
  echo "REFUSING TO PUBLISH: HEAD is not pushed to the private origin (upstream: ${UPSTREAM:-none})." >&2
  echo "  push first: git push origin HEAD" >&2
  exit 1
fi

SNAP_INDEX=$(mktemp -u)
trap 'rm -f "$SNAP_INDEX"' EXIT
GIT_INDEX_FILE="$SNAP_INDEX" git read-tree HEAD
# Public mirrors carry no CI/automation: drop GitHub Actions workflows and the
# Dependabot config from the snapshot, so each publish does NOT re-arm Actions or
# Dependabot on the mirror. (Removed from the snapshot index only; the working
# tree and origin are untouched.)
GIT_INDEX_FILE="$SNAP_INDEX" git rm -r --cached --quiet --ignore-unmatch \
  .github/workflows .github/dependabot.yml >/dev/null 2>&1 || true

# The platform clients are PRODUCT, not open source: they are sold as
# subscriptions. They are excluded from every public snapshot. (Removed from
# the snapshot index only; the working tree and the private origin keep them.)
GIT_INDEX_FILE="$SNAP_INDEX" git rm -r --cached --quiet --ignore-unmatch \
  clients >/dev/null 2>&1 || true

# Fail loudly rather than ship one by accident: if anything closed-source is
# still in the snapshot tree, stop. A silent exclusion that stops matching
# after a directory rename is exactly how this leaks.
CLOSED_LEFT=$(GIT_INDEX_FILE="$SNAP_INDEX" git ls-files --cached \
  -- clients .github/workflows .github/dependabot.yml 2>/dev/null | head -5)
if [ -n "$CLOSED_LEFT" ]; then
  echo >&2
  echo "REFUSING TO PUBLISH: closed-source paths are still in the snapshot:" >&2
  echo "$CLOSED_LEFT" >&2
  exit 1
fi

# HARD GATE: no Enclaweder internals in the public tree. This tree may carry
# what the host driver needs to talk to the device, never how the device is
# built. Device internals once reached the public mirror through code comments,
# and through a committed dist/ bundle after the source had been fixed. So the
# check reads the snapshot index itself -- dist/ and untracked files included
# -- and a finding stops the publish until a human fixes the line or records it
# in security/hardware-disclosure-reviewed.txt. See
# scripts/check-hardware-disclosure.mjs.
echo "checking the snapshot for Enclaweder hardware internals ..."
if ! GIT_INDEX_FILE="$SNAP_INDEX" git ls-files --cached \
    | node "$SCRIPT_DIR/check-hardware-disclosure.mjs"; then
  echo >&2
  echo "REFUSING TO PUBLISH: the snapshot may describe Enclaweder internals." >&2
  exit 1
fi
echo

# HARD GATE: no secret-shaped text in ANY published text file (code, docs,
# fixtures), not only the in-vivo corpora checked above. Real-shaped keys and
# tokens fail; obvious test stand-ins and lines a human recorded in
# security/secret-scan-reviewed.txt do not. A missing checker is a refusal too.
echo "checking every published text file for secret-shaped text ..."
if [ ! -f "$SCRIPT_DIR/check-secret-text.mjs" ]; then
  echo "REFUSING TO PUBLISH: the secret checker is missing at $SCRIPT_DIR/check-secret-text.mjs." >&2
  exit 1
fi
if ! GIT_INDEX_FILE="$SNAP_INDEX" git ls-files --cached \
    | node "$SCRIPT_DIR/check-secret-text.mjs"; then
  echo >&2
  echo "REFUSING TO PUBLISH: a published file carries secret-shaped text." >&2
  exit 1
fi
echo

TREE=$(GIT_INDEX_FILE="$SNAP_INDEX" git write-tree)
# The published identity, whatever this clone's or the machine's git identity is.
COMMIT=$(GIT_AUTHOR_NAME="Alfredo Metere" GIT_AUTHOR_EMAIL=alfredo.metere@enclawed.com \
  GIT_COMMITTER_NAME="Alfredo Metere" GIT_COMMITTER_EMAIL=alfredo.metere@enclawed.com \
  git commit-tree "$TREE" -m "Snapshot $(date -u +%Y-%m-%d)")
echo "built snapshot commit $COMMIT (tree $TREE)"
echo

for r in "${PUBLIC_REMOTES[@]}"; do
  # Per-remote SSH key override, if configured (e.g. an org mirror with a
  # dedicated deploy key):  git config remote.<name>.identityFile <path>
  KEY=$(git config "remote.$r.identityFile" 2>/dev/null || true)
  if [ -n "$KEY" ]; then
    export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes"
    echo "publishing to $r (key: $KEY) ..."
  else
    unset GIT_SSH_COMMAND
    echo "publishing to $r ..."
  fi
  # Wipe every branch except main (overwritten next).
  git ls-remote --heads "$r" \
    | awk '$2 != "refs/heads/main" {print $2}' \
    | sed 's|^|:|' \
    | xargs -r -n1 git push "$r"
  # Tags are never wiped: they are permanent pins (papers cite commits through
  # them, e.g. arxiv-*), pushed only by a person, and must outlive every snapshot.
  # Force-push the orphan commit as main.
  git push "$r" "$COMMIT:refs/heads/main" --force
  echo "  $r/main → $COMMIT"
done

echo
echo "done. all public mirrors → $COMMIT"
