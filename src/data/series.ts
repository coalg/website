export interface SeriesDefinition {
  readonly title: string;
  readonly description: string;
  readonly sourceUrl?: string;
}

/**
 * シリーズの一元定義。
 * 各エピソードの frontmatter の `series` にはここに定義したキーのみ指定できる。
 */
export const SERIES = {
  'weird-bug-folklore': {
    title: '特異なバグの民間伝承',
    description: '常識とはかけ離れて見える問題でも、時には事実を映し出している。',
    sourceUrl: 'https://github.com/coalg/diary/issues/13',
  },
  'programming-exercises': {
    title: 'プログラミング演習問題集',
    description: '手を動かして基礎文法・データ構造・問題解決を鍛えるプログラミング演習問題集。',
    sourceUrl: 'https://github.com/coalg/notebook/tree/main/exercises',
  },
} as const satisfies Record<string, SeriesDefinition>;

export type SeriesId = keyof typeof SERIES;

export const SERIES_IDS = Object.keys(SERIES) as [SeriesId, ...SeriesId[]];

export interface SeriesInfo extends SeriesDefinition {
  id: SeriesId;
}

export function getSeries(id: SeriesId): SeriesInfo {
  return { id, ...SERIES[id] };
}

export function getAllSeries(): SeriesInfo[] {
  return SERIES_IDS.map((id) => getSeries(id));
}
