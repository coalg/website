import { defineMdastPlugin } from 'satteri';
import { TCOLORBOX_DIRECTIVES, resolveBoxMeta } from '../lib/tcolorbox.ts';

/**
 * Sätteri の containerDirective (:::box[タイトル] ... :::) を
 * tcolorbox 風の <aside class="tcolorbox ..."> に変換する mdast プラグイン。
 */
export function satteriTcolorbox() {
  return defineMdastPlugin({
    name: 'satteri-tcolorbox',
    containerDirective(node, ctx) {
      if (!Object.prototype.hasOwnProperty.call(TCOLORBOX_DIRECTIVES, node.name)) {
        return;
      }

      const { theme, defaultTitle } = resolveBoxMeta(node.name);
      const first = node.children[0];
      const hasDirectiveLabel =
        first?.type === 'paragraph' && first.data?.directiveLabel === true;

      const attrTitle =
        typeof node.attributes?.title === 'string' ? node.attributes.title : undefined;

      let titleChildren = undefined;
      let bodyChildren = node.children;

      if (hasDirectiveLabel) {
        titleChildren = first.children;
        bodyChildren = node.children.slice(1);
      } else if (attrTitle === '') {
        titleChildren = undefined;
      } else if (attrTitle) {
        titleChildren = [{ type: 'text' as const, value: attrTitle }];
      } else if (defaultTitle) {
        titleChildren = [{ type: 'text' as const, value: defaultTitle }];
      }

      const hasTitle = Boolean(titleChildren && titleChildren.length > 0);
      const nextChildren = [];

      if (hasTitle && titleChildren) {
        nextChildren.push({
          type: 'paragraph' as const,
          data: {
            hName: 'div',
            hProperties: {
              className: ['tcolorbox-title'],
            },
          },
          children: titleChildren,
        });
      }

      nextChildren.push({
        type: 'blockquote' as const,
        data: {
          hName: 'div',
          hProperties: {
            className: ['tcolorbox-body'],
          },
        },
        children: bodyChildren,
      });

      ctx.setField(node, 'data', {
        hName: 'aside',
        hProperties: {
          className: ['tcolorbox', `tcolorbox-${theme}`, ...(hasTitle ? ['has-title'] : [])],
        },
      });
      ctx.setField(node, 'children', nextChildren);
    },
  });
}
