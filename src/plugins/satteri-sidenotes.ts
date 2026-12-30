import { defineHastPlugin, type HastNode } from 'satteri';

const BLOCK_TAGS = new Set(['p', 'div', 'blockquote', 'ul', 'ol', 'pre']);
const EXPLICIT_FOOTNOTE_KEY_RE = /^(?:fn[-_]?|foot[-_])/i;

interface NoteMeta {
  id: string;
  key: string;
  kind: 'sidenote' | 'footnote';
  number: number;
  label: string;
  liNode: HastNode;
  clonedContent: HastNode[];
}

function getClassList(props: Record<string, unknown> | undefined): string[] {
  const cls = props?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function isFootnoteSection(node: HastNode): boolean {
  return (
    node.type === 'element' &&
    node.tagName === 'section' &&
    node.properties !== undefined &&
    (node.properties.dataFootnotes !== undefined ||
      node.properties['data-footnotes'] !== undefined)
  );
}

function isBackrefLink(node: HastNode): boolean {
  if (node.type !== 'element' || node.tagName !== 'a') return false;
  return (
    node.properties?.dataFootnoteBackref !== undefined ||
    node.properties?.['data-footnote-backref'] !== undefined
  );
}

function isFootnoteRefLink(node: HastNode): boolean {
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

function cloneProps(props: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props ?? {})) {
    out[key] = Array.isArray(value) ? [...value] : value;
  }
  return out;
}

function cloneElementRaw(node: HastNode): HastNode | null {
  if (node.type === 'text') return { type: 'text', value: node.value };
  if (node.type === 'comment') return null;
  if (node.type !== 'element') return null;

  const children: HastNode[] = [];
  for (const child of node.children ?? []) {
    const cloned = cloneElementRaw(child as HastNode);
    if (cloned) children.push(cloned);
  }

  return {
    type: 'element',
    tagName: node.tagName,
    properties: cloneProps(node.properties) as Record<string, never>,
    children: children as never,
  };
}

function cloneForSidenote(node: HastNode, insideKatex = false): HastNode | null {
  if (node.type === 'text') {
    return { type: 'text', value: node.value };
  }
  if (node.type === 'comment' || node.type !== 'element') {
    return null;
  }
  if (isBackrefLink(node)) {
    return null;
  }

  const props = cloneProps(node.properties);
  delete props.id;

  const classes = getClassList(props);
  const nowInsideKatex = insideKatex || classes.includes('katex');

  let tagName = node.tagName;
  if (!nowInsideKatex && BLOCK_TAGS.has(tagName)) {
    tagName = 'span';
    if (!classes.includes('sidenote-block')) {
      props.className = [...classes, 'sidenote-block'];
    }
  }

  const clonedChildren: HastNode[] = [];
  for (const child of node.children ?? []) {
    const cloned = cloneForSidenote(child as HastNode, nowInsideKatex);
    if (cloned) clonedChildren.push(cloned);
  }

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
    properties: props as Record<string, never>,
    children: clonedChildren as never,
  };
}

function trimTrailingWhitespace(nodes: HastNode[]): void {
  while (nodes.length > 0) {
    const last = nodes[nodes.length - 1];
    if (last.type === 'text' && last.value.trim() === '') {
      nodes.pop();
    } else {
      break;
    }
  }
}

function collectFootnoteLis(node: HastNode, out: HastNode[]): void {
  if (node.type === 'element' && node.tagName === 'li' && typeof node.properties?.id === 'string') {
    out.push(node);
    return;
  }
  if (node.type === 'element' && Array.isArray(node.children)) {
    for (const child of node.children) {
      collectFootnoteLis(child as HastNode, out);
    }
  }
}

function findFootnoteSections(node: HastNode, out: HastNode[]): void {
  if (isFootnoteSection(node)) {
    out.push(node);
    return;
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      findFootnoteSections(child as HastNode, out);
    }
  }
}

function findFootnoteSups(node: HastNode, parent: HastNode | undefined, out: HastNode[]): void {
  if (node.type === 'element' && node.tagName === 'sup') {
    const inAnchor =
      parent?.type === 'element' &&
      getClassList(parent.properties).includes('sidenote-anchor');
    const hasRef = (node.children ?? []).some((c) => isFootnoteRefLink(c as HastNode));
    if (!inAnchor && hasRef) {
      out.push(node);
      return;
    }
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      findFootnoteSups(child as HastNode, node, out);
    }
  }
}

/**
 * GFM の脚注記法を 2 種類に分割する Sätteri hast プラグイン:
 * - 通常の識別子（例: [^1]）: 広い画面で右余白の傍注、狭い画面で末尾の注釈（JS 不要）
 * - fn- / foot- 始まり（例: [^fn-1]）: 画面幅にかかわらず常に記事末尾の「脚注」（†1, †2, ...）
 */
