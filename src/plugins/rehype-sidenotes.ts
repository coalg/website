import type { Root, Element, ElementContent, Properties } from 'hast';
import { visit } from 'unist-util-visit';

const BLOCK_TAGS = new Set(['p', 'div', 'blockquote', 'ul', 'ol', 'pre']);
const EXPLICIT_FOOTNOTE_KEY_RE = /^(?:fn[-_]?|foot[-_])/i;

interface NoteMeta {
  id: string;
  key: string;
  kind: 'sidenote' | 'footnote';
  number: number;
  label: string;
  liNode: Element;
  clonedContent: ElementContent[];
}

function getClassList(props: Properties | undefined): string[] {
  const cls: unknown = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function addClass(props: Properties, name: string): void {
  const list = getClassList(props);
  if (!list.includes(name)) list.push(name);
  props.className = list;
}

function isFootnoteSection(node: Element): boolean {
  return (
    node.tagName === 'section' &&
    node.properties !== undefined &&
    (node.properties.dataFootnotes !== undefined || node.properties['data-footnotes'] !== undefined)
  );
}

function isBackrefLink(node: ElementContent): boolean {
  if (node.type !== 'element' || node.tagName !== 'a') return false;
  return (
    node.properties?.dataFootnoteBackref !== undefined ||
    node.properties?.['data-footnote-backref'] !== undefined
  );
}

function isFootnoteRefLink(node: ElementContent): node is Element {
  if (node.type !== 'element' || node.tagName !== 'a') return false;
  return (
    node.properties?.dataFootnoteRef !== undefined ||
    node.properties?.['data-footnote-ref'] !== undefined
  );
}

function extractFootnoteKey(id: string): string {
  if (/^user-content-fn-/i.test(id)) {
    return id.replace(/^user-content-fn-/i, '');
  }
  return id.replace(/^fn-/i, '');
}

function cloneForSidenote(node: ElementContent, insideKatex = false): ElementContent | null {
  if (node.type === 'text') {
    return { type: 'text', value: node.value };
  }
  if (node.type === 'comment') {
    return null;
  }
  if (node.type !== 'element') {
    return null;
  }

  if (isBackrefLink(node)) {
    return null;
  }

  const props: Properties = { ...node.properties };
  // 重複 ID を防ぐためクローン側は id を削除する
  delete props.id;

  if (Array.isArray(props.className)) {
    props.className = [...props.className];
  }

  const isKatexRoot = getClassList(props).includes('katex');
  const nowInsideKatex = insideKatex || isKatexRoot;

  let tagName = node.tagName;
  // <p> の内側にも配置できるよう、KaTeX 内部を除きブロック要素は span.sidenote-block に変換する
  if (!nowInsideKatex && BLOCK_TAGS.has(tagName)) {
    tagName = 'span';
    addClass(props, 'sidenote-block');
  }

  const clonedChildren: ElementContent[] = [];
  for (const child of node.children) {
    const cloned = cloneForSidenote(child, nowInsideKatex);
    if (cloned) {
      clonedChildren.push(cloned);
    }
  }

  // バックリンク削除後に末尾に残った空白のみ削る
  while (clonedChildren.length > 0) {
    const last = clonedChildren[clonedChildren.length - 1];
    if (last.type === 'text' && last.value.trim() === '') {
      clonedChildren.pop();
    } else {
      break;
    }
  }

  return {
    type: 'element',
    tagName,
    properties: props,
    children: clonedChildren,
  };
}

/**
 * GFM の脚注記法を 2 種類に分けて処理する rehype プラグイン:
 * - 通常の識別子（例: [^1], [^note]）:
 *   広い画面では右余白の傍注（1, 2, ...）、狭い画面では末尾の注釈として JS なしで表示。
 * - fn- / foot- 等で始まる識別子（例: [^fn-1], [^fn-proof], [^fn1]）:
 *   画面幅にかかわらず常に記事末尾の「脚注」セクションに表示（†1, †2, ...）。
 */
export function rehypeSidenotes() {
  return (tree: Root): void => {
    const notesById = new Map<string, NoteMeta>();
    const sidenoteItems: NoteMeta[] = [];
    const explicitFootnoteItems: NoteMeta[] = [];
    const sectionReplacements: Array<{
      parent: { children: ElementContent[] };
      index: number;
    }> = [];

    // 1. 末尾の GFM 脚注セクションから項目を収集し、傍注 / 脚注 に分類
    visit(tree, 'element', (node, index, parent) => {
      if (!isFootnoteSection(node) || index === undefined || !parent) return;
      sectionReplacements.push({
        parent: parent as { children: ElementContent[] },
        index,
      });

      visit(node, 'element', (child) => {
        if (child.tagName !== 'li' || typeof child.properties?.id !== 'string') return;

        const id = child.properties.id;
        const key = extractFootnoteKey(id);
        const isExplicit = EXPLICIT_FOOTNOTE_KEY_RE.test(key);

        let clonedContent: ElementContent[] = [];
        if (!isExplicit) {
          for (const liChild of child.children) {
            const item = cloneForSidenote(liChild, false);
            if (item) clonedContent.push(item);
          }
          while (clonedContent.length > 0) {
            const last = clonedContent[clonedContent.length - 1];
            if (last.type === 'text' && last.value.trim() === '') {
              clonedContent.pop();
            } else {
              break;
            }
          }
        }

        const meta: NoteMeta = isExplicit
          ? {
              id,
              key,
              kind: 'footnote',
              number: explicitFootnoteItems.length + 1,
              label: `†${explicitFootnoteItems.length + 1}`,
              liNode: child,
              clonedContent,
            }
          : {
              id,
              key,
              kind: 'sidenote',
              number: sidenoteItems.length + 1,
              label: String(sidenoteItems.length + 1),
              liNode: child,
              clonedContent,
            };

        if (isExplicit) {
          child.properties = {
            ...child.properties,
            'data-footnote-marker': meta.label,
          };
          explicitFootnoteItems.push(meta);
        } else {
          sidenoteItems.push(meta);
        }

        notesById.set(id, meta);
      });
    });

    if (notesById.size === 0) return;

    // 2. 本文中の参照 <sup><a> のラベル更新 & 傍注クローンの挿入
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'sup' || index === undefined || !parent) return;
      if (
        parent.type === 'element' &&
        getClassList(parent.properties).includes('sidenote-anchor')
      ) {
        return;
      }

      const refLink = node.children.find(isFootnoteRefLink);
      if (!refLink) return;

      const href = typeof refLink.properties?.href === 'string' ? refLink.properties.href : '';
      const targetId = href.startsWith('#') ? href.slice(1) : '';
      const meta = notesById.get(targetId);
      if (!meta) return;

      refLink.children = [{ type: 'text', value: meta.label }];

      if (meta.kind === 'footnote') {
        node.properties = node.properties ?? {};
        addClass(node.properties, 'footnote-ref-explicit');
        return;
      }

      const clonedContent = meta.clonedContent
        .map((item) => cloneForSidenote(item, false))
        .filter((item): item is ElementContent => item !== null);

      const sidenoteEl: Element = {
        type: 'element',
        tagName: 'span',
        properties: {
          className: ['sidenote'],
          role: 'note',
          'data-pagefind-ignore': 'all',
        },
        children: [
          {
            type: 'element',
            tagName: 'span',
            properties: {
              className: ['sidenote-number'],
              ariaHidden: 'true',
            },
            children: [{ type: 'text', value: `${meta.label}. ` }],
          },
          ...clonedContent,
        ],
      };

      const anchorWrapper: Element = {
        type: 'element',
        tagName: 'span',
        properties: {
          className: ['sidenote-anchor'],
        },
        children: [node, sidenoteEl],
      };

      (parent.children as ElementContent[])[index] = anchorWrapper;
    });

    // 3. 末尾セクションを傍注フォールバック用と常設脚注用に分割して置換
    const replacementSections: Element[] = [];

    if (sidenoteItems.length > 0) {
      const headingText = explicitFootnoteItems.length > 0 ? '注釈（傍注）' : '脚注';
      replacementSections.push({
        type: 'element',
        tagName: 'section',
        properties: {
          className: ['article-footnotes', 'article-footnotes-responsive'],
          'data-footnotes': '',
          ariaLabelledBy: ['sidenotes-fallback-label'],
        },
        children: [
          {
            type: 'element',
            tagName: 'h2',
            properties: { id: 'sidenotes-fallback-label' },
            children: [{ type: 'text', value: headingText }],
          },
          {
            type: 'element',
            tagName: 'ol',
            properties: {},
            children: sidenoteItems.map((item) => item.liNode),
          },
        ],
      });
    }

    if (explicitFootnoteItems.length > 0) {
      replacementSections.push({
        type: 'element',
        tagName: 'section',
        properties: {
          className: ['article-footnotes', 'article-footnotes-always'],
          ariaLabelledBy: ['explicit-footnotes-label'],
        },
        children: [
          {
            type: 'element',
            tagName: 'h2',
            properties: { id: 'explicit-footnotes-label' },
            children: [{ type: 'text', value: '脚注' }],
          },
          {
            type: 'element',
            tagName: 'ol',
            properties: { className: ['explicit-footnote-list'] },
            children: explicitFootnoteItems.map((item) => item.liNode),
          },
        ],
      });
    }

    // 後ろから置換してインデックスずれを防ぐ
    for (let i = sectionReplacements.length - 1; i >= 0; i -= 1) {
      const { parent, index } = sectionReplacements[i];
      if (i === 0) {
        parent.children.splice(index, 1, ...replacementSections);
      } else {
        parent.children.splice(index, 1);
      }
    }
  };
}
