import type { Root, Paragraph, PhrasingContent, BlockContent, DefinitionContent } from 'mdast';
import { resolveBoxMeta } from '../lib/tcolorbox.ts';

type ContainerChild = BlockContent | DefinitionContent | TcolorboxNode;

interface ContainerNode {
  type: string;
  children?: ContainerChild[];
}

interface TcolorboxTitleNode {
  type: 'tcolorboxTitle';
  children: PhrasingContent[];
  data: {
    hName: 'div';
    hProperties: {
      className: string[];
    };
  };
}

interface TcolorboxBodyNode {
  type: 'tcolorboxBody';
  children: ContainerChild[];
  data: {
    hName: 'div';
    hProperties: {
      className: string[];
    };
  };
}

interface TcolorboxNode {
  type: 'tcolorbox';
  children: Array<TcolorboxTitleNode | TcolorboxBodyNode>;
  data: {
    hName: 'aside';
    hProperties: {
      className: string[];
    };
  };
}

interface OpenMarker {
  kind: 'open';
  colonLen: number;
  directive: string;
  titleChildren: PhrasingContent[] | undefined;
  explicitEmptyTitle: boolean;
  rawLineNodes: PhrasingContent[];
}

interface CloseMarker {
  kind: 'close';
  colonLen: number;
  rawLineNodes: PhrasingContent[];
}

type Token = OpenMarker | CloseMarker | ContainerChild;

const DIRECTIVE_NAMES =
  'box|note|theorem|definition|proposition|lemma|example|tip|warning|caution';
const OPEN_BRACKET_RE = new RegExp(`^(:{3,})\\s*(${DIRECTIVE_NAMES})\\s*\\[`);
const OPEN_PLAIN_RE = new RegExp(`^(:{3,})\\s*(${DIRECTIVE_NAMES})(?:\\s+(.*))?$`);
const CLOSE_RE = /^(:{3,})\s*$/;
const SKIP_CONTAINER_TYPES = new Set(['tcolorbox', 'tcolorboxTitle', 'tcolorboxBody']);

function splitPhrasingIntoLines(nodes: PhrasingContent[]): PhrasingContent[][] {
  const lines: PhrasingContent[][] = [[]];

  for (const node of nodes) {
    if (node.type === 'text' && node.value.includes('\n')) {
      const parts = node.value.split('\n');
      for (let i = 0; i < parts.length; i += 1) {
        if (i > 0) lines.push([]);
        if (parts[i].length > 0) {
          lines[lines.length - 1].push({ type: 'text', value: parts[i] });
        }
      }
    } else {
      lines[lines.length - 1].push(node);
    }
  }

  return lines;
}

function trimPhrasingEdgeWhitespace(nodes: PhrasingContent[]): PhrasingContent[] {
  const cloned = nodes.map((n) => (n.type === 'text' ? { ...n } : n));

  while (cloned.length > 0) {
    const first = cloned[0];
    if (first.type === 'text') {
      first.value = first.value.replace(/^\s+/, '');
      if (first.value.length === 0) {
        cloned.shift();
        continue;
      }
    }
    break;
  }

  while (cloned.length > 0) {
    const last = cloned[cloned.length - 1];
    if (last.type === 'text') {
      last.value = last.value.replace(/\s+$/, '');
      if (last.value.length === 0) {
        cloned.pop();
        continue;
      }
    }
    break;
  }

  return cloned;
}

function cloneLineNodes(nodes: PhrasingContent[]): PhrasingContent[] {
  return nodes.map((n) => (n.type === 'text' ? { ...n } : n));
}

