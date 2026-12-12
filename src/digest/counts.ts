import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLine } from './read.js';
import type { RunStatus } from './types.js';

export type NightCounts = Record<RunStatus, number>;

// Lines per status for one night; bad lines don't count. Zeros when the night has no file.
export function countNight(runsDir: string, night: string): NightCounts {
  const counts: NightCounts = { ok: 0, retry: 0, fail: 0 };
  const file = join(runsDir, `${night}.jsonl`);
  if (!existsSync(file)) return counts;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const text = raw.trim();
    if (text === '') continue;
    const line = parseLine(text);
    if (line) counts[line.status]++;
  }
  return counts;
}
