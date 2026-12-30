import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { defineHastPlugin, type HastNode } from 'satteri';

interface LinkCardData {
  title: string;
  description?: string;
  siteName: string;
  fetchedAt: string;
}

type LinkCardCache = Record<string, LinkCardData>;

const CACHE_FILE = join(process.cwd(), '.cache', 'link-cards.json');
const FETCH_TIMEOUT_MS = 5000;
const URL_ONLY_RE = /^https?:\/\/[^\s<>]+$/;

let cachePromise: Promise<LinkCardCache> | null = null;

async function loadCache(): Promise<LinkCardCache> {
  if (!cachePromise) {
    cachePromise = readFile(CACHE_FILE, 'utf-8')
      .then((raw) => JSON.parse(raw) as LinkCardCache)
      .catch(() => ({}));
  }
  return cachePromise;
}

async function saveCache(cache: LinkCardCache): Promise<void> {
  try {
    await mkdir(dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[link-card] failed to save cache:', err instanceof Error ? err.message : err);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(
  html: string,
  attrName: 'property' | 'name',
  attrValue: string
): string | undefined {
  const metaTags = html.match(/<meta\s+[^>]*>/gi) ?? [];
  const target = attrValue.toLowerCase();

  for (const tag of metaTags) {
    const keyMatch = tag.match(
      new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
    );
    const key = (keyMatch?.[1] ?? keyMatch?.[2] ?? keyMatch?.[3] ?? '').toLowerCase();
    if (key !== target) continue;

    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const raw = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3];
    if (raw) {
      const decoded = decodeHtmlEntities(raw);
      if (decoded) return decoded;
    }
  }
  return undefined;
}

function extractTitle(html: string): string | undefined {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return undefined;
  const decoded = decodeHtmlEntities(match[1]);
  return decoded || undefined;
}

async function fetchLinkCard(urlStr: string): Promise<LinkCardData | null> {
  const cache = await loadCache();
  if (Object.prototype.hasOwnProperty.call(cache, urlStr)) {
    return cache[urlStr] ?? null;
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }

  try {
    const response = await fetch(urlStr, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AcademicBlogLinkCard/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });

    if (!response.ok) {
      console.warn(`[link-card] HTTP ${response.status} for ${urlStr} (falling back to normal link)`);
      return null;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      console.warn(`[link-card] non-HTML content-type "${contentType}" for ${urlStr}`);
      return null;
    }

    const html = (await response.text()).slice(0, 200_000);
    const title =
      extractMetaContent(html, 'property', 'og:title') ??
      extractMetaContent(html, 'name', 'twitter:title') ??
      extractTitle(html);

    if (!title) {
      console.warn(`[link-card] no title found for ${urlStr} (falling back to normal link)`);
      return null;
    }

    const description =
      extractMetaContent(html, 'property', 'og:description') ??
      extractMetaContent(html, 'name', 'twitter:description') ??
      extractMetaContent(html, 'name', 'description');

    const siteName =
      extractMetaContent(html, 'property', 'og:site_name') ?? parsed.hostname.replace(/^www\./, '');

    const card: LinkCardData = {
      title,
      description,
      siteName,
      fetchedAt: new Date().toISOString(),
    };

    cache[urlStr] = card;
    await saveCache(cache);
    return card;
  } catch (err) {
    console.warn(
      `[link-card] failed to fetch ${urlStr} (falling back to normal link):`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

function parseStartSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return 0;
  const h = Number(match[1] ?? 0);
  const m = Number(match[2] ?? 0);
  const s = Number(match[3] ?? 0);
  return h * 3600 + m * 60 + s;
}

function parseYouTubeUrl(urlStr: string): { id: string; start: number } | null {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  let id: string | null = null;

  if (host === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (host === 'youtube.com' || host === 'm.youtube.com') {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/')) {
      id = url.pathname.split('/').filter(Boolean)[1] ?? null;
    }
  }

  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const start = parseStartSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
  return { id, start };
}

function createYoutubeFacadeNode(urlStr: string, yt: { id: string; start: number }): HastNode {
  return {
    type: 'element',
    tagName: 'div',
    properties: {
      className: ['yt-facade'],
      'data-yt-id': yt.id,
      'data-yt-start': String(yt.start),
      'data-pagefind-ignore': 'all',
    },
    children: [
      {
        type: 'element',
        tagName: 'a',
        properties: {
          href: urlStr,
          className: ['yt-facade-link'],
          rel: ['noopener', 'noreferrer'],
          'data-external-link': 'embed',
        },
        children: [
          {
            type: 'element',
            tagName: 'img',
            properties: {
              src: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`,
              alt: 'YouTube 動画サムネイル（クリックして再生）',
              className: ['yt-facade-thumb'],
              loading: 'lazy',
              decoding: 'async',
              width: '480',
              height: '360',
            },
            children: [],
          },
          {
            type: 'element',
            tagName: 'span',
            properties: {
              className: ['yt-facade-play'],
              ariaHidden: 'true',
            },
            children: [],
          },
          {
            type: 'element',
            tagName: 'span',
            properties: {
              className: ['yt-facade-label'],
            },
            children: [{ type: 'text', value: 'YouTube 動画を再生' }],
          },
        ],
      },
    ],
  };
}

function createLinkCardNode(urlStr: string, card: LinkCardData): HastNode {
  const innerChildren: HastNode[] = [
    {
      type: 'element',
      tagName: 'span',
      properties: { className: ['link-card-title'] },
      children: [{ type: 'text', value: card.title }],
    },
  ];

  if (card.description) {
    innerChildren.push({
      type: 'element',
      tagName: 'span',
      properties: { className: ['link-card-description'] },
      children: [{ type: 'text', value: card.description }],
    });
  }

  innerChildren.push({
    type: 'element',
    tagName: 'span',
    properties: { className: ['link-card-site'] },
    children: [{ type: 'text', value: card.siteName }],
  });

  return {
    type: 'element',
    tagName: 'div',
    properties: {
      className: ['link-card-wrapper'],
      'data-pagefind-ignore': 'all',
    },
    children: [
      {
        type: 'element',
        tagName: 'a',
        properties: {
          href: urlStr,
          className: ['link-card'],
          rel: ['noopener', 'noreferrer'],
          'data-external-link': 'card',
        },
        children: innerChildren as never,
      },
    ],
  };
}

/**
 * 単独行の YouTube URL を軽量ファサードに、その他の単独行 URL をリンクカードに変換する Sätteri hast プラグイン。
 */
export function satteriEmbeds() {
  return defineHastPlugin({
    name: 'satteri-embeds',
    element: {
      filter: ['p'],
      async visit(node, ctx) {
        if (ctx.parent(node)?.type !== 'root') return;

        const meaningful = (node.children ?? []).filter(
          (child) => !(child.type === 'text' && child.value.trim() === '')
        );
        if (meaningful.length !== 1) return;

        const only = meaningful[0];
        let url: string | null = null;

        if (only.type === 'text') {
          const trimmed = only.value.trim();
          if (URL_ONLY_RE.test(trimmed)) url = trimmed;
        } else if (only.type === 'element' && only.tagName === 'a') {
          const href = typeof only.properties?.href === 'string' ? only.properties.href : '';
          if (URL_ONLY_RE.test(href)) {
            const label = ctx.textContent(only).trim();
            if (label === href || label.replace(/\/$/, '') === href.replace(/\/$/, '')) {
              url = href;
            }
          }
        }

        if (!url) return;

        const yt = parseYouTubeUrl(url);
        if (yt) {
          return createYoutubeFacadeNode(url, yt);
        }

        const card = await fetchLinkCard(url);
        if (card) {
          return createLinkCardNode(url, card);
        }

        return {
          type: 'element',
          tagName: 'p',
          properties: {},
          children: [
            {
              type: 'element',
              tagName: 'a',
              properties: { href: url },
              children: [{ type: 'text', value: url }],
            },
          ],
        };
      },
    },
  });
}
