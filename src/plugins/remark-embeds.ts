import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Root, Paragraph, PhrasingContent, Link } from 'mdast';
import { visit } from 'unist-util-visit';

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

function extractMetaContent(html: string, attrName: 'property' | 'name', attrValue: string): string | undefined {
  const metaTags = html.match(/<meta\s+[^>]*>/gi) ?? [];
  const target = attrValue.toLowerCase();

  for (const tag of metaTags) {
    const keyMatch = tag.match(new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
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
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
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
      extractMetaContent(html, 'name', 'description');

    const siteName =
      extractMetaContent(html, 'property', 'og:site_name') ?? parsed.hostname.replace(/^www\./, '');

    const card: LinkCardData = {
      title,
      ...(description ? { description } : {}),
      siteName,
      fetchedAt: new Date().toISOString(),
    };

    cache[urlStr] = card;
    await saveCache(cache);
    return card;
  } catch (err) {
    console.warn(
      `[link-card] fetch failed for ${urlStr}: ${err instanceof Error ? err.message : String(err)} (falling back to normal link)`
    );
    return null;
  }
}

function parseStartSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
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

  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  let id: string | null = null;

  if (host === 'youtu.be') {
    const segment = url.pathname.split('/').filter(Boolean)[0];
    if (segment) id = segment;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else if (url.pathname.startsWith('/embed/') || url.pathname.startsWith('/shorts/')) {
      id = url.pathname.split('/').filter(Boolean)[1] ?? null;
    }
  }

  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const start = parseStartSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
  return { id, start };
}

function getStandaloneUrl(paragraph: Paragraph): string | null {
  const meaningful = paragraph.children.filter(
    (child) => !(child.type === 'text' && child.value.trim() === '')
  );
  if (meaningful.length !== 1) return null;

  const only: PhrasingContent = meaningful[0];

  if (only.type === 'text') {
    const trimmed = only.value.trim();
    return URL_ONLY_RE.test(trimmed) ? trimmed : null;
  }

  if (only.type === 'link' && URL_ONLY_RE.test(only.url)) {
    const textChildren = only.children.filter((c) => c.type === 'text');
    if (only.children.length === 1 && textChildren.length === 1) {
      const label = textChildren[0].value.trim();
      if (label === only.url || label.replace(/\/$/, '') === only.url.replace(/\/$/, '')) {
        return only.url;
      }
    }
  }

  return null;
}

function createYoutubeFacadeNode(urlStr: string, yt: { id: string; start: number }): Paragraph {
  return {
    type: 'paragraph',
    data: {
      hName: 'div',
      hProperties: {
        className: ['yt-facade'],
        'data-yt-id': yt.id,
        'data-yt-start': String(yt.start),
        'data-pagefind-ignore': 'all',
      },
    },
    children: [
      {
        type: 'link',
        url: urlStr,
        data: {
          hProperties: {
            className: ['yt-facade-link'],
            rel: ['noopener', 'noreferrer'],
            'data-external-link': 'embed',
          },
        },
        children: [
          {
            type: 'image',
            url: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`,
            alt: 'YouTube 動画サムネイル（クリックして再生）',
            data: {
              hProperties: {
                className: ['yt-facade-thumb'],
                loading: 'lazy',
                decoding: 'async',
                width: '480',
                height: '360',
              },
            },
          },
          {
            type: 'emphasis',
            data: {
              hName: 'span',
              hProperties: {
                className: ['yt-facade-play'],
                'aria-hidden': 'true',
              },
            },
            children: [],
          },
          {
            type: 'emphasis',
            data: {
              hName: 'span',
              hProperties: {
                className: ['yt-facade-label'],
              },
            },
            children: [{ type: 'text', value: 'YouTube 動画を再生' }],
          },
        ],
      },
    ],
  };
}

function createLinkCardNode(urlStr: string, card: LinkCardData): Paragraph {
  const innerChildren: PhrasingContent[] = [
    {
      type: 'strong',
      data: {
        hName: 'span',
        hProperties: { className: ['link-card-title'] },
      },
      children: [{ type: 'text', value: card.title }],
    },
  ];

  if (card.description) {
    innerChildren.push({
      type: 'emphasis',
      data: {
        hName: 'span',
        hProperties: { className: ['link-card-description'] },
      },
      children: [{ type: 'text', value: card.description }],
    });
  }

  innerChildren.push({
    type: 'emphasis',
    data: {
      hName: 'span',
      hProperties: { className: ['link-card-site'] },
    },
    children: [{ type: 'text', value: card.siteName }],
  });

  const linkNode: Link = {
    type: 'link',
    url: urlStr,
    data: {
      hProperties: {
        className: ['link-card'],
        rel: ['noopener', 'noreferrer'],
        'data-external-link': 'card',
      },
    },
    children: innerChildren,
  };

  return {
    type: 'paragraph',
    data: {
      hName: 'div',
      hProperties: {
        className: ['link-card-wrapper'],
        'data-pagefind-ignore': 'all',
      },
    },
    children: [linkNode],
  };
}

/**
 * 単独行の YouTube URL を軽量ファサードに、その他の単独行 URL をリンクカードに変換する remark プラグイン。
 * MD と MDX の双方で動作するよう、raw HTML ではなく mdast の data.hName / data.hProperties を使用する。
 */
export function remarkEmbeds() {
  return async (tree: Root): Promise<void> => {
    const targets: Array<{
      index: number;
      parent: { children: unknown[] };
      url: string;
    }> = [];

    visit(tree, 'paragraph', (node, index, parent) => {
      if (index === undefined || !parent) return;
      // 脚注や引用内ではなく、文書直下の単独行のみ対象とする
      if (parent.type !== 'root') return;
      const url = getStandaloneUrl(node);
      if (!url) return;
      targets.push({ index, parent: parent as { children: unknown[] }, url });
    });

    for (const target of targets) {
      const yt = parseYouTubeUrl(target.url);
      if (yt) {
        target.parent.children[target.index] = createYoutubeFacadeNode(target.url, yt);
        continue;
      }

      const card = await fetchLinkCard(target.url);
      if (card) {
        target.parent.children[target.index] = createLinkCardNode(target.url, card);
      } else {
        target.parent.children[target.index] = {
          type: 'paragraph',
          children: [
            {
              type: 'link',
              url: target.url,
              children: [{ type: 'text', value: target.url }],
            },
          ],
        } satisfies Paragraph;
      }
    }
  };
}
