# Ladder of the Blog

Astro 製の静的ブログサイトです。

## 主な機能

- **組版**: 欧文 Libertinus 系（Fontsource でセルフホスト）＋和文 Noto 系（Google Fonts 動的サブセット）。白背景（`#ffffff`）、中央寄せ本文幅 `45rem`、行間 `1.82`。コード・表・ディスプレイ数式は左右にはみ出して広く表示（さらに広い場合は要素内スクロール）。印刷用 CSS（`@media print`）も備え、ナビゲーション・目次・コメント等の非印刷要素を隠した上でコード・表・傍注（末尾へ展開）・枠囲み・リンクカード等を紙面向けに整形。
- **傍注 / 脚注**: GFM の `[^1]` は広い画面（`80rem` / `1280px` 以上）で右余白の傍注（`1, 2, ...`）、狭い画面で末尾に表示。`[^fn-1]`（`fn-` / `foot-` 始まり）は画面幅にかかわらず常に記事末尾の「脚注」（`†1, †2, ...`）に表示（いずれも JS 不要）。
- **数式 & コード & 図表**: KaTeX によるビルド時静的変換、Expressive Code（上下罫線のシンプル枠・行番号・diff ハイライト・ファイル名・コピーボタン、JS 無効時はコピーボタン非表示）、Mermaid 記法のビルド時静的 SVG 変換、TikZ 記法（`node-tikzjax` によるビルド時 SVG 変換＋キャッシュ）。
- **目次（TOC）**: 広い画面では記事左余白に追従表示、狭い画面では折りたたみ表示（`<details>`、JS 不要）。
- **厳格なバリデーション & タグ一元管理**: `src/content.config.ts` の Zod スキーマと `src/data/tags.ts` のタグ定義により、不備があればビルドを失敗させる（`description` は任意で、省略時は本文から自動抜粋）。
- **記事一覧・タグページ**: `/` と `/tags/<tag>/` はタイトルと公開日のみを年ごとのセクション（薄い区切り線）でシンプルに表示（タグ一覧ページは設けていません）。
- **シリーズ**: `src/data/series.ts` と `src/content/series/<seriesId>/` で連載・翻訳シリーズを管理し、ヘッダの「シリーズ」（`/series/`）から目次（`/series/<seriesId>/`）および前後ナビ付き各話（`/series/<seriesId>/<slug>/`）へ移動できます。
- **TIL**: `src/content/til/` で短いメモを管理し、ヘッダの「TIL」（`/til/`）から一覧・個別記事を表示できます。
- **検索**: ヘッダの虫眼鏡アイコン（または `Ctrl/Cmd + K`）から開く本文幅モーダルで、Pagefind によるサーバーレス静的検索（専用ページなし）。`Enter` で入力欄から結果へ移動し、`↑`/`↓` や `j`/`k` で選択できます。下書き・KaTeX 重複 HTML・傍注クローンは除外。
- **コメント**: giscus（`src/config.ts` で有効化、`IntersectionObserver` による遅延読み込み）。
- **埋め込み**: 単独行の YouTube URL を軽量ファサード化、その他の単独行 URL をビルド時リンクカード化（失敗時は通常リンクにフォールバック）。
- **枠囲みボックス**: 枠の上辺にタイトルラベルが乗るデザインで、`:::box[タイトル]` などのコンテナ記法（`.md` / `.mdx` 両対応）と MDX 用 `<Box>` コンポーネントを提供。
- **配信物**: 記事タイトル入り OGP 画像のビルド時自動生成（`/og-default.png`・`/og/**/*.png`）、Atom 1.0 フィード（`/atom.xml`）、サイトマップ、404 ページ、About ページ。
- **予約投稿**: `publishedAt` に未来の日時（`YYYY-MM-DD` は JST `00:00`、`YYYY-MM-DDTHH:MM:SS+09:00` 等の時刻付き ISO 形式も可）を指定すると、本番ビルドでは自動で非表示になり、`npm run dev` では「予約」バッジ付きで確認できます。`.github/workflows/scheduled-publish.yml` により、公開時刻を迎えた未反映記事があるときだけ Cloudflare Pages の Deploy Hook を呼び出します。

## コマンド

```bash
npm install      # 依存関係のインストール
npm run dev      # ローカル開発サーバー（下書きも表示）
npm run check    # astro check による型・構文チェック
npm run build    # astro build --force && pagefind --site dist
npm run preview  # dist/ のローカル確認（検索の動作確認に利用）
```

## 設定のカスタマイズ

- **サイト名・著者名・URL・ライセンス・giscus**: `src/config.ts`
- **利用可能なタグ一覧**: `src/data/tags.ts`
- **シリーズ定義**: `src/data/series.ts`
- **OGP 画像テンプレート**: `src/lib/og.ts`（ビルド時に `/og-default.png` と各記事用 `/og/**/*.png` を自動生成）

## 記事の書き方

`src/content/posts/<slug>/index.md`（または `.mdx`）を作成します。

```yaml
---
title: 記事タイトル
publishedAt: 2026-12-30
updatedAt: 2026-12-31 # 任意（publishedAt 以降）
tags:
  - typography
draft: false          # 省略時は false
# description: 概要   # 任意（省略時は本文冒頭から自動抜粋）
# ogImage: ./og.png   # 任意（記事個別の OGP 画像）
---
```

- **傍注**: `[^1]` と `[^1]: 注釈内容`（広い画面では右余白、狭い画面では末尾。数式 `$...$` も可）
- **脚注（常に末尾）**: `[^fn-1]` と `[^fn-1]: 脚注内容`（`fn-` または `foot-` 始まり。`†1, †2, ...` として常に記事末尾に表示）
- **画像とキャプション**: `![代替テキスト](./figure.png "キャプション")`
- **コードのファイル名**: `` ```python title="example.py" ``
- **行番号のオン／オフ**: 既定で表示（消したい場合は `showLineNumbers=false` を指定）
- **diff ハイライト**: `` ```diff lang="python" ``（行頭の `+` / `-`）または `ins={2}` / `del={3}`
- **Mermaid 図**: `` ```mermaid `` で記述（ビルド時に静的 SVG へ変換）
- **TikZ 図**: `` ```tikz `` で記述（`\begin{tikzpicture}...\end{tikzpicture}` のみでも可。ビルド時に SVG 変換＋`.cache/tikz.json` にキャッシュ）
- **枠囲みボックス**: `:::box[タイトル]` ... `:::` で記述（`box` / `note` / `theorem` / `definition` / `proposition` / `lemma` / `example` / `tip` / `warning` / `caution` に対応。タイトル省略や数式入りタイトルも可。MDX では `import Box from '../../../components/Box.astro'` の `<Box title="..." variant="...">` も利用可能）
- **YouTube 軽量埋め込み**: 単独の行に YouTube の URL を書く
- **リンクカード**: 単独の行に HTTP(S) の URL を書く

## Cloudflare Pages へのデプロイ

Git リポジトリと Cloudflare Pages を連携し、以下を設定します。

- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Node.js version**: `26`（`.node-version` に指定済み）

予約投稿の自動公開を有効にする場合は、Cloudflare Pages の「Settings → Builds & deployments → Deploy hooks」でフック URL を作成し、GitHub リポジトリの `Settings → Secrets and variables → Actions` に `CLOUDFLARE_DEPLOY_HOOK` として登録してください。
