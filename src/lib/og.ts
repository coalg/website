import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import satori, { type Font } from 'satori';
import sharp from 'sharp';
import { loadDefaultJapaneseParser } from 'budoux';
import { SITE } from '../config';

export interface OgImageOptions {
  title: string;
  kicker?: string;
  subtitle?: string;
  date?: string;
}

const WIDTH = 1200;
const HEIGHT = 630;
const TEMPLATE_VERSION = 'v1';

const CACHE_DIR = join(process.cwd(), '.cache', 'og-images');
const FONT_CACHE_DIR = join(process.cwd(), '.cache', 'og-fonts');
const LATIN_REGULAR_PATH = join(
  process.cwd(),
  'node_modules',
  '@fontsource',
  'libertinus-sans',
  'files',
  'libertinus-sans-latin-400-normal.woff'
);
const LATIN_BOLD_PATH = join(
  process.cwd(),
  'node_modules',
  '@fontsource',
  'libertinus-sans',
  'files',
  'libertinus-sans-latin-700-normal.woff'
);

// Legacy WebKit User-Agent so Google Fonts returns TTF (satori does not support WOFF2)
const GOOGLE_FONTS_TTF_UA =
  'Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1';

const jpParser = loadDefaultJapaneseParser();
let latinFontsPromise: Promise<{ regular: Buffer; bold: Buffer }> | null = null;
const jpFontMemoryCache = new Map<string, Buffer>();

type SatoriNode = {
  type: string;
  props: Record<string, unknown>;
};

async function loadLatinFonts(): Promise<{ regular: Buffer; bold: Buffer }> {
  if (!latinFontsPromise) {
    latinFontsPromise = Promise.all([
      readFile(LATIN_REGULAR_PATH),
      readFile(LATIN_BOLD_PATH),
    ]).then(([regular, bold]) => ({ regular, bold }));
  }
  return latinFontsPromise;
}

function collectNonAsciiChars(texts: Array<string | undefined>): string {
  const chars = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const ch of text) {
      if (ch.charCodeAt(0) > 0x7f) {
        chars.add(ch);
      }
    }
  }
  return Array.from(chars).sort().join('');
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, init);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return res;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function loadJapaneseFontSubset(weight: 400 | 700, chars: string): Promise<Buffer | null> {
  if (!chars) return null;

  const hash = createHash('sha256').update(chars).digest('hex').slice(0, 16);
  const cacheKey = `${weight}-${hash}`;
  const memHit = jpFontMemoryCache.get(cacheKey);
  if (memHit) return memHit;

  const diskPath = join(FONT_CACHE_DIR, `noto-jp-${cacheKey}.ttf`);
  try {
    const cached = await readFile(diskPath);
    if (cached.length > 0) {
      jpFontMemoryCache.set(cacheKey, cached);
      return cached;
    }
  } catch {
    // cache miss
  }

  const cssUrl = `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@${weight}&text=${encodeURIComponent(chars)}`;
  const cssRes = await fetchWithRetry(cssUrl, {
    headers: { 'User-Agent': GOOGLE_FONTS_TTF_UA },
    signal: AbortSignal.timeout(15000),
  });
  const css = await cssRes.text();

  const match = css.match(/src:\s*url\((https:\/\/[^)]+)\)/);
  if (!match?.[1]) {
    throw new Error(`[og] Failed to extract Noto Sans JP (${weight}) font URL from Google Fonts CSS`);
  }

  const fontUrl = match[1];
  if (/\.woff2(\?|$)/i.test(fontUrl)) {
    throw new Error(`[og] Google Fonts returned unsupported WOFF2 format: ${fontUrl}`);
  }

  const fontRes = await fetchWithRetry(fontUrl, {
    signal: AbortSignal.timeout(15000),
  });
  const fontBuffer = Buffer.from(await fontRes.arrayBuffer());
  if (fontBuffer.length === 0) {
    throw new Error(`[og] Downloaded empty Noto Sans JP (${weight}) font buffer`);
  }

  await mkdir(FONT_CACHE_DIR, { recursive: true });
  await writeFile(diskPath, fontBuffer);
  jpFontMemoryCache.set(cacheKey, fontBuffer);
  return fontBuffer;
}

