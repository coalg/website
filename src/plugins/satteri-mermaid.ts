import { createHash } from 'node:crypto';
import { defineHastPlugin, htmlToHast, type HastNode } from 'satteri';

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
 * ```mermaid コードブロックをビルド時に mermaid (v13) で静的 SVG に変換する Sätteri hast プラグイン。
 * Expressive Code より前に実行する必要がある。
 */
export function satteriMermaid() {
  return defineHastPlugin({
    name: 'satteri-mermaid',
    element: {
      filter: ['pre'],
      async visit(node, ctx) {
        const code = node.children?.find(
          (c) => c.type === 'element' && c.tagName === 'code'
        );
        if (!code || code.type !== 'element') return;

        const codeData = code.data as Record<string, unknown> | undefined;
        const lang = typeof codeData?.lang === 'string' ? codeData.lang.toLowerCase() : undefined;
        const isMermaid =
          lang === 'mermaid' || getClassList(code.properties).includes('language-mermaid');
        if (!isMermaid) return;

        const source = ctx.textContent(code).replace(/\n$/, '');
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
        const renderId = `mermaid-svg-${hash}`;

        try {
          const svg = await renderMermaidSvg(renderId, source);
          const children = parseSvgToHastChildren(svg);
          if (children.length === 0) {
            throw new Error('Parsed Mermaid SVG fragment was empty');
          }

          return {
            type: 'element',
            tagName: 'figure',
            properties: {
              className: ['mermaid-diagram'],
              'data-pagefind-ignore': 'all',
            },
            children: children as never,
          };
        } catch (err) {
          console.warn(
            '[mermaid] failed to render diagram (falling back to source block):',
            err instanceof Error ? err.message : err
          );

          return {
            type: 'element',
            tagName: 'figure',
            properties: {
              className: ['mermaid-diagram', 'mermaid-error'],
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
