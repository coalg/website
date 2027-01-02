export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const TZ_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/i;

function normalizeRawScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/\s+#.*$/, '').trim();
}

export function isUtcMidnight(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

/**
 * Extract the raw YAML scalar text for a top-level frontmatter field.
 */
export function extractRawFrontmatterField(source: string, field: string): string | undefined {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return undefined;
  const lineRe = new RegExp(`^${field}:\\s*(.+?)\\s*$`, 'm');
  const lineMatch = match[1].match(lineRe);
  return lineMatch ? normalizeRawScalar(lineMatch[1]) : undefined;
}

/**
 * Parse a frontmatter date or datetime into a Date instant using JST (+09:00)
 * as the default timezone for date-only (YYYY-MM-DD) and naive local datetimes.
 *
 * When js-yaml parses an unquoted YAML date (`2027-01-10`) it returns a Date at
 * UTC midnight — identical to `2027-01-10T09:00:00+09:00` or `2027-01-10T00:00:00Z`.
 * Passing `rawFrontmatterValue` disambiguates the two unambiguously.
 */
export function parseJstDate(input: unknown, rawFrontmatterValue?: string): Date | undefined {
  if (typeof input === 'string') {
    const val = normalizeRawScalar(input);
    if (DATE_ONLY_RE.test(val)) {
      const parsed = new Date(`${val}T00:00:00+09:00`);
      return Number.isNaN(parsed.getTime()) ? undefined : parsed;
    }
    const localMatch = val.match(LOCAL_DATETIME_RE);
    if (localMatch) {
      const [, y, m, d, hh, mm, ss = '00', ms] = localMatch;
      const frac = ms ? `.${ms.padEnd(3, '0')}` : '';
      const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}${frac}+09:00`);
      return Number.isNaN(parsed.getTime()) ? undefined : parsed;
    }
    if (TZ_DATETIME_RE.test(val)) {
      const iso = val.replace(' ', 'T');
      const parsed = new Date(iso);
      return Number.isNaN(parsed.getTime()) ? undefined : parsed;
    }
    const fallback = new Date(val);
    return Number.isNaN(fallback.getTime()) ? undefined : fallback;
  }

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return undefined;
    if (rawFrontmatterValue !== undefined) {
      const raw = normalizeRawScalar(rawFrontmatterValue);
      if (DATE_ONLY_RE.test(raw)) {
        return new Date(input.getTime() - JST_OFFSET_MS);
      }
      return input;
    }
    if (isUtcMidnight(input)) {
      return new Date(input.getTime() - JST_OFFSET_MS);
    }
    return input;
  }

  return undefined;
}

export function isScheduled(publishedAt: Date, now: Date = new Date()): boolean {
  return publishedAt.getTime() > now.getTime();
}

export function isEntryPublished(
  data: { draft?: boolean; publishedAt: Date },
  now: Date = new Date()
): boolean {
  return !data.draft && !isScheduled(data.publishedAt, now);
}

function toJstClock(date: Date): Date {
  return new Date(date.getTime() + JST_OFFSET_MS);
}

export function getJstYear(date: Date): number {
  return toJstClock(date).getUTCFullYear();
}

export function formatDateJst(date: Date): string {
  const jst = toJstClock(date);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateTimeJst(date: Date): string {
  const jst = toJstClock(date);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} JST`;
}
