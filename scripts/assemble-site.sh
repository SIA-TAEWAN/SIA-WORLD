#!/usr/bin/env bash
# 배포할 사이트를 _site/ 에 모은다 (deploy.yml · ci.yml · e2e 가 같이 쓴다).
#   scripts/assemble-site.sh [판본]   판본 = sw.js 의 __SW_VERSION__ 자리에 넣을 값 (기본: 지금 커밋)
# 빌드된 게임(games/*/dist)만 복사한다. 빌드 안 된 게임은 건너뛰므로, 바뀐 게임만 빌드한 PR 검사에서도 쓸 수 있다.
# 배포(deploy.yml)에서는 스모크 테스트가 E2E_REQUIRE_ALL=1 로 돌아, games/ 의 모든 패키지(e2e/tests/games.ts 에 다 있는지도 검사)가
# _site 에 없으면 실패한다 → 빌드 단계를 빠뜨린 게임이 404 로 배포되지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${1:-$(git rev-parse HEAD)}"
rm -rf _site
mkdir -p _site/games
cp index.html _site/
# 카드 페이지 (맞고 · 카지노의 로비, 빌드 없음): …/cards/
cp -r cards _site/
test -f _site/cards/index.html
# 이용약관 · 개인정보 처리방침 (빌드 없음): …/legal/ — 본문 legal/*.txt 가 비어 있으면 어디에도 링크가 달리지 않는다 (shared/legal.js)
cp -r legal _site/
test -f _site/legal/index.html
cp -r shared _site/
# 앱(PWA): manifest·오프라인 화면·서비스 워커 (아이콘은 shared/images/app/ 에 있어 위에서 같이 복사된다)
cp manifest.webmanifest offline.html _site/
# 서비스 워커 판본 = 이번 커밋 → 배포마다 sw.js 내용이 바뀌어 브라우저가 새 판본을 받고 예전 캐시를 지운다
sed "s/__SW_VERSION__/${VERSION}/" sw.js > _site/sw.js
grep -q "$VERSION" _site/sw.js
test -f _site/shared/images/app/icon-512.png
# 맞고·카지노 (games/ 패키지 → games/dist 에 matgo/ casino/ …)
if [ -d games/dist ]; then cp -r games/dist/. _site/games/; fi
for d in games/*/; do
  g=$(basename "$d")
  if [ -f "games/$g/package.json" ] && [ -d "games/$g/dist" ]; then
    mkdir -p "_site/games/$g"
    cp -r "games/$g/dist/." "_site/games/$g/"
  fi
done
echo "_site: $(ls _site/games | tr '\n' ' ')"
