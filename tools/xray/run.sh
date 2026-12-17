#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
root=$PWD
rev=6c597aea7b875b78ba1ec27bb96b0ec5c2f9bf96
sdk=$root/.factory/tmp/xray-upstream
mkdir -p "$sdk" .data/xray
if [[ ! -d "$sdk/.git" ]]; then
  git init -q "$sdk"
  git -C "$sdk" fetch --depth=1 https://github.com/tsisar/x-ray.git "$rev"
  git -C "$sdk" checkout --detach FETCH_HEAD
fi
[[ $(git -C "$sdk" rev-parse HEAD) == "$rev" && -z $(git -C "$sdk" status --porcelain --untracked-files=normal) ]] || {
  echo 'Expected a clean X-Ray checkout at the pinned revision.' >&2
  exit 1
}
if [[ ${1:-} == test ]]; then
  CGO_ENABLED=1 go -C "$sdk" test -mod=readonly "$root/tools/xray/main.go" "$root/tools/xray/main_test.go"
  exit 0
fi
CGO_ENABLED=1 go -C "$sdk" build -mod=readonly -p 3 -o "$root/.data/xray/server" "$root/tools/xray/main.go"
if [[ ${1:-} == build ]]; then exit 0; fi
snapshot=$(mktemp -d "$root/.data/xray/source.XXXXXXXX")
trap 'rm -rf "$snapshot"' EXIT
# Never walk the working directory or follow local links into private files.
revision=$(git rev-parse HEAD)
git archive "$revision" -- 'src/*.ts' 'server/*.ts' 'shared/*.ts' 'docs/handoffs/T-*.md' \
  docs/{ARCHITECTURE,decisions,lessons,project,now,TASKS,SPEC}.md '.claude/skills/*/SKILL.md' | tar -x -C "$snapshot"
if find "$snapshot" -type l | grep -q .; then echo 'Unexpected symlink' >&2; exit 1; fi
.data/xray/server "$snapshot" "$revision"
