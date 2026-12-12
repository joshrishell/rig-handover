import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const NORMAL = '2026-12-10';
const EMPTY = '2026-12-11';
const BAD = '2026-12-12';
const MISSING = '1999-01-01';

const normalLines = [
  { at: '2026-12-10T02:00:00+01:00', job: 'sync', status: 'ok', owner: 'ana' },
  { at: '2026-12-10T01:00:00+01:00', job: 'backup', status: 'retry', owner: 'ben', error: 'timeout' },
  { at: '2026-12-10T01:05:00+01:00', job: 'backup', status: 'ok', owner: 'ben' },
  { at: '2026-12-10T03:00:00+01:00', job: 'alerts', status: 'fail', owner: null, error: 'smtp down' },
];

let runsDir: string;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  runsDir = mkdtempSync(join(tmpdir(), 'rig-routes-'));
  writeFileSync(join(runsDir, `${NORMAL}.jsonl`), normalLines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(join(runsDir, `${EMPTY}.jsonl`), '');
  writeFileSync(
    join(runsDir, `${BAD}.jsonl`),
    [
      JSON.stringify({ at: '2026-12-12T01:00:00+01:00', job: 'sync', status: 'ok', owner: 'ana' }),
      'this is not json',
      JSON.stringify({ at: '2026-12-12T02:00:00+01:00', job: 'backup', status: 'ok', owner: 'ben' }),
    ].join('\n') + '\n',
  );
  app = createApp({
    adapter: 'shim',
    installed: 'x',
    beatEverySeconds: 60,
    runsDir,
  });
});

afterAll(() => {
  rmSync(runsDir, { recursive: true, force: true });
});

// Job names in the order the page lists them: the first <td> of each body row.
function pageJobs(html: string): string[] {
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return [...tbody.matchAll(/<tr[^>]*>\s*<td>([^<]*)<\/td>/g)].map((m) => m[1]!);
}

describe('GET /digest/:night', () => {
  it('200 for a normal night, listing its jobs', async () => {
    const res = await app.request(`/digest/${NORMAL}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`digest · ${NORMAL}`);
    expect(html).toContain('<table>');
    expect(pageJobs(html)).toHaveLength(3);
  });

  it('404 for a night with no file', async () => {
    const res = await app.request(`/digest/${MISSING}`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('no digest for this night');
  });

  it('renders "nothing ran" for an empty night', async () => {
    const res = await app.request(`/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('nothing ran');
    expect(html).not.toContain('<table>');
  });

  it('shows the bad-line note and still renders the good rows', async () => {
    const res = await app.request(`/digest/${BAD}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('1 bad line skipped');
    expect(pageJobs(html)).toEqual(['backup', 'sync']);
  });
});

describe('GET /api/digest/:night', () => {
  it('200 for a normal night, with rows', async () => {
    const res = await app.request(`/api/digest/${NORMAL}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { night: string; rows: { job: string }[]; badLines: number };
    expect(body.night).toBe(NORMAL);
    expect(body.rows).toHaveLength(3);
    expect(body.badLines).toBe(0);
  });

  it('404 for a night with no file', async () => {
    const res = await app.request(`/api/digest/${MISSING}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'no such night', night: MISSING });
  });

  it('empty night returns rows []', async () => {
    const res = await app.request(`/api/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: unknown[]; badLines: number };
    expect(body.rows).toEqual([]);
    expect(body.badLines).toBe(0);
  });

  it('bad line counted in badLines, good rows still returned', async () => {
    const res = await app.request(`/api/digest/${BAD}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { job: string }[]; badLines: number };
    expect(body.badLines).toBe(1);
    expect(body.rows.map((r) => r.job)).toEqual(['backup', 'sync']);
  });
});

describe('page and JSON agree', () => {
  it('list the same jobs in the same order for the normal night', async () => {
    const html = await (await app.request(`/digest/${NORMAL}`)).text();
    const body = (await (await app.request(`/api/digest/${NORMAL}`)).json()) as { rows: { job: string }[] };
    expect(pageJobs(html)).toEqual(body.rows.map((r) => r.job));
  });
});
