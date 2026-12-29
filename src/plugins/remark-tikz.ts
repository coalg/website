import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Root, Code, Paragraph } from 'mdast';
import type { Element, ElementContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { visit } from 'unist-util-visit';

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

function sanitizeHastForMdx(node: ElementContent): ElementContent | null {
  if (node.type === 'comment') return null;
  if (node.type === 'text') return node;
  if (node.type !== 'element') return null;

  const nextProps: Element['properties'] = {};
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    // MDX の JSX コンパイルでエラーになりやすい xmlns:* 属性を除去する
    if (key.includes(':') && key !== 'xml:space') continue;
    nextProps[key] = value;
  }

  const children: ElementContent[] = [];
  for (const child of node.children ?? []) {
    const cleaned = sanitizeHastForMdx(child);
    if (cleaned) children.push(cleaned);
  }

  return {
    ...node,
    properties: nextProps,
    children,
  };
}

function parseSvgToHastChildren(svg: string): ElementContent[] {
  const stripped = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  const fragment = fromHtml(stripped, { fragment: true });
  const children: ElementContent[] = [];
  for (const child of fragment.children) {
    if (child.type === 'element' || child.type === 'text' || child.type === 'comment') {
      const cleaned = sanitizeHastForMdx(child);
      if (cleaned) children.push(cleaned);
    }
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
 * ```tikz コードブロックをビルド時に node-tikzjax で静的 SVG に変換する remark プラグイン。
 * .cache/tikz.json にキャッシュし、MD と MDX の双方で動作するよう data.hName / hChildren を使用する。
 */
export function remarkTikz() {
  return async (tree: Root): Promise<void> => {
    const targets: Array<{
      node: Code;
      index: number;
      parent: { children: unknown[] };
    }> = [];

    visit(tree, 'code', (node: Code, index, parent) => {
      if (index === undefined || !parent) return;
      if (node.lang?.toLowerCase() !== 'tikz') return;
      targets.push({
        node,
        index,
        parent: parent as { children: unknown[] },
      });
    });

    for (const target of targets) {
      try {
        const svg = await compileTikz(target.node.value);
        const hChildren = parseSvgToHastChildren(svg);
        if (hChildren.length === 0) {
          throw new Error('Parsed SVG fragment was empty');
        }

        const figureNode: Paragraph = {
          type: 'paragraph',
          data: {
            hName: 'figure',
            hProperties: {
              className: ['tikz-diagram'],
              'data-pagefind-ignore': 'all',
            },
            hChildren,
          },
          children: [],
        };

        target.parent.children[target.index] = figureNode;
      } catch (err) {
        console.warn(
          '[tikz] failed to compile TikZ diagram (falling back to source block):',
          err instanceof Error ? err.message : err
        );

        const fallbackNode: Paragraph = {
          type: 'paragraph',
          data: {
            hName: 'figure',
            hProperties: {
              className: ['tikz-diagram', 'tikz-error'],
              'data-pagefind-ignore': 'all',
            },
          },
          children: [
            {
              type: 'emphasis',
              data: {
                hName: 'pre',
                hProperties: {},
              },
              children: [{ type: 'text', value: target.node.value }],
            },
          ],
        };

        target.parent.children[target.index] = fallbackNode;
      }
    }
  };
}
