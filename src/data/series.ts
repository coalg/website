export interface SeriesDefinition {
  readonly title: string;
  readonly description: string;
  readonly sourceUrl?: string;
  readonly standalone?: boolean;
}

/**
 * シリーズの一元定義。
 * 各エピソードの frontmatter の `series` にはここに定義したキーのみ指定できる。
 */
export const SERIES = {
  'weird-bug-folklore': {
    title: '特異なバグの民間伝承',
    description: '「常識とはかけ離れて見える問題でも、時には事実を映し出している」 デバッグ戦記翻訳集',
    sourceUrl: 'https://github.com/coalg/diary/issues/13',
  },
  'programming-exercises': {
    title: 'プログラミング演習問題集',
    description: '手を動かしてまなぶプログラミング演習問題集。',
    sourceUrl: 'https://github.com/coalg/notebook/tree/main/exercises',
  },
  'rust-csv': {
    title: 'Rust と CSV パース入門（rust-csv チュートリアル翻訳）',
    description: 'Andrew Gallant（BurntSushi）による Rust の csv クレート公式チュートリアル翻訳。',
    sourceUrl: 'https://docs.rs/csv/latest/csv/tutorial/index.html',
    standalone: true,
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
