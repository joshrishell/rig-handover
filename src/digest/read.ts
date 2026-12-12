import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DigestRow, Night, ReadNight, RunLine, RunStatus } from './types.js';

const STATUSES: readonly RunStatus[] = ['ok', 'retry', 'fail'];

// Returns the line as a RunLine, or null when it is not one (bad line).
export function parseLine(text: string): RunLine | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.job !== 'string' || v.job === '') return null;
  if (typeof v.at !== 'string' || Number.isNaN(Date.parse(v.at))) return null;
  if (typeof v.status !== 'string' || !STATUSES.includes(v.status as RunStatus)) return null;
  return {
    at: v.at,
    job: v.job,
    status: v.status as RunStatus,
    owner: typeof v.owner === 'string' ? v.owner : null,
    ...(typeof v.error === 'string' ? { error: v.error } : {}),
  };
}

function toRow(job: string, lines: RunLine[]): DigestRow {
  // Order by time; `at` carries offsets, so compare instants, not strings.
  const sorted = [...lines].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const lastWithError = [...sorted].reverse().find((l) => l.error !== undefined);
  return {
    job,
    owner: last.owner,
    runs: lines.length,
    retries: lines.filter((l) => l.status === 'retry').length,
    lastStatus: last.status,
    lastError: lastWithError?.error ?? null,
    firstAt: first.at,
    lastAt: last.at,
  };
}

export const readNight: ReadNight = (runsDir, night) => {
  const file = join(runsDir, `${night}.jsonl`);
  if (!existsSync(file)) return null;

  const byJob = new Map<string, RunLine[]>();
  let badLines = 0;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const text = raw.trim();
    if (text === '') continue;
    const line = parseLine(text);
    if (!line) {
      badLines++;
      continue;
    }
    const list = byJob.get(line.job);
    if (list) list.push(line);
    else byJob.set(line.job, [line]);
  }

  const rows = [...byJob.entries()]
    .map(([job, lines]) => toRow(job, lines))
    .sort((a, b) => a.job.localeCompare(b.job));
  const result: Night = { night, rows, badLines };
  return result;
};
