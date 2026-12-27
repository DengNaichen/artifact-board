import type { ActionCardData, ActionItem } from '../../../src/shared/board.ts';

export interface TimelineTick {
  label: string;
  isToday?: boolean;
}

export interface TimelineEntry {
  kind: 'bar' | 'unscheduled';
  leftPct?: number;
  widthPct?: number;
}

export interface DerivedTimeline {
  mode: 'explicit' | 'dates' | 'stages';
  ticks: TimelineTick[];
  todayPct: number | null;
  entries: Record<string, TimelineEntry>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcDay(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

interface ParsedDateToken {
  year: number | null;
  month: number;
  day: number;
}

function extractDateTokens(raw: string): ParsedDateToken[] {
  const tokens: ParsedDateToken[] = [];
  // Match YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD first, then standalone MM/DD or MM-DD
  const pattern = /(?<![0-9A-Za-z])(?:(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/](\d{1,2}))(?![0-9A-Za-z:])/g;
  for (const match of raw.matchAll(pattern)) {
    if (match[1]) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (toUtcDay(year, month, day) !== null) tokens.push({ year, month, day });
    } else if (match[4]) {
      const month = Number(match[4]);
      const day = Number(match[5]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        tokens.push({ year: null, month, day });
      }
    }
  }
  return tokens;
}

function formatTickDate(ms: number, longSpan: boolean): string {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).slice(-2);
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return longSpan ? `${y}/${m}` : `${m}/${day}`;
}

function deriveExplicitTimeline(card: ActionCardData): DerivedTimeline | null {
  const timeScale = card.timeScale ?? [];
  const totalCols = timeScale.length;
  if (totalCols === 0) return null;

  const hasAny = card.items.some(
    (it) => typeof it.start === 'number' && typeof it.end === 'number' && it.start >= 1 && it.end >= it.start && it.end <= totalCols,
  );
  if (!hasAny) return null;

  const todayIdx = card.todayMarker ? timeScale.indexOf(card.todayMarker) : -1;
  const entries: Record<string, TimelineEntry> = {};

  for (const item of card.items) {
    const ok = typeof item.start === 'number' && typeof item.end === 'number' && item.start >= 1 && item.end >= item.start && item.end <= totalCols;
    if (!ok) {
      entries[item.id] = { kind: 'unscheduled' };
      continue;
    }
    const leftPct = Math.max(0, Math.min(95, ((item.start! - 1) / totalCols) * 100));
    const widthPct = Math.max(4, Math.min(100 - leftPct, (Math.max(0.5, item.end! - item.start! + 1) / totalCols) * 100));
    entries[item.id] = { kind: 'bar', leftPct, widthPct };
  }

  return {
    mode: 'explicit',
    ticks: timeScale.map((label) => ({ label, isToday: label === card.todayMarker })),
    todayPct: todayIdx >= 0 ? ((todayIdx + 0.5) / totalCols) * 100 : null,
    entries,
  };
}

