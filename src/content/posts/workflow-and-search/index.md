---
title: Pagefindによる日本語静的検索とCloudflare Pages公開
publishedAt: 2025-12-10
updatedAt: 2026-12-28
tags:
  - computing
  - notes
draft: true
---

個人ブログに検索機能を付ける場合、外部SaaSや検索サーバーを運用するのは過剰になりやすい。本サイトでは、Astro の静的ビルド直後に Pagefind を実行し、`dist/pagefind/` に生成されるインデックスをブラウザから直接読む構成を採用している。

## 検索ノイズを減らす工夫

学術記事では、次の要素をそのまま検索インデックスに入れると抜粋の可読性が落ちる。

- KaTeX が出力する視覚用 HTML（`.katex-html`）
- 傍注として本文中に複製したテキスト（`.sidenote`）
- 公開日やタグ一覧などのページ装飾要素

そのため、記事本体を `data-pagefind-body` で明示し、不要な領域には `data-pagefind-ignore="all"` を付与している[^1]。

## Cloudflare Pages での公開設定

Cloudflare Pages 側では Git リポジトリと連携し、次の設定だけで `git push` ごとに自動公開できる。

- ビルドコマンド: `npm run build`（内部で `astro build && pagefind --site dist` を実行）
- 出力ディレクトリ: `dist`
- Node.js バージョン: `22`（`.node-version` に記載）

```bash title="cloudflare-pages-build.sh"
npm run build
# => dist/ に静的サイトと dist/pagefind/ に検索インデックスを生成
```

## 公開パイプライン

Mermaid 記法で記述したフローチャートも、ビルド時に静的 SVG へ変換して描画できる。

```mermaid
flowchart LR
  A["Markdown / MDX"] --> B["Astro Build"]
  B --> C["dist/ HTML・CSS・画像"]
  C --> D["Pagefind 日本語インデックス"]
  D --> E["Cloudflare Pages"]
```

下書き記事（`draft: true`）は本番ビルドで除外されるため、記事一覧・詳細ページ・Atom フィード・サイトマップ・Pagefind インデックスのいずれにも含まれない。

[^1]: 数式の検索精度や日本語の語句分割（傍注・最小二乗法・組版など）は、ビルド後の実データを用いて継続的に確認する。
