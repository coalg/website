import katex from 'katex';
import { defineHastPlugin, htmlToHast, type HastNode } from 'satteri';

function getClassList(props: Record<string, unknown> | undefined): string[] {
  const cls = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function sanitizeAndMarkKatex(node: HastNode): HastNode | null {
  if (node.type === 'comment') return null;
  if (node.type === 'text') return { type: 'text', value: node.value };
  if (node.type !== 'element') return null;

  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    if (key.includes(':') && key !== 'xml:space') continue;
    props[key] = Array.isArray(value) ? [...value] : value;
  }

  if (getClassList(props).includes('katex-html')) {
    props['data-pagefind-ignore'] = 'all';
  }

  const children: HastNode[] = [];
  for (const child of node.children ?? []) {
    const cleaned = sanitizeAndMarkKatex(child as HastNode);
    if (cleaned) children.push(cleaned);
  }

  return {
    type: 'element',
    tagName: node.tagName,
    properties: props as Record<string, never>,
    children: children as never,
  };
}

function renderMathToHast(tex: string, displayMode: boolean): HastNode | undefined {
  const html = katex.renderToString(tex, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
  });
  const fragment = htmlToHast(html, { fragment: true });
  if (fragment.type !== 'root') return undefined;
  for (const child of fragment.children) {
    const cleaned = sanitizeAndMarkKatex(child as HastNode);
    if (cleaned && cleaned.type === 'element') return cleaned;
  }
  return undefined;
}

/**
 * Sätteri の features.math が生成した math-display / math-inline 要素を
 * ビルド時に KaTeX の静的 HTML + MathML へ変換する hast プラグイン。
 * Expressive Code より前に実行する必要がある。
 */
export function satteriKatex() {
  return defineHastPlugin({
    name: 'satteri-katex',
    element: [
      {
        filter: ['pre'],
        visit(node, ctx) {
          const code = node.children?.find(
            (c) => c.type === 'element' && c.tagName === 'code'
          );
          if (!code || code.type !== 'element') return;
          if (!getClassList(code.properties).includes('math-display')) return;
          return renderMathToHast(ctx.textContent(code), true);
        },
      },
      {
        filter: ['code'],
        visit(node, ctx) {
          if (!getClassList(node.properties).includes('math-inline')) return;
          return renderMathToHast(ctx.textContent(node), false);
        },
      },
    ],
  });
}
