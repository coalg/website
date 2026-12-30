export const TCOLORBOX_DIRECTIVES = {
  box: { theme: 'default', defaultTitle: undefined },
  default: { theme: 'default', defaultTitle: undefined },
  note: { theme: 'note', defaultTitle: '補足' },
  theorem: { theme: 'theorem', defaultTitle: '定理' },
  definition: { theme: 'theorem', defaultTitle: '定義' },
  proposition: { theme: 'theorem', defaultTitle: '命題' },
  lemma: { theme: 'theorem', defaultTitle: '補題' },
  example: { theme: 'tip', defaultTitle: '例' },
  tip: { theme: 'tip', defaultTitle: 'ヒント' },
  warning: { theme: 'warning', defaultTitle: '注意' },
  caution: { theme: 'warning', defaultTitle: '警告' },
} as const;

export type BoxVariant = keyof typeof TCOLORBOX_DIRECTIVES;
export type BoxTheme = 'default' | 'note' | 'theorem' | 'tip' | 'warning';

export interface BoxMeta {
  theme: BoxTheme;
  defaultTitle: string | undefined;
}

export function resolveBoxMeta(variant: string | undefined): BoxMeta {
  if (variant && Object.prototype.hasOwnProperty.call(TCOLORBOX_DIRECTIVES, variant)) {
    return TCOLORBOX_DIRECTIVES[variant as BoxVariant];
  }
  return TCOLORBOX_DIRECTIVES.default;
}
