---
name: ship
description: 지금 브랜치의 변경을 검사 → 코드 리뷰 → 커밋 → PR → CI 대기 → 머지 → 배포 확인 → 한글 보고까지 끝낸다. 사용자가 /ship 으로 부를 때만.
disable-model-invocation: true
argument-hint: "[한 줄 요약 (커밋·PR 제목에 씀)]"
---

# /ship — PR 부터 배포 보고까지

루트 `CLAUDE.md` 의 'Deploy' · 'Who merges and deploys' · 'Hard rules' · 'Working conventions' 를 따른다 (마이그레이션은 `docs/sql-conventions.md`, 해피코인은 `docs/economy.md`). 이 스킬을 부른 것이 이번 변경의 머지·배포 허락이다 (다른 PR 은 머지하지 않는다).
`$ARGUMENTS` 가 있으면 커밋·PR 제목의 요약으로 쓴다.

## 0. 준비

- `main` 위라면 멈추지 말고 작업 브랜치를 만든다 (세션이 정해 준 브랜치가 있으면 그것). `main` 으로 직접 push 하지 않는다.
- `git fetch origin main` 후 `git status`, `git diff origin/main...HEAD --stat` 로 무엇이 나가는지 본다. 관계없는 파일(스크린샷, 임시 스크립트, `_site/`)은 넣지 않는다.
- 다른 세션의 미완성 마이그레이션이 섞여 있지 않은지 본다.

## 1. 검사 (CI 와 같은 것을 먼저)

- 바뀐 패키지: `node scripts/changed-packages.mjs origin/main` → 나온 패키지마다 그 폴더에서 `npm test`, `npm run build` (느린 봇 테스트는 직접 바꾼 패키지만).
- `shared/` · 로비(`index.html`) · 카드 페이지(`cards/`) · `scripts/` 가 바뀌었으면 `bash scripts/check-shared.sh` (처음이면 `cd e2e && npm ci`).
- 마이그레이션이 있으면 `node scripts/check-migrations.mjs origin/main`. 같은 함수를 먼저 정의한 파일이 있다는 오류면 `main` 을 머지하고 그 정의 위에 다시 쓴 뒤 `node scripts/new-migration.mjs --bump`.
- 게임 규칙 숫자를 바꿨으면 그 게임 `CLAUDE.md` 대로 규칙 버전(예: `YOKAI_RULES` + `_yokai_const` 마이그레이션, 피구 `NET_V`)과 봇 기록을 함께 바꿨는지 확인.
- 게임의 첫 화면·시작 버튼이 바뀌었으면 `e2e/tests/games.ts` 의 `start` 경로도.
- 실패하면 고치고 다시. 테스트를 건너뛰거나 끄지 않는다.

## 2. 코드 리뷰

- `/code-review` 를 이 브랜치 변경에 돌리고, 나온 것 중 진짜인 것은 고친 뒤 1 의 검사를 다시 돌린다.
- 새 마이그레이션이 있으면 `migration-reviewer`, 해피코인 · 지갑 · 보상 · 미션 · 리그를 건드렸으면 `economy-reviewer` 서브에이전트(`.claude/agents/`, 읽기만 함)로도 본다.

## 3. 커밋 · push

- 커밋 메시지는 한국어, conventional 접두사 (`feat(yokai): …`, `fix(dodge): …`), 본문에 바뀐 것과 이유(주인 요청 문장)를 짧게. 세션이 정해 준 attribution 줄을 끝에 붙인다.
- `git push -u origin <브랜치>`, 네트워크 오류면 2·4·8·16초 쉬며 최대 4번.

## 4. PR

- 이 브랜치의 PR 이 이미 머지됐으면 그 PR 에 더 push 하지 말고 새 PR 을 만든다.
- `gh api repos/{owner}/{repo}/pulls -f title=… -f head=<브랜치> -f base=main -F body=@<파일>` (본문: `## 요약` · `## 확인` — 돌린 테스트·빌드·밸런스·스크린샷, 세션 attribution 줄).
- `subscribe_pr_activity` 로 PR 을 구독하고, 안전망으로 `send_later` 약 10분 뒤 확인을 하나 건다.

## 5. CI 대기

- 기다리는 동안 sleep 으로 돌지 않는다. 턴을 끝내고 `check_suite.completed` 이벤트나 예약 확인을 기다린다.
- 깨어나면 `gh api "repos/{owner}/{repo}/commits/<head_sha>/check-runs?per_page=100" --jq '.check_runs[] | "\(.name) \(.status) \(.conclusion)"'` 와 PR 의 `mergeable_state` 를 본다.
- 빨간 것이 있으면 로그를 읽고 원인을 고쳐 push (1 의 검사부터). 재실행은 한 번까지.

## 6. 머지 · 배포 확인

- 모두 success 이고 `mergeable_state` 가 `clean` 이면 `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=merge`.
- 예약 확인을 지우고(`delete_trigger`) PR 구독을 푼다.
- 배포 실행 찾기: 머지 sha 로 `gh api "repos/{owner}/{repo}/actions/workflows/deploy.yml/runs?per_page=5" --jq '.workflow_runs[] | "\(.id) \(.status) \(.conclusion) \(.head_sha)"'` 에서 **그 sha 의 실행이 나타날 때까지** 기다린 뒤 id 를 쓴다 (실행이 생기기 전에 id 를 읽으면 빈 값이 된다). 기다릴 때는 Monitor 의 until 루프나 백그라운드 실행.
- 끝나면 잡 결과: `gh api "repos/{owner}/{repo}/actions/runs/<id>/jobs?per_page=100" --jq '.jobs[] | "\(.name) \(.conclusion)"'` — `migrate` · `functions` · `deploy` · 화면 스모크 테스트가 모두 success 인지.
- 앞선 배포가 돌고 있으면 기다렸다가 진행된다 (`concurrency: pages`). 이 실행이 더 새 머지에 밀려 취소되면, 그 새 실행이 이 변경까지 배포하므로 그 결과를 본다.

## 7. 한글 보고

사용자에게는 **한글로만** 짧게:
- 무엇이 배포됐는지 (사용자가 체감할 변화 위주, 숫자 포함)
- 확인한 것 (테스트 수, 빌드, 밸런스, 화면)
- 주의할 것: 규칙 버전이 바뀌었으면 "배포 전에 연 화면에서 시작한 판은 기록되지 않으니 새로고침", 1:1 대전 버전(`NET_V`)이 바뀌었으면 "두 기기 모두 새로고침"
- 실패했으면 어느 단계에서 무엇이 실패했는지와 다음에 할 일
