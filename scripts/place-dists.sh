#!/usr/bin/env bash
# 패키지별로 따로 빌드해 올린 dist 묶음(actions/download-artifact → _dists/dist-<pkg>/)을 제자리로 옮긴다 (ci.yml · deploy.yml).
#   scripts/place-dists.sh '<받은 패키지 JSON 목록, 예: ["games/tank"]>'
# dist-games_tank → games/tank/dist, dist-games → games/dist (맞고·카지노)
set -euo pipefail
cd "$(dirname "$0")/.."
PACKAGES="${1:-[]}"
# dotglob: 아래 mv 의 * 가 점으로 시작하는 파일(.nojekyll 등)도 옮기게
shopt -s nullglob dotglob
# 받은 빌드가 하나뿐이면 download-artifact 가 dist-<pkg>/ 폴더 없이 _dists 에 바로 푼다 → 그 패키지 이름의 폴더로 옮긴다
got=(_dists/dist-*)
if [ ${#got[@]} -eq 0 ] && [ -n "$(ls -A _dists 2>/dev/null)" ]; then
  one=$(echo "$PACKAGES" | jq -r 'if length == 1 then .[0] else empty end')
  test -n "$one"
  tmp=$(mktemp -d)
  mv _dists/* "$tmp/"
  mkdir -p "_dists/dist-$(echo "$one" | tr '/' '_')"
  mv "$tmp"/* "_dists/dist-$(echo "$one" | tr '/' '_')/"
fi
for d in _dists/dist-*; do
  pkg=$(basename "$d" | sed 's/^dist-//; s#_#/#g')
  mkdir -p "$pkg/dist"
  cp -r "$d/." "$pkg/dist/"
done
