export const SITE = {
  title: 'Ladder of the Blog',
  description: 'プログラミング、計算機科学、ソフトウェアエンジニアリングに関するブログ',
  url: 'https://transitive.pages.dev',
  locale: 'ja_JP',
  lang: 'ja',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.ja',
  copyrightStartYear: 2018,
  author: {
    name: 'coalg',
    bio: '',
    links: [
      { icon: 'zenn', label: 'Zenn', url: 'https://zenn.dev/coalg' },
      { icon: 'qiita', label: 'Qiita', url: 'https://qiita.com/coalg' },
      { icon: 'github', label: 'GitHub', url: 'https://github.com/coalg' },
    ],
  },
} as const;

export const GISCUS = {
  /**
   * giscus を有効にする場合は enabled を true にし、
   * https://giscus.app/ja で取得した値を設定してください。
   */
  enabled: false,
  repo: '',
  repoId: '',
  category: 'Comments',
  categoryId: '',
  mapping: 'pathname' as const,
  strict: '0' as const,
  reactionsEnabled: '1' as const,
  emitMetadata: '0' as const,
  inputPosition: 'bottom' as const,
  theme: 'light' as const,
  lang: 'ja' as const,
};
