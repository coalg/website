import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineHastPlugin, htmlToHast, type HastNode } from 'satteri';

type TikzCache = Record<string, string>;
type Tex2SvgFn = (input: string, options?: Record<string, unknown>) => Promise<string>;

const CACHE_FILE = join(process.cwd(), '.cache', 'tikz.json');
const require = createRequire(import.meta.url);

let cachePromise: Promise<TikzCache> | null = null;
let tex2svgPromise: Promise<Tex2SvgFn> | null = null;
// node-tikzjax の WASM は並列実行に非対応のため、呼び出しを直列化する
let renderQueue: Promise<void> = Promise.resolve();

async function loadCache(): Promise<TikzCache> {
  if (!cachePromise) {
    cachePromise = readFile(CACHE_FILE, 'utf-8')
      .then((raw) => JSON.parse(raw) as TikzCache)
      .catch(() => ({}));
  }
  return cachePromise;
}

async function saveCache(cache: TikzCache): Promise<void> {
  try {
    await mkdir(dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[tikz] failed to save cache:', err instanceof Error ? err.message : err);
  }
}

async function loadTex2Svg(): Promise<Tex2SvgFn> {
  if (!tex2svgPromise) {
    tex2svgPromise = (async () => {
      try {
        const mod = await import('node-tikzjax');
        const candidate = (mod as { default?: unknown }).default ?? mod;
        if (typeof candidate === 'function') {
          return candidate as Tex2SvgFn;
        }
        if (
          typeof candidate === 'object' &&
          candidate !== null &&
          typeof (candidate as { default?: unknown }).default === 'function'
        ) {
          return (candidate as { default: Tex2SvgFn }).default;
        }
      } catch {
        // CJS fallback below
      }
      const cjsMod = require('node-tikzjax') as { default?: unknown };
      const fn = cjsMod.default ?? cjsMod;
      if (typeof fn !== 'function') {
        throw new Error('Could not resolve tex2svg function from node-tikzjax');
      }
      return fn as Tex2SvgFn;
    })();
  }
  return tex2svgPromise;
}

function normalizeTikzSource(raw: string): string {
  const trimmed = raw.trim();
  if (/\\begin\{document\}/.test(trimmed)) {
    return trimmed;
  }
  if (/\\begin\{(tikzpicture|tikzcd)\}/.test(trimmed)) {
    return `\\begin{document}\n${trimmed}\n\\end{document}`;
  }
  return `\\begin{document}\n\\begin{tikzpicture}\n${trimmed}\n\\end{tikzpicture}\n\\end{document}`;
}

function getClassList(props: Record<string, unknown> | undefined): string[] {
  const cls = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function sanitizeHastForMdx(node: HastNode): HastNode | null {
  if (node.type === 'comment') return null;
  if (node.type === 'text') return { type: 'text', value: node.value };
  if (node.type !== 'element') return null;

  const nextProps: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    if (key.includes(':') && key !== 'xml:space') continue;
    nextProps[key] = Array.isArray(value) ? [...value] : value;
  }

  const children: HastNode[] = [];
  for (const child of node.children ?? []) {
    const cleaned = sanitizeHastForMdx(child as HastNode);
    if (cleaned) children.push(cleaned);
  }

  return {
    type: 'element',
    tagName: node.tagName,
    properties: nextProps as Record<string, never>,
    children: children as never,
  };
}

function parseSvgToHastChildren(svg: string): HastNode[] {
  const stripped = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  const fragment = htmlToHast(stripped, { fragment: true });
  if (fragment.type !== 'root') return [];
  const children: HastNode[] = [];
  for (const child of fragment.children) {
    const cleaned = sanitizeHastForMdx(child as HastNode);
    if (cleaned) children.push(cleaned);
  }
  return children;
}

async function compileTikz(rawSource: string): Promise<string> {
  const source = normalizeTikzSource(rawSource);
  const hash = createHash('sha256').update(source).digest('hex');

  const cache = await loadCache();
  if (Object.prototype.hasOwnProperty.call(cache, hash)) {
    return cache[hash];
  }

  let result = '';
  const job = renderQueue.then(async () => {
    const tex2svg = await loadTex2Svg();
    result = await tex2svg(source, {
      embedFontCss: true,
    });
  });

  renderQueue = job.catch(() => {
    // 失敗しても後続キューを止めない
  });

  await job;

  if (!result || !/<svg[\s>]/i.test(result)) {
    throw new Error('node-tikzjax did not return an SVG element');
  }

  cache[hash] = result;
  await saveCache(cache);
  return result;
}

/**
 * ```tikz コードブロックをビルド時に node-tikzjax で静的 SVG に変換する Sätteri hast プラグイン。
 * Expressive Code より前に実行する必要がある。
 */
export function satteriTikz() {
  return defineHastPlugin({
    name: 'satteri-tikz',
    element: {
      filter: ['pre'],
      async visit(node, ctx) {
        const code = node.children?.find(
          (c) => c.type === 'element' && c.tagName === 'code'
        );
        if (!code || code.type !== 'element') return;

        const codeData = code.data as Record<string, unknown> | undefined;
        const lang = typeof codeData?.lang === 'string' ? codeData.lang.toLowerCase() : undefined;
        const isTikz =
          lang === 'tikz' || getClassList(code.properties).includes('language-tikz');
        if (!isTikz) return;

        const source = ctx.textContent(code).replace(/\n$/, '');

        try {
          const svg = await compileTikz(source);
          const children = parseSvgToHastChildren(svg);
          if (children.length === 0) {
            throw new Error('Parsed TikZ SVG fragment was empty');
          }

          return {
            type: 'element',
            tagName: 'figure',
            properties: {
              className: ['tikz-diagram'],
              'data-pagefind-ignore': 'all',
            },
            children: children as never,
          };
        } catch (err) {
          console.warn(
            '[tikz] failed to compile TikZ diagram (falling back to source block):',
            err instanceof Error ? err.message : err
          );

          return {
            type: 'element',
            tagName: 'figure',
            properties: {
              className: ['tikz-diagram', 'tikz-error'],
              'data-pagefind-ignore': 'all',
            },
            children: [
              {
                type: 'element',
                tagName: 'pre',
                properties: {},
                children: [
                  {
                    type: 'element',
                    tagName: 'code',
                    properties: {},
                    children: [{ type: 'text', value: source }],
                  },
                ],
              },
            ],
          };
        }
      },
    },
  });
}
