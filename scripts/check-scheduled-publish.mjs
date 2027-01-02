import { appendFile, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const TZ_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/i;

function parseArgs(argv) {
  const opts = {
    siteUrl: 'https://transitive.pages.dev',
    sitemapFile: undefined,
    now: new Date(),
    fallbackWindowHours: 2,
    githubOutput: process.env.GITHUB_OUTPUT,
  };

  for (const arg of argv) {
    if (arg.startsWith('--site-url=')) {
      opts.siteUrl = arg.slice('--site-url='.length);
    } else if (arg.startsWith('--sitemap-file=')) {
      opts.sitemapFile = arg.slice('--sitemap-file='.length);
    } else if (arg.startsWith('--now=')) {
      const parsed = parseJstDate(arg.slice('--now='.length));
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid --now value: ${arg}`);
      }
      opts.now = parsed;
    } else if (arg.startsWith('--fallback-window-hours=')) {
      const hours = Number(arg.slice('--fallback-window-hours='.length));
      if (!Number.isFinite(hours) || hours <= 0) {
        throw new Error(`Invalid --fallback-window-hours value: ${arg}`);
      }
      opts.fallbackWindowHours = hours;
    } else if (arg.startsWith('--github-output=')) {
      opts.githubOutput = arg.slice('--github-output='.length);
    }
  }

  opts.siteUrl = opts.siteUrl.replace(/\/+$/, '');
  return opts;
}

function normalizeScalar(raw) {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/\s+#.*$/, '').trim();
}

function parseFrontmatterFields(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return {};
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.+?)\s*$/);
    if (!kv) continue;
    fields[kv[1]] = normalizeScalar(kv[2]);
  }
  return fields;
}

function parseJstDate(raw) {
  if (!raw) return undefined;
  const val = normalizeScalar(raw);
  if (DATE_ONLY_RE.test(val)) {
    const d = new Date(`${val}T00:00:00+09:00`);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  const localMatch = val.match(LOCAL_DATETIME_RE);
  if (localMatch) {
    const [, y, m, d, hh, mm, ss = '00', ms] = localMatch;
    const frac = ms ? `.${ms.padEnd(3, '0')}` : '';
    const dt = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}${frac}+09:00`);
    return Number.isNaN(dt.getTime()) ? undefined : dt;
  }
  if (TZ_DATETIME_RE.test(val)) {
    const dt = new Date(val.replace(' ', 'T'));
    return Number.isNaN(dt.getTime()) ? undefined : dt;
  }
  const fallback = new Date(val);
  return Number.isNaN(fallback.getTime()) ? undefined : fallback;
}

function formatDateTimeJst(date) {
  const jst = new Date(date.getTime() + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} JST`;
}

async function listMarkdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listMarkdownFiles(fullPath)));
    } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function toEntryId(baseDir, filePath) {
  return path
    .relative(baseDir, filePath)
    .replace(/\\/g, '/')
    .replace(/\/index\.(md|mdx)$/i, '')
    .replace(/\.(md|mdx)$/i, '');
}

function extractLocs(xml) {
  const locs = [];
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    locs.push(match[1].trim());
  }
  return locs;
}

function normalizeUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const pathname = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
    return `${u.origin}${pathname}`;
  } catch {
    return urlStr.endsWith('/') ? urlStr : `${urlStr}/`;
  }
}

async function fetchLiveUrls(opts) {
  if (opts.sitemapFile) {
    const xml = await readFile(opts.sitemapFile, 'utf-8');
    return new Set(extractLocs(xml).map(normalizeUrl));
  }

  const indexUrl = `${opts.siteUrl}/sitemap-index.xml`;
  const indexRes = await fetch(indexUrl, { signal: AbortSignal.timeout(10_000) });
  if (!indexRes.ok) {
    throw new Error(`HTTP ${indexRes.status} for ${indexUrl}`);
  }
  const indexXml = await indexRes.text();
  const childUrls = extractLocs(indexXml);

  if (childUrls.length === 0) {
    return new Set();
  }

  const urls = new Set();
  for (const childUrl of childUrls) {
    const res = await fetch(childUrl, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${childUrl}`);
    }
    const xml = await res.text();
    for (const loc of extractLocs(xml)) {
      urls.add(normalizeUrl(loc));
    }
  }
  return urls;
}

