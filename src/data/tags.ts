export interface TagDefinition {
  readonly label: string;
  readonly description: string;
}

/**
 * 利用可能なタグの一元定義。
 * 表記ゆれを防ぐため、記事の frontmatter にはここに定義されたキー（URL用ID）のみ指定できる。
 */
export const TAGS = {
  mathematics: {
    label: '数学',
    description: '線形代数・解析・離散数学などのノートと導出。',
  },
  typography: {
    label: '組版',
    description: 'LaTeX、和欧混植、傍注・脚注などの文書設計。',
  },
  computing: {
    label: '計算機科学',
    description: 'アルゴリズム、静的サイト構築、検索、ツールチェーン。',
  },
  notes: {
    label: '雑記',
    description: '調査メモ、執筆環境、運用に関する記録。',
  },
  aws: {
    label: 'AWS',
    description: 'AWS に関する資格試験や調査の記録。',
  },
  infra: {
    label: 'インフラ',
    description: 'クラウド基盤、IaC、運用に関する記録。',
  },
  assembly: {
    label: 'アセンブリ',
    description: 'HLASM / z390 など低レイヤー・アセンブリ言語の記録。',
  },
  nickel: {
    label: 'Nickel',
    description: '設定記述言語 Nickel に関するメモ。',
  },
  zig: {
    label: 'Zig',
    description: 'プログラミング言語 Zig に関するチュートリアル・メモ。',
  },
  pl: {
    label: 'プログラミング言語',
    description: '言語仕様や型システムに関する記録。',
  },
  incident: {
    label: '障害',
    description: 'システム障害の調査・まとめ。',
  },
  security: {
    label: 'セキュリティ',
    description: 'セキュリティ製品や事象に関する記録。',
  },
  book: {
    label: '読書',
    description: '読書ノート・感想文。',
  },
  society: {
    label: '社会',
    description: '社会構造・産業に関するメモ。',
  },
  db: {
    label: 'データベース',
    description: 'データベース設計・運用に関する記録。',
  },
  sql: {
    label: 'SQL',
    description: 'SQL の学習・実践メモ。',
  },
  llm: {
    label: 'LLM',
    description: '自然言語プログラミング・LLM に関するメモ。',
  },
} as const satisfies Record<string, TagDefinition>;

export type TagId = keyof typeof TAGS;

export const TAG_IDS = Object.keys(TAGS) as [TagId, ...TagId[]];

export interface TagInfo extends TagDefinition {
  id: TagId;
}

export function getTag(id: TagId): TagInfo {
  return { id, ...TAGS[id] };
}

export function getAllTags(): TagInfo[] {
  return TAG_IDS.map((id) => getTag(id));
}