function parseLineAsMarker(line: PhrasingContent[]): OpenMarker | CloseMarker | null {
  if (line.length === 0) return null;

  // Closing fence: single text node with only colons (and optional trailing whitespace)
  if (line.length === 1 && line[0].type === 'text') {
    const closeMatch = line[0].value.match(CLOSE_RE);
    if (closeMatch) {
      return {
        kind: 'close',
        colonLen: closeMatch[1].length,
        rawLineNodes: cloneLineNodes(line),
      };
    }
  }

  const first = line[0];
  if (first.type !== 'text') return null;

  // Bracketed title form: :::directive[...] (supports inline nodes such as math inside brackets)
  const bracketMatch = first.value.match(OPEN_BRACKET_RE);
  if (bracketMatch) {
    const last = line[line.length - 1];
    if (last.type === 'text' && /\]\s*$/.test(last.value)) {
      const colonLen = bracketMatch[1].length;
      const directive = bracketMatch[2];
      const inner = cloneLineNodes(line);

      if (inner.length === 1) {
        const only = inner[0];
        if (only.type === 'text') {
          const afterOpen = only.value.slice(bracketMatch[0].length);
          if (!/\]\s*$/.test(afterOpen)) {
            return null;
          }
          only.value = afterOpen.replace(/\]\s*$/, '');
        }
      } else {
        const innerFirst = inner[0];
        const innerLast = inner[inner.length - 1];
        if (innerFirst.type === 'text') {
          innerFirst.value = innerFirst.value.slice(bracketMatch[0].length);
        }
        if (innerLast.type === 'text') {
          innerLast.value = innerLast.value.replace(/\]\s*$/, '');
        }
      }

      const titleChildren = trimPhrasingEdgeWhitespace(inner);
      return {
        kind: 'open',
        colonLen,
        directive,
        titleChildren,
        explicitEmptyTitle: titleChildren.length === 0,
        rawLineNodes: cloneLineNodes(line),
      };
    }
    return null;
  }

  // Plain or space-separated title form: :::directive or :::directive Title
  const plainMatch = first.value.match(OPEN_PLAIN_RE);
  if (plainMatch) {
    const colonLen = plainMatch[1].length;
    const directive = plainMatch[2];
    const restText = plainMatch[3] ?? '';

    const hasInlineTail = line.length > 1;
    const hasTitle = restText.trim().length > 0 || hasInlineTail;

    if (!hasTitle) {
      return {
        kind: 'open',
        colonLen,
        directive,
        titleChildren: undefined,
        explicitEmptyTitle: false,
        rawLineNodes: cloneLineNodes(line),
      };
    }

    const inner = cloneLineNodes(line);
    const innerFirst = inner[0];
    if (innerFirst.type === 'text') {
      innerFirst.value = restText;
    }
    const titleChildren = trimPhrasingEdgeWhitespace(inner);
    return {
      kind: 'open',
      colonLen,
      directive,
      titleChildren: titleChildren.length > 0 ? titleChildren : undefined,
      explicitEmptyTitle: false,
      rawLineNodes: cloneLineNodes(line),
    };
  }

  return null;
}

function makeParagraphFromLines(lines: PhrasingContent[][]): Paragraph {
  const children: PhrasingContent[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) {
      children.push({ type: 'text', value: '\n' });
    }
    children.push(...lines[i]);
  }
  return { type: 'paragraph', children };
}

function expandParagraphToTokens(node: Paragraph): Token[] | null {
  const lines = splitPhrasingIntoLines(node.children);
  const parsed = lines.map((line) => parseLineAsMarker(line));
  if (!parsed.some((m) => m !== null)) return null;

  const tokens: Token[] = [];
  let pendingLines: PhrasingContent[][] = [];

  const flushLines = () => {
    if (pendingLines.length === 0) return;
    const hasContent = pendingLines.some((line) =>
      line.some((n) => n.type !== 'text' || n.value.trim().length > 0)
    );
    if (hasContent) {
      tokens.push(makeParagraphFromLines(pendingLines));
    }
    pendingLines = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const marker = parsed[i];
    if (marker) {
      flushLines();
      tokens.push(marker);
    } else {
      pendingLines.push(lines[i]);
    }
  }
  flushLines();

  return tokens;
}

function isOpenMarker(token: Token): token is OpenMarker {
  return 'kind' in token && token.kind === 'open';
}

function isCloseMarker(token: Token): token is CloseMarker {
  return 'kind' in token && token.kind === 'close';
}

