import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('release.json: 이 저장소에 올린 edungeon 완성본과 SHA-256', () => {
  const r = JSON.parse(fs.readFileSync(new URL('../release.json', import.meta.url), 'utf8'));
  // 릴리스 파일이거나, builds 브랜치의 파일을 커밋 번호로 고정한 주소 (브랜치 이름으로 적으면 내용이 바뀔 수 있어 안 된다)
  const repo = 'SIA-TAEWAN/SIA-WORLD';
  const release = new RegExp(`^https://github\\.com/${repo}/releases/download/edungeon-web-\\d+/edungeon-web\\.tar\\.gz$`);
  const pinned = new RegExp(`^https://raw\\.githubusercontent\\.com/${repo}/[0-9a-f]{40}/edungeon-web\\.tar\\.gz$`);
  assert.ok(release.test(r.url) || pinned.test(r.url), r.url);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
});
