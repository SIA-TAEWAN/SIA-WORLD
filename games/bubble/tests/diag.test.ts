import { describe, expect, it } from 'vitest';
import { DiagRecorder, deviceLabel, type DiagBatch, type DiagResult } from '../src/net/diag.ts';
import { candType } from '../src/net/p2p.ts';

function setup(opts: { result?: () => DiagResult | Promise<DiagResult>; maxEvents?: number; maxBatchBytes?: number } = {}) {
  let now = 1_000_000;
  const sent: { b: DiagBatch; beacon: boolean }[] = [];
  const r = new DiagRecorder();
  r.configure({
    version: 'test123', now: () => now, listen: false, setTimer: () => 0, clearTimer: () => {},
    maxEvents: opts.maxEvents, maxBatchBytes: opts.maxBatchBytes,
    upload: async (b, beacon) => { sent.push({ b: structuredClone(b), beacon }); return opts.result ? opts.result() : 'ok'; },
  } as Parameters<DiagRecorder['configure']>[0]);
  return { r, sent, tick: (ms: number) => { now += ms; } };
}
const flushMicro = () => new Promise((res) => setTimeout(res, 0));

describe('진단 기록기', () => {
  it('켜기 전 · 세션 없을 때는 아무것도 적지 않는다', async () => {
    const r = new DiagRecorder();
    r.ev('x');
    r.begin('room1');
    expect(r.events.length).toBe(0);
    const { r: r2 } = setup();
    r2.ev('x');
    r2.count('a');
    expect(r2.events.length).toBe(0);
    expect(await r2.flush('x')).toBe('skip');
  });

  it('사건은 [시작 뒤 ms, 종류, 값] · 역할과 판 id 가 묶음에 들어간다', async () => {
    const { r, sent, tick } = setup();
    r.begin('abc123');
    tick(250);
    r.setRole('host', 'run-1');
    r.ev('ch', { s: 'SUBSCRIBED' });
    expect(r.events.at(-1)).toEqual([250, 'ch', { s: 'SUBSCRIBED' }]);
    await r.flush('test');
    expect(sent.length).toBe(1);
    const b = sent[0].b;
    expect(b.room).toBe('abc123');
    expect(b.role).toBe('host');
    expect(b.run).toBe('run-1');
    expect(b.ver).toBe('test123');
    expect(b.s.startsWith('abc123-')).toBe(true);
    expect(b.ev.map((e) => e[1])).toEqual(['begin', 'role', 'ch']);
    expect(r.pending).toBe(0);
  });

  it('링 버퍼: 한도를 넘으면 오래된 것부터 버리고 버린 수를 센다', async () => {
    const { r, sent } = setup({ maxEvents: 50 });
    r.begin('ring01');
    for (let i = 0; i < 120; i++) r.ev('e', i);
    expect(r.events.length).toBe(50);
    expect(r.dropped).toBe(71); // begin + 70
    await r.flush('x');
    expect(sent[0].b.ev.length).toBe(50);
    expect(sent[0].b.dropped).toBe(71);
    expect(sent[0].b.ev[0][2]).toBe(70);
    // 올린 뒤에 밀려난 것은 버린 수에 들어가지 않는다
    for (let i = 0; i < 60; i++) r.ev('f', i);
    expect(r.dropped).toBe(71 + 10);
  });

  it('묶음 크기 한도: 나눠서 올리고, 한 사건이 너무 크면 잘라 둔다', async () => {
    const { r, sent } = setup({ maxBatchBytes: 2000 });
    r.begin('size01');
    for (let i = 0; i < 100; i++) r.ev('msg', { i, pad: 'x'.repeat(40) });
    r.ev('huge', { s: 'y'.repeat(5000) });
    await r.flush('lost');
    expect(sent.length).toBeGreaterThan(3);
    for (const { b } of sent) expect(JSON.stringify(b.ev).length).toBeLessThanOrEqual(2000);
    const all = sent.flatMap((x) => x.b.ev);
    expect(all.length).toBe(102);
    const huge = all.find((e) => e[1] === 'huge')!;
    expect(JSON.stringify(huge[2]).length).toBeLessThan(1100);
    expect(sent.map((x) => x.b.part)).toEqual(sent.map((_, i) => i));
  });

  it('20초 박자(tick)는 한 묶음만, 너무 잦으면 건너뛴다', async () => {
    const { r, sent, tick } = setup({ maxBatchBytes: 1000 });
    r.begin('tick01');
    for (let i = 0; i < 100; i++) r.ev('m', { i, pad: 'x'.repeat(30) });
    tick(5000);
    await r.flush('tick');
    expect(sent.length).toBe(1);
    expect(await r.flush('tick')).toBe('skip');
  });

  it('올리기 실패 · 예외는 삼키고, 다음에 같은 사건을 다시 올린다', async () => {
    let mode: 'fail' | 'throw' | 'ok' = 'fail';
    const { r, sent } = setup({ result: () => { if (mode === 'throw') throw new Error('net'); return mode; } });
    r.begin('fail01');
    r.ev('a');
    expect(await r.flush('x')).toBe('fail');
    mode = 'throw';
    expect(await r.flush('x')).toBe('fail');
    mode = 'ok';
    r.ev('b');
    expect(await r.flush('x')).toBe('ok');
    expect(sent.at(-1)!.b.ev.map((e) => e[1])).toEqual(['begin', 'a', 'b']);
    expect(r.stats).toEqual({ ok: 1, fail: 2, off: 0 });
  });

  it('서버가 off 면 그 세션은 그만 적는다', async () => {
    const { r, sent } = setup({ result: () => 'off' });
    r.begin('off001');
    expect(await r.flush('x')).toBe('off');
    expect(r.active).toBe(false);
    r.ev('a');
    expect(await r.flush('x')).toBe('skip');
    expect(sent.length).toBe(1);
  });

  it('beacon(페이지 닫힘)은 답을 기다리지 않고 보낸 것으로 친다', async () => {
    const { r, sent } = setup({ result: () => new Promise<DiagResult>(() => {}) });
    r.begin('bcn001');
    r.ev('a');
    void r.flush('pagehide', true);
    expect(r.pending).toBe(0);
    expect(sent[0].beacon).toBe(true);
  });

  it('요약: probe 값 · 센 것 · 최댓값이 2초마다 st 사건 하나로', () => {
    const { r } = setup();
    r.begin('sum001');
    r.setProbe('room', () => ({ n: 2 }));
    r.setProbe('bad', () => { throw new Error('boom'); });
    r.count('o.d.in', 50);
    r.count('o.d.in', 52);
    r.peak('rtt', 30);
    r.peak('rtt', 80);
    r.peak('rtt', 40);
    r.summary();
    const st = r.events.at(-1)!;
    expect(st[1]).toBe('st');
    expect(st[2]).toMatchObject({ n: 2, m: { 'o.d.in': [2, 102] }, pk: { rtt: 80 }, badErr: 'boom' });
    r.summary();
    expect(r.events.at(-1)![2]).toEqual({ n: 2, badErr: 'boom' });
  });

  it('end: 남은 것을 모두 fin 으로 올리고 세션을 바로 비운다 (새 방과 섞이지 않음)', async () => {
    const { r, sent } = setup({ maxBatchBytes: 1500 });
    r.begin('end001');
    for (let i = 0; i < 60; i++) r.ev('m', { i, pad: 'x'.repeat(30) });
    r.end('leave');
    expect(r.session).toBe(null);
    r.begin('next01');
    r.ev('other');
    await flushMicro();
    await flushMicro();
    const mine = sent.filter((x) => x.b.room === 'end001').sort((a, b) => a.b.part - b.b.part);
    // 끊김에 가까운 마지막 묶음부터 보낸다
    expect(sent[0].b.fin).toBe(true);
    expect(mine.length).toBeGreaterThan(1);
    expect(mine.at(-1)!.b.fin).toBe(true);
    expect(mine.slice(0, -1).every((x) => !x.b.fin)).toBe(true);
    const all = mine.flatMap((x) => x.b.ev);
    expect(all.at(-1)![1]).toBe('end');
    expect(all.some((e) => e[1] === 'other')).toBe(false);
  });

  it('기기 이름 · ICE 후보 종류', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toMatch(/^iPhone Safari/);
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36')).toMatch(/^Android Samsung/);
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toMatch(/^Android Chrome/);
    expect(candType('candidate:1 1 udp 2122260223 1a2b.local 54321 typ host generation 0')).toBe('host.m');
    expect(candType('candidate:2 1 udp 1686052607 1.2.3.4 54321 typ srflx raddr 0.0.0.0 rport 0')).toBe('srflx');
    expect(candType('candidate:3 1 tcp 1518280447 10.0.0.2 9 typ host tcptype active')).toBe('host.tcp');
    expect(candType(undefined)).toBe('?');
  });

  it('보내는 중인 사건은 end · beacon 이 다시 보내지 않는다 · 실패하면 다음 올리기가 다시 보낸다', async () => {
    let release: (r: DiagResult) => void = () => {};
    let calls = 0;
    const { r, sent } = setup({ result: () => (++calls === 1 ? new Promise<DiagResult>((res) => { release = res; }) : 'ok') });
    r.begin('dup001');
    r.ev('a');
    const p = r.flush('lost');
    r.ev('b');
    void r.flush('hidden', true);
    expect(sent[1].b.ev.map((e) => e[1])).toEqual(['b']);
    release('fail');
    await p;
    r.ev('c');
    await r.flush('x');
    expect(sent[2].b.ev.map((e) => e[1])).toEqual(['begin', 'a', 'c']);
  });

  it('end: 밀린 것이 너무 많으면 새 사건을 남기고 오래된 것을 버린다', async () => {
    const { r, sent } = setup({ maxBatchBytes: 1000 });
    r.begin('trim01');
    for (let i = 0; i < 400; i++) r.ev('m', { i, pad: 'x'.repeat(30) });
    r.end('leave');
    await new Promise((res) => setTimeout(res, 30));
    const all = sent.flatMap((x) => x.b.ev);
    expect(all.at(-1)?.[1] === 'end' || all.some((e) => e[1] === 'end')).toBe(true);
    expect(all.some((e) => (e[2] as { i?: number })?.i === 399)).toBe(true);
    expect(all.some((e) => (e[2] as { i?: number })?.i === 0)).toBe(false);
    expect(sent.length).toBeLessThanOrEqual(8);
    expect(sent[0].b.dropped).toBeGreaterThan(300);
  });
});
