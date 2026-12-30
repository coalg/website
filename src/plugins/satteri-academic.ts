import { defineHastPlugin, type HastNode } from 'satteri';

function getClassList(props: Record<string, unknown> | undefined): string[] {
  const cls = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function isExternalHref(href: string, siteOrigin: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    return new URL(href).origin !== siteOrigin;
  } catch {
    return false;
  }
}

function cloneNodeWithoutTitle(node: HastNode): HastNode {
  if (node.type === 'text') return { type: 'text', value: node.value };
  if (node.type !== 'element') return node;

  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    if (key === 'title') continue;
    props[key] = Array.isArray(value) ? [...value] : value;
  }

  return {
    type: 'element',
    tagName: node.tagName,
    properties: props as Record<string, never>,
    children: [] as never,
  };
}

export interface SatteriAcademicOptions {
  siteUrl: string;
}

/**
 * 学術文書向けの Sätteri hast 変換:
 * 1. title 付き単独画像を <figure> + <figcaption> へ変換
 * 2. <table> を横スクロール用ラッパー <div class="table-wrapper"> で囲む
 * 3. 外部リンクに .external-link と小さな目印（↗）を付与（同一タブで開く）
 * 4. KaTeX の二重出力（.katex-html）を Pagefind のインデックス対象から除外
 */
export function satteriAcademic(options: SatteriAcademicOptions) {
  const siteOrigin = new URL(options.siteUrl).origin;

  return defineHastPlugin({
    name: 'satteri-academic',
    element: [
      {
        filter: ['p'],
        visit(node) {
          const meaningful = (node.children ?? []).filter(
            (child) => !(child.type === 'text' && child.value.trim() === '')
          );
          if (meaningful.length !== 1) return;

          const only = meaningful[0];
          if (only.type !== 'element' || only.tagName !== 'img') return;

          const rawTitle = only.properties?.title;
          const caption = typeof rawTitle === 'string' ? rawTitle.trim() : '';
          if (!caption) return;

          return {
            type: 'element',
            tagName: 'figure',
            properties: { className: ['article-figure'] },
            children: [
              cloneNodeWithoutTitle(only as HastNode) as never,
              {
                type: 'element',
                tagName: 'figcaption',
                properties: {},
                children: [{ type: 'text', value: caption }],
              },
            ],
          };
        },
      },
      {
        filter: ['table'],
        visit(node, ctx) {
          const parent = ctx.parent(node);
          if (
            parent?.type === 'element' &&
            parent.tagName === 'div' &&
            getClassList(parent.properties).includes('table-wrapper')
          ) {
            return;
          }

          ctx.wrapNode(node, {
            type: 'element',
            tagName: 'div',
            properties: {
              className: ['table-wrapper'],
              tabIndex: 0,
            },
            children: [],
          });
        },
      },
      {
        filter: ['a'],
        visit(node, ctx) {
          const props = node.properties ?? {};
          const href = typeof props.href === 'string' ? props.href : '';
          if (!isExternalHref(href, siteOrigin)) return;

          const marker = props['data-external-link'];
          if (marker === 'card' || marker === 'embed') return;

          const classes = getClassList(props);
          if (classes.includes('yt-facade-link') || classes.includes('heading-anchor')) return;
          if (
            props.dataFootnoteRef !== undefined ||
            props['data-footnote-ref'] !== undefined ||
            props.dataFootnoteBackref !== undefined ||
            props['data-footnote-backref'] !== undefined
          ) {
            return;
          }

          if (!classes.includes('external-link')) {
            ctx.setProperty(node, 'className', [...classes, 'external-link']);
          }

          const existingRel: unknown = props.rel;
          const relSet = new Set<string>(
            Array.isArray(existingRel)
              ? existingRel.map(String)
              : typeof existingRel === 'string'
                ? existingRel.split(/\s+/).filter(Boolean)
                : []
          );
          relSet.add('noopener');
          relSet.add('noreferrer');
          ctx.setProperty(node, 'rel', Array.from(relSet));

          const alreadyMarked = (node.children ?? []).some(
            (child) =>
              child.type === 'element' &&
              getClassList(child.properties).includes('external-link-icon')
          );
          if (!alreadyMarked) {
            ctx.appendChild(node, {
              type: 'element',
              tagName: 'span',
              properties: {
                className: ['external-link-icon'],
                ariaHidden: 'true',
              },
              children: [{ type: 'text', value: '↗' }],
            });
          }
        },
      },
      {
        filter: ['span'],
        visit(node, ctx) {
          if (getClassList(node.properties).includes('katex-html')) {
            ctx.setProperty(node, 'data-pagefind-ignore', 'all');
          }
        },
      },
    ],
  });
}
