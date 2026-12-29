import { createHash } from 'node:crypto';
import type { Root, Code, Paragraph } from 'mdast';
import type { Element, ElementContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { visit } from 'unist-util-visit';

type MermaidApi = (typeof import('mermaid'))['default'];

let mermaidPromise: Promise<MermaidApi> | null = null;
// mermaid の render 呼び出しを直列化して競合を防ぐ
let renderQueue: Promise<void> = Promise.resolve();

async function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = (async () => {
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: {
          background: '#fefefe',
          primaryColor: '#f5effa',
          primaryTextColor: '#1c1c1c',
          nodeTextColor: '#1c1c1c',
          textColor: '#1c1c1c',
          primaryBorderColor: '#5b2c82',
          lineColor: '#57575e',
          secondaryColor: '#f7f7f8',
          tertiaryColor: '#fefefe',
          fontFamily: "'Libertinus Sans', 'Noto Sans JP', sans-serif",
          fontSize: '15px',
        },
        flowchart: { useMaxWidth: false },
        sequence: { useMaxWidth: false },
        class: { useMaxWidth: false },
        state: { useMaxWidth: false },
        er: { useMaxWidth: false },
        gantt: { useMaxWidth: false },
      });
      return mermaid;
    })();
  }
  return mermaidPromise;
}

function sanitizeHastForMdx(node: ElementContent): ElementContent | null {
  if (node.type === 'comment') return null;
  if (node.type === 'text') return node;
  if (node.type !== 'element') return null;

  const nextProps: Element['properties'] = {};
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    // MDX の JSX コンパイルでエラーになりやすい xml:space 以外のコロン付き属性を除去する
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

async function renderMermaidSvg(id: string, source: string): Promise<string> {
  let svg = '';
  const job = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    const result = await mermaid.render(id, source);
    svg = result.svg;
  });

  renderQueue = job.catch(() => {
    // 失敗しても後続キューを止めない
  });

  await job;

  if (!svg || !/<svg[\s>]/i.test(svg)) {
    throw new Error('mermaid.render did not return an SVG element');
  }

  return svg;
}

/**
 * ```mermaid コードブロックをビルド時に mermaid (v13) で静的 SVG に変換する remark プラグイン。
 * MD と MDX の双方で動作するよう data.hName / hChildren を使用する。
 */
export function remarkMermaid() {
  return async (tree: Root): Promise<void> => {
    const targets: Array<{
      node: Code;
      index: number;
      parent: { children: unknown[] };
    }> = [];

    visit(tree, 'code', (node: Code, index, parent) => {
      if (index === undefined || !parent) return;
      if (node.lang?.toLowerCase() !== 'mermaid') return;
      targets.push({
        node,
        index,
        parent: parent as { children: unknown[] },
      });
    });

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      const hash = createHash('sha256').update(target.node.value).digest('hex').slice(0, 10);
      const id = `mermaid-${hash}-${i}`;

      try {
        const svg = await renderMermaidSvg(id, target.node.value);
        const hChildren = parseSvgToHastChildren(svg);
        if (hChildren.length === 0) {
          throw new Error('Parsed Mermaid SVG fragment was empty');
        }

        const figureNode: Paragraph = {
          type: 'paragraph',
          data: {
            hName: 'figure',
            hProperties: {
              className: ['mermaid-diagram'],
              'data-pagefind-ignore': 'all',
            },
            hChildren,
          },
          children: [],
        };

        target.parent.children[target.index] = figureNode;
      } catch (err) {
        console.warn(
          '[mermaid] failed to render diagram (falling back to source block):',
          err instanceof Error ? err.message : err
        );

        const fallbackNode: Paragraph = {
          type: 'paragraph',
          data: {
            hName: 'figure',
            hProperties: {
              className: ['mermaid-diagram', 'mermaid-error'],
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