async function loadStandaloneSeriesIds() {
  const source = await readFile(path.resolve('src/data/series.ts'), 'utf-8').catch(() => '');
  const standalone = new Set();
  const blockRe = /['"]?([A-Za-z0-9_-]+)['"]?\s*:\s*\{([^}]*)\}/g;
  for (const match of source.matchAll(blockRe)) {
    if (/\bstandalone\s*:\s*true\b/.test(match[2])) {
      standalone.add(match[1]);
    }
  }
  return standalone;
}

async function collectEntries(siteUrl) {
  const standaloneSeries = await loadStandaloneSeriesIds();
  const collections = [
    { name: 'posts', dir: path.resolve('src/content/posts') },
    { name: 'til', dir: path.resolve('src/content/til') },
    { name: 'series', dir: path.resolve('src/content/series') },
  ];

  const items = [];
  for (const col of collections) {
    const files = await listMarkdownFiles(col.dir);
    for (const filePath of files) {
      const source = await readFile(filePath, 'utf-8');
      const fm = parseFrontmatterFields(source);
      const isDraft = (fm.draft ?? 'false').toLowerCase() === 'true';
      if (isDraft) continue;

      const publishedAt = parseJstDate(fm.publishedAt);
      if (!publishedAt) {
        console.warn(`[scheduled] skipping entry with invalid publishedAt: ${filePath}`);
        continue;
      }

      const id = toEntryId(col.dir, filePath);
      let url;
      if (col.name === 'posts') {
        url = normalizeUrl(`${siteUrl}/posts/${id}/`);
      } else if (col.name === 'til') {
        url = normalizeUrl(`${siteUrl}/til/${id}/`);
      } else {
        const seriesId = fm.series;
        if (!seriesId) continue;
        if (standaloneSeries.has(seriesId)) {
          url = normalizeUrl(`${siteUrl}/series/${seriesId}/`);
        } else {
          const prefix = `${seriesId}/`;
          const slug = id.startsWith(prefix) ? id.slice(prefix.length) : id;
          url = normalizeUrl(`${siteUrl}/series/${seriesId}/${slug}/`);
        }
      }

      items.push({
        collection: col.name,
        id,
        title: fm.title ?? id,
        publishedAt,
        url,
      });
    }
  }
  return items;
}

async function writeGithubOutputs(filePath, outputs) {
  if (!filePath) return;
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`);
  await appendFile(filePath, lines.join(''), 'utf-8');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const entries = await collectEntries(opts.siteUrl);
  const nowMs = opts.now.getTime();

  const due = entries.filter((item) => item.publishedAt.getTime() <= nowMs);
  const upcoming = entries
    .filter((item) => item.publishedAt.getTime() > nowMs)
    .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());

  let missingDue = [];
  let mode = 'sitemap';
  try {
    const liveUrls = await fetchLiveUrls(opts);
    missingDue = due.filter((item) => !liveUrls.has(item.url));
  } catch (err) {
    mode = 'fallback-window';
    const windowMs = opts.fallbackWindowHours * 60 * 60 * 1000;
    console.warn(
      `[scheduled] could not fetch live sitemap (${err instanceof Error ? err.message : err}); falling back to ${opts.fallbackWindowHours}h window.`
    );
    missingDue = due.filter((item) => nowMs - item.publishedAt.getTime() <= windowMs);
  }

  const shouldDeploy = missingDue.length > 0;

  console.log(`Checked at: ${formatDateTimeJst(opts.now)} (mode: ${mode})`);
  console.log(`Non-draft entries: ${entries.length} (due: ${due.length}, upcoming: ${upcoming.length})`);
  if (upcoming.length > 0) {
    console.log(
      `Next scheduled: ${upcoming[0].collection}/${upcoming[0].id} at ${formatDateTimeJst(upcoming[0].publishedAt)}`
    );
  }
  if (missingDue.length > 0) {
    console.log(`Due but not yet live (${missingDue.length}):`);
    for (const item of missingDue) {
      console.log(`  - ${item.collection}/${item.id} (${formatDateTimeJst(item.publishedAt)}) -> ${item.url}`);
    }
  } else {
    console.log('No deploy needed.');
  }

  await writeGithubOutputs(opts.githubOutput, {
    should_deploy: shouldDeploy ? 'true' : 'false',
    due_count: String(missingDue.length),
  });
}

await main();