function truncateText(text: string, maxChars: number): string {
  const chars = Array.from(text.trim());
  if (chars.length <= maxChars) return text.trim();
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

function buildWrappedTokens(text: string, color: string): SatoriNode[] {
  const chunks = jpParser.parse(text);
  const tokens: SatoriNode[] = [];

  for (const chunk of chunks) {
    const parts = chunk.match(/\S+\s*|\s+/g) ?? [chunk];
    for (const part of parts) {
      tokens.push({
        type: 'span',
        props: {
          style: {
            whiteSpace: 'pre',
            color,
          },
          children: part,
        },
      });
    }
  }

  return tokens;
}

function pickTitleFontSize(title: string): number {
  const len = Array.from(title).length;
  if (len <= 24) return 56;
  if (len <= 42) return 48;
  return 42;
}

export async function renderOgImage(options: OgImageOptions): Promise<Buffer> {
  const host = new URL(SITE.url).host;
  const isDefaultCard =
    options.title === SITE.title && !options.kicker && !options.subtitle && !options.date;
  const subtitle = options.subtitle ? truncateText(options.subtitle, 80) : undefined;

  const cacheKey = createHash('sha256')
    .update(
      JSON.stringify({
        v: TEMPLATE_VERSION,
        title: options.title,
        kicker: options.kicker,
        subtitle,
        date: options.date,
        siteTitle: SITE.title,
        author: SITE.author.name,
        host,
      })
    )
    .digest('hex')
    .slice(0, 24);

  const cachedPngPath = join(CACHE_DIR, `${cacheKey}.png`);
  try {
    const cached = await readFile(cachedPngPath);
    if (cached.length > 0) return cached;
  } catch {
    // cache miss
  }

  const boldChars = collectNonAsciiChars([
    options.title,
    isDefaultCard ? undefined : SITE.title,
  ]);
  const regularChars = collectNonAsciiChars([
    options.kicker,
    subtitle,
    options.date,
    isDefaultCard ? SITE.author.name : `· ${SITE.author.name}`,
    host,
  ]);

  const [latin, jpBold, jpRegular] = await Promise.all([
    loadLatinFonts(),
    loadJapaneseFontSubset(700, boldChars),
    loadJapaneseFontSubset(400, regularChars),
  ]);

  const fonts: Font[] = [
    { name: 'Libertinus Sans', data: latin.regular, weight: 400, style: 'normal' },
    { name: 'Libertinus Sans', data: latin.bold, weight: 700, style: 'normal' },
  ];
  if (jpRegular) {
    fonts.push({ name: 'Noto Sans JP', data: jpRegular, weight: 400, style: 'normal' });
  }
  if (jpBold) {
    fonts.push({ name: 'Noto Sans JP', data: jpBold, weight: 700, style: 'normal' });
  }

  const titleFontSize = isDefaultCard ? 66 : pickTitleFontSize(options.title);

  const topChildren: SatoriNode[] = [];
  if (options.kicker) {
    topChildren.push({
      type: 'div',
      props: {
        style: {
          fontSize: 24,
          fontWeight: 400,
          color: '#5b2c82',
          display: 'flex',
          flexWrap: 'wrap',
          maxWidth: '78%',
        },
        children: options.kicker,
      },
    });
  } else {
    topChildren.push({ type: 'div', props: { children: '' } });
  }

  if (options.date) {
    topChildren.push({
      type: 'div',
      props: {
        style: {
          fontSize: 22,
          fontWeight: 400,
          color: '#57575e',
          flexShrink: 0,
        },
        children: options.date,
      },
    });
  }

  const centerChildren: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          fontSize: titleFontSize,
          fontWeight: 700,
          lineHeight: 1.4,
          color: '#1c1c1c',
          letterSpacing: '0.01em',
        },
        children: buildWrappedTokens(options.title, '#1c1c1c'),
      },
    },
  ];

  if (subtitle) {
    centerChildren.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          marginTop: 22,
          fontSize: 24,
          fontWeight: 400,
          lineHeight: 1.5,
          color: '#57575e',
        },
        children: buildWrappedTokens(subtitle, '#57575e'),
      },
    });
  }

  const bottomLeftChildren: SatoriNode[] = isDefaultCard
    ? [
        {
          type: 'div',
          props: {
            style: {
              fontSize: 24,
              fontWeight: 400,
              color: '#57575e',
            },
            children: SITE.author.name,
          },
        },
      ]
    : [
        {
          type: 'div',
          props: {
            style: {
              fontSize: 28,
              fontWeight: 700,
              color: '#1c1c1c',
              letterSpacing: '0.02em',
            },
            children: SITE.title,
          },
        },
        {
          type: 'div',
          props: {
            style: {
              fontSize: 24,
              fontWeight: 400,
              color: '#57575e',
              marginLeft: 14,
            },
            children: `· ${SITE.author.name}`,
          },
        },
      ];

  const tree: SatoriNode = {
    type: 'div',
    props: {
      style: {
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#fefefe',
        fontFamily: 'Libertinus Sans, Noto Sans JP',
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              width: '100%',
              height: '6px',
              backgroundColor: '#5b2c82',
              flexShrink: 0,
            },
          },
        },
        {
          type: 'div',
          props: {
            style: {
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '68px 84px 60px',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    minHeight: '34px',
                  },
                  children: topChildren,
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    padding: '20px 0',
                  },
                  children: centerChildren,
                },
              },
              {
                type: 'div',
                props: {
                  style: {
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    borderTop: '1.5px solid #222225',
                    paddingTop: '24px',
                  },
                  children: [
                    {
                      type: 'div',
                      props: {
                        style: {
                          display: 'flex',
                          alignItems: 'baseline',
                        },
                        children: bottomLeftChildren,
                      },
                    },
                    {
                      type: 'div',
                      props: {
                        style: {
                          fontSize: 22,
                          fontWeight: 400,
                          color: '#57575e',
                        },
                        children: host,
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  };

  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts,
  });

  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();

  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(cachedPngPath, png);

  return png;
}

export function ogImageResponse(png: Buffer): Response {
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
    },
  });
}