export function satteriSidenotes() {
  return defineHastPlugin({
    name: 'satteri-sidenotes',
    after(root, ctx) {
      const sections: HastNode[] = [];
      findFootnoteSections(root as HastNode, sections);
      if (sections.length === 0) return;

      const notesById = new Map<string, NoteMeta>();
      const sidenoteItems: NoteMeta[] = [];
      const explicitFootnoteItems: NoteMeta[] = [];

      for (const section of sections) {
        const lis: HastNode[] = [];
        collectFootnoteLis(section, lis);

        for (const li of lis) {
          if (li.type !== 'element' || typeof li.properties?.id !== 'string') continue;

          const id = li.properties.id;
          const key = extractFootnoteKey(id);
          const isExplicit = EXPLICIT_FOOTNOTE_KEY_RE.test(key);

          const clonedLi = cloneElementRaw(li);
          if (!clonedLi || clonedLi.type !== 'element') continue;

          const clonedContent: HastNode[] = [];
          if (!isExplicit) {
            for (const liChild of li.children ?? []) {
              const item = cloneForSidenote(liChild as HastNode, false);
              if (item) clonedContent.push(item);
            }
            trimTrailingWhitespace(clonedContent);
          }

          const meta: NoteMeta = isExplicit
            ? {
                id,
                key,
                kind: 'footnote',
                number: explicitFootnoteItems.length + 1,
                label: `†${explicitFootnoteItems.length + 1}`,
                liNode: clonedLi,
                clonedContent,
              }
            : {
                id,
                key,
                kind: 'sidenote',
                number: sidenoteItems.length + 1,
                label: String(sidenoteItems.length + 1),
                liNode: clonedLi,
                clonedContent,
              };

          if (isExplicit) {
            const props = cloneProps(clonedLi.properties);
            props['data-footnote-marker'] = meta.label;
            explicitFootnoteItems.push({
              ...meta,
              liNode: {
                ...clonedLi,
                properties: props as Record<string, never>,
              },
            });
          } else {
            sidenoteItems.push(meta);
          }

          notesById.set(id, meta);
        }
      }

      if (notesById.size === 0) return;

      const sups: HastNode[] = [];
      findFootnoteSups(root as HastNode, undefined, sups);

      for (const sup of sups) {
        if (sup.type !== 'element') continue;
        const refChild = (sup.children ?? []).find((c) => isFootnoteRefLink(c as HastNode));
        if (!refChild || refChild.type !== 'element') continue;

        const href = typeof refChild.properties?.href === 'string' ? refChild.properties.href : '';
        const targetId = href.startsWith('#') ? href.slice(1) : '';
        const meta = notesById.get(targetId);
        if (!meta) continue;

        const clonedSup = cloneElementRaw(sup);
        if (!clonedSup || clonedSup.type !== 'element') continue;

        const updatedChildren = (clonedSup.children ?? []).map((child) => {
          if (child.type === 'element' && isFootnoteRefLink(child as HastNode)) {
            return {
              ...child,
              children: [{ type: 'text', value: meta.label }],
            };
          }
          return child;
        });

        if (meta.kind === 'footnote') {
          const props = cloneProps(clonedSup.properties);
          const classes = getClassList(props);
          if (!classes.includes('footnote-ref-explicit')) {
            props.className = [...classes, 'footnote-ref-explicit'];
          }
          ctx.replaceNode(sup, {
            ...clonedSup,
            properties: props as Record<string, never>,
            children: updatedChildren as never,
          });
          continue;
        }

        const clonedSidenoteContent = meta.clonedContent
          .map((item) => cloneForSidenote(item, false))
          .filter((item): item is HastNode => item !== null);

        const sidenoteEl: HastNode = {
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
            ...clonedSidenoteContent,
          ] as never,
        };

        const anchorWrapper: HastNode = {
          type: 'element',
          tagName: 'span',
          properties: {
            className: ['sidenote-anchor'],
          },
          children: [
            {
              ...clonedSup,
              children: updatedChildren as never,
            },
            sidenoteEl,
          ] as never,
        };

        ctx.replaceNode(sup, anchorWrapper);
      }

      const replacementSections: HastNode[] = [];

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
              children: sidenoteItems.map((item) => item.liNode) as never,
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
              children: explicitFootnoteItems.map((item) => item.liNode) as never,
            },
          ],
        });
      }

      for (let i = 0; i < sections.length; i += 1) {
        if (i === 0) {
          ctx.replaceNode(sections[i], replacementSections);
        } else {
          ctx.removeNode(sections[i]);
        }
      }
    },
  });
}
