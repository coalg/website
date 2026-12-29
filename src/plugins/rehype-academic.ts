import type { Root, Element, ElementContent, Properties } from 'hast';
import { visit } from 'unist-util-visit';

function getClassList(props: Properties | undefined): string[] {
  const cls: unknown = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function addClass(props: Properties, name: string): void {
  const list = getClassList(props);
  if (!list.includes(name)) {
    list.push(name);
  }
  props.className = list;
}

function isExternalHref(href: string, siteOrigin: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    return new URL(href).origin !== siteOrigin;
  } catch {
    return false;
  }
}

export interface RehypeAcademicOptions {
  siteUrl: string;
}

/**
 * 学術文書向けの rehype 変換をまとめて行う:
 * 1. title 付き単独画像を <figure> + <figcaption> へ変換
 * 2. <table> を横スクロール用ラッパー <div class="table-wrapper"> で囲む
 * 3. 外部リンクに .external-link と小さな目印（↗）を付与（同一タブで開く）
 * 4. KaTeX の二重出力（.katex-html）を Pagefind のインデックス対象から除外
 */
export function rehypeAcademic(options: RehypeAcademicOptions) {
  const siteOrigin = new URL(options.siteUrl).origin;

  return (tree: Root): void => {
    // 1. Figure + Caption
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'p' || index === undefined || !parent) return;

      const meaningful = node.children.filter(
        (child) => !(child.type === 'text' && child.value.trim() === '')
      );
      if (meaningful.length !== 1) return;

      const only = meaningful[0];
      if (only.type !== 'element' || only.tagName !== 'img') return;

      const rawTitle = only.properties?.title;
      const caption = typeof rawTitle === 'string' ? rawTitle.trim() : '';
      if (!caption) return;

      delete only.properties.title;

      const figure: Element = {
        type: 'element',
        tagName: 'figure',
        properties: { className: ['article-figure'] },
        children: [
          only,
          {
            type: 'element',
            tagName: 'figcaption',
            properties: {},
            children: [{ type: 'text', value: caption }],
          },
        ],
      };

      (parent.children as ElementContent[])[index] = figure;
    });

    // 2. Wrap tables for safe horizontal scrolling
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'table' || index === undefined || !parent) return;
      if (
        parent.type === 'element' &&
        parent.tagName === 'div' &&
        getClassList(parent.properties).includes('table-wrapper')
      ) {
        return;
      }

      const wrapper: Element = {
        type: 'element',
        tagName: 'div',
        properties: {
          className: ['table-wrapper'],
          tabIndex: 0,
        },
        children: [node],
      };

      (parent.children as ElementContent[])[index] = wrapper;
    });

    // 3. External link markers & 4. KaTeX Pagefind exclusion
    visit(tree, 'element', (node) => {
      node.properties = node.properties ?? {};
      const classes = getClassList(node.properties);

      if (classes.includes('katex-html')) {
        node.properties['data-pagefind-ignore'] = 'all';
      }

      if (node.tagName === 'a') {
        const href = typeof node.properties.href === 'string' ? node.properties.href : '';
        if (!isExternalHref(href, siteOrigin)) return;

        const marker = node.properties['data-external-link'];
        if (marker === 'card' || marker === 'embed') return;
        if (classes.includes('yt-facade-link') || classes.includes('heading-anchor')) return;
        if (node.properties['data-footnote-ref'] !== undefined || node.properties['data-footnote-backref'] !== undefined) {
          return;
        }

        addClass(node.properties, 'external-link');

        const existingRel: unknown = node.properties.rel;
        const relSet = new Set<string>(
          Array.isArray(existingRel)
            ? existingRel.map(String)
            : typeof existingRel === 'string'
              ? existingRel.split(/\s+/).filter(Boolean)
              : []
        );
        relSet.add('noopener');
        relSet.add('noreferrer');
        node.properties.rel = Array.from(relSet);

        const alreadyMarked = node.children.some(
          (child) =>
            child.type === 'element' && getClassList(child.properties).includes('external-link-icon')
        );
        if (!alreadyMarked) {
          node.children.push({
            type: 'element',
            tagName: 'span',
            properties: {
              className: ['external-link-icon'],
              ariaHidden: 'true',
            },
            children: [{ type: 'text', value: '↗' }],
          });
        }
      }
    });
  };
}