function deriveDateTimeline(card: ActionCardData, now: Date): DerivedTimeline | null {
  const rawByItem = new Map<string, ParsedDateToken[]>();
  const explicitYears: number[] = [];

  for (const item of card.items) {
    const sources = [item.period, item.dueDate].filter(Boolean) as string[];
    let found: ParsedDateToken[] = [];
    for (const src of sources) {
      const tokens = extractDateTokens(src);
      if (tokens.length > 0) {
        found = tokens;
        break;
      }
    }
    if (found.length > 0) {
      rawByItem.set(item.id, found);
      for (const tok of found) {
        if (tok.year !== null) explicitYears.push(tok.year);
      }
    }
  }

  if (rawByItem.size === 0) return null;

  const refYear = explicitYears.length > 0 ? Math.min(...explicitYears) : now.getFullYear();
  const hasLateMonths = Array.from(rawByItem.values()).flat().some((t) => t.year === null && t.month >= 10);
  const hasEarlyMonths = Array.from(rawByItem.values()).flat().some((t) => t.year === null && t.month <= 3);
  const yearWrap = hasLateMonths && hasEarlyMonths;

  const parsedRanges = new Map<string, { start: number; end: number }>();
  let minDay = Infinity;
  let maxDay = -Infinity;

  for (const [id, tokens] of rawByItem.entries()) {
    const resolved = tokens
      .map((t) => {
        const y = t.year ?? (yearWrap && t.month <= 3 ? refYear + 1 : refYear);
        return toUtcDay(y, t.month, t.day);
      })
      .filter((v): v is number => v !== null);
    if (!resolved.length) continue;
    const start = Math.min(...resolved);
    const end = Math.max(...resolved);
    parsedRanges.set(id, { start, end });
    if (start < minDay) minDay = start;
    if (end > maxDay) maxDay = end;
  }

  if (!parsedRanges.size) return null;

  const todayDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const todayNear = todayDay >= minDay - 14 * DAY_MS && todayDay <= maxDay + 14 * DAY_MS;

  let winStart = todayNear ? Math.min(minDay, todayDay) : minDay;
  let winEnd = todayNear ? Math.max(maxDay, todayDay) : maxDay;

  if (winStart === winEnd) {
    winStart -= 2 * DAY_MS;
    winEnd += 2 * DAY_MS;
  } else if (winEnd - winStart < 3 * DAY_MS) {
    winStart -= DAY_MS;
    winEnd += DAY_MS;
  }

  const spanDays = Math.max(1, Math.round((winEnd - winStart) / DAY_MS));
  const tickCount = spanDays <= 5 ? spanDays + 1 : Math.min(6, Math.max(5, Math.ceil(spanDays / 4) + 1));
  const longSpan = spanDays > 120;

  const toPct = (ms: number): number => {
    const ratio = (ms - winStart) / (winEnd - winStart);
    return (0.5 / tickCount + ratio * ((tickCount - 1) / tickCount)) * 100;
  };

  const ticks: TimelineTick[] = [];
  for (let i = 0; i < tickCount; i += 1) {
    const ms = Math.round((winStart + (winEnd - winStart) * (i / (tickCount - 1))) / DAY_MS) * DAY_MS;
    ticks.push({
      label: formatTickDate(ms, longSpan),
      isToday: todayNear && ms === todayDay,
    });
  }

  const todayPct = todayNear ? toPct(todayDay) : null;
  const entries: Record<string, TimelineEntry> = {};

  for (const item of card.items) {
    const range = parsedRanges.get(item.id);
    if (!range) {
      entries[item.id] = { kind: 'unscheduled' };
      continue;
    }
    if (range.end > range.start) {
      const leftPct = toPct(range.start);
      const rightPct = toPct(range.end);
      entries[item.id] = { kind: 'bar', leftPct, widthPct: Math.max(4, rightPct - leftPct) };
    } else {
      const duePct = toPct(range.end);
      if (todayPct !== null) {
        const minW = 6;
        let leftPct = Math.min(todayPct, duePct);
        let widthPct = Math.abs(duePct - todayPct);
        if (widthPct < minW) {
          leftPct = Math.max(0, Math.min(100 - minW, duePct - minW));
          widthPct = minW;
        }
        entries[item.id] = { kind: 'bar', leftPct, widthPct };
      } else {
        const widthPct = 10;
        const leftPct = Math.max(0, Math.min(100 - widthPct, duePct - widthPct));
        entries[item.id] = { kind: 'bar', leftPct, widthPct };
      }
    }
  }

  return { mode: 'dates', ticks, todayPct, entries };
}

function stageLabelOf(item: ActionItem): string | null {
  const raw = (item.period || item.dueDate || '').trim();
  if (!raw || raw.length > 14) return null;
  return raw;
}

function deriveStageTimeline(card: ActionCardData): DerivedTimeline | null {
  const stages: string[] = [];
  const itemStage = new Map<string, number>();

  for (const item of card.items) {
    const label = stageLabelOf(item);
    if (!label) continue;
    let idx = stages.indexOf(label);
    if (idx === -1) {
      idx = stages.length;
      stages.push(label);
    }
    itemStage.set(item.id, idx);
  }

  if (stages.length < 2 || stages.length > 8 || itemStage.size < 2) return null;

  const totalCols = stages.length;
  const inset = Math.min(2, 100 / totalCols / 8);
  const entries: Record<string, TimelineEntry> = {};

  for (const item of card.items) {
    const idx = itemStage.get(item.id);
    if (idx === undefined) {
      entries[item.id] = { kind: 'unscheduled' };
      continue;
    }
    const leftPct = (idx / totalCols) * 100 + inset;
    const widthPct = Math.max(4, (1 / totalCols) * 100 - inset * 2);
    entries[item.id] = { kind: 'bar', leftPct, widthPct };
  }

  return {
    mode: 'stages',
    ticks: stages.map((label) => ({ label })),
    todayPct: null,
    entries,
  };
}

export function deriveActionTimeline(card: ActionCardData, now = new Date()): DerivedTimeline | null {
  if (!card.items.length) return null;
  return deriveExplicitTimeline(card) ?? deriveDateTimeline(card, now) ?? deriveStageTimeline(card);
}