function makeRawParagraph(rawLineNodes: PhrasingContent[]): Paragraph {
  return { type: 'paragraph', children: rawLineNodes };
}

function buildTcolorboxNode(marker: OpenMarker, bodyNodes: ContainerChild[]): TcolorboxNode {
  const { theme, defaultTitle } = resolveBoxMeta(marker.directive);

  let resolvedTitle: PhrasingContent[] | undefined;
  if (marker.explicitEmptyTitle) {
    resolvedTitle = undefined;
  } else if (marker.titleChildren && marker.titleChildren.length > 0) {
    resolvedTitle = marker.titleChildren;
  } else if (defaultTitle) {
    resolvedTitle = [{ type: 'text', value: defaultTitle }];
  }

  const hasTitle = Boolean(resolvedTitle && resolvedTitle.length > 0);
  const children: Array<TcolorboxTitleNode | TcolorboxBodyNode> = [];

  if (hasTitle && resolvedTitle) {
    children.push({
      type: 'tcolorboxTitle',
      children: resolvedTitle,
      data: {
        hName: 'div',
        hProperties: {
          className: ['tcolorbox-title'],
        },
      },
    });
  }

  children.push({
    type: 'tcolorboxBody',
    children: bodyNodes,
    data: {
      hName: 'div',
      hProperties: {
        className: ['tcolorbox-body'],
      },
    },
  });

  return {
    type: 'tcolorbox',
    children,
    data: {
      hName: 'aside',
      hProperties: {
        className: ['tcolorbox', `tcolorbox-${theme}`, ...(hasTitle ? ['has-title'] : [])],
      },
    },
  };
}

function transformContainer(container: ContainerNode): void {
  if (!Array.isArray(container.children) || container.children.length === 0) return;

  // Recurse into child containers first so boxes inside blockquotes / list items work
  for (const child of container.children) {
    if (
      child &&
      typeof child === 'object' &&
      !SKIP_CONTAINER_TYPES.has(child.type) &&
      'children' in child &&
      Array.isArray(child.children)
    ) {
      transformContainer(child as ContainerNode);
    }
  }

  const tokens: Token[] = [];
  let changed = false;

  for (const child of container.children) {
    if (child.type === 'paragraph') {
      const expanded = expandParagraphToTokens(child as Paragraph);
      if (expanded) {
        changed = true;
        tokens.push(...expanded);
        continue;
      }
    }
    tokens.push(child);
  }

  if (!changed) return;

  const stack: Array<{ marker: OpenMarker; items: ContainerChild[] }> = [];
  const output: ContainerChild[] = [];

  const pushNode = (node: ContainerChild) => {
    if (stack.length > 0) {
      stack[stack.length - 1].items.push(node);
    } else {
      output.push(node);
    }
  };

  for (const token of tokens) {
    if (isOpenMarker(token)) {
      stack.push({ marker: token, items: [] });
      continue;
    }

    if (isCloseMarker(token)) {
      if (stack.length > 0 && token.colonLen >= stack[stack.length - 1].marker.colonLen) {
        const frame = stack.pop()!;
        pushNode(buildTcolorboxNode(frame.marker, frame.items));
      } else {
        pushNode(makeRawParagraph(token.rawLineNodes));
      }
      continue;
    }

    pushNode(token);
  }

  // Restore any unclosed opening markers as raw paragraphs without dropping inner content
  while (stack.length > 0) {
    const frame = stack.shift()!;
    const restored: ContainerChild[] = [makeRawParagraph(frame.marker.rawLineNodes), ...frame.items];
    if (stack.length > 0) {
      stack[0].items.push(...restored);
    } else {
      output.push(...restored);
    }
  }

  container.children = output;
}

/**
 * :::box[タイトル] ... ::: などのコンテナ記法を tcolorbox 風の枠囲み要素に変換する remark プラグイン。
 * MD と MDX の双方で動作するよう data.hName / hProperties を使用する。
 */
export function remarkTcolorbox() {
  return (tree: Root): void => {
    transformContainer(tree as unknown as ContainerNode);
  };
}
