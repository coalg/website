import { defineHastPlugin } from 'satteri';

const SKIP_IDS = new Set([
  'footnote-label',
  'sidenotes-fallback-label',
  'explicit-footnotes-label',
]);

function getClassList(props: Record<string, unknown> | undefined): string[] {
  const cls = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

/**
 * h2..h6 に見出しアンカーリンク（#）を末尾追加する Sätteri hast プラグイン。
 * satteriHeadingIdsPlugin() の後に実行する。
 */
export function satteriHeadingAnchors() {
  return defineHastPlugin({
    name: 'satteri-heading-anchors',
    element: {
      filter: ['h2', 'h3', 'h4', 'h5', 'h6'],
      visit(node, ctx) {
        const id = typeof node.properties?.id === 'string' ? node.properties.id : '';
        if (!id || SKIP_IDS.has(id)) return;

        const alreadyHasAnchor = (node.children ?? []).some(
          (child) =>
            child.type === 'element' && getClassList(child.properties).includes('heading-anchor')
        );
        if (alreadyHasAnchor) return;

        ctx.appendChild(node, {
          type: 'element',
          tagName: 'a',
          properties: {
            className: ['heading-anchor'],
            ariaLabel: 'この見出しへのリンク',
            href: `#${id}`,
          },
          children: [{ type: 'text', value: '#' }],
        });
      },
    },
  });
}
