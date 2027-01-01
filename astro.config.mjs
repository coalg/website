import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { satteri, satteriHeadingIdsPlugin } from '@astrojs/markdown-satteri';
import sitemap from '@astrojs/sitemap';
import expressiveCode from 'astro-expressive-code';
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import { SITE } from './src/config.ts';
import { satteriAcademic } from './src/plugins/satteri-academic.ts';
import { satteriEmbeds } from './src/plugins/satteri-embeds.ts';
import { satteriHeadingAnchors } from './src/plugins/satteri-heading-anchors.ts';
import { satteriKatex } from './src/plugins/satteri-katex.ts';
import { satteriMermaid } from './src/plugins/satteri-mermaid.ts';
import { satteriSidenotes } from './src/plugins/satteri-sidenotes.ts';
import { satteriTcolorbox } from './src/plugins/satteri-tcolorbox.ts';
import { satteriTikz } from './src/plugins/satteri-tikz.ts';

const nickelGrammar = {
  ...JSON.parse(
    fs.readFileSync(new URL('./src/grammars/nickel.tmLanguage.json', import.meta.url), 'utf-8')
  ),
  name: 'nickel',
  aliases: ['ncl'],
};

export default defineConfig({
  site: SITE.url,
  output: 'static',
  trailingSlash: 'always',
  build: {
    assets: 'assets',
  },
  integrations: [
    expressiveCode({
      themes: ['github-light'],
      useStyleReset: false,
      emitExternalStylesheet: false,
      shiki: {
        langs: [nickelGrammar],
      },
      plugins: [pluginLineNumbers()],
      defaultProps: {
        wrap: false,
        frame: 'code',
        showLineNumbers: true,
      },
      styleOverrides: {
        borderRadius: '0px',
        borderWidth: '1px',
        borderColor: '#222225',
        codeBackground: '#ffffff',
        gutterBorderWidth: '1px',
        gutterBorderColor: '#e6e6ea',
        codeFontFamily: "'Libertinus Mono', ui-monospace, 'Cascadia Mono', monospace",
        codeFontSize: '0.86rem',
        codeLineHeight: '1.6',
        codePaddingBlock: '0.85rem',
        codePaddingInline: '1rem',
        uiFontFamily: "'Libertinus Sans', 'Noto Sans JP', sans-serif",
        frames: {
          shadowColor: 'transparent',
          frameBoxShadowCssValue: 'none',
          editorBackground: '#ffffff',
          editorTabBarBackground: '#ffffff',
          editorTabBarBorderColor: 'transparent',
          editorTabBarBorderBottomColor: '#e2e2e6',
          editorActiveTabBackground: 'transparent',
          editorActiveTabBorderColor: 'transparent',
          editorActiveTabIndicatorTopColor: 'transparent',
          editorActiveTabIndicatorBottomColor: 'transparent',
          editorTabBorderRadius: '0px',
          terminalBackground: '#ffffff',
          terminalTitlebarBackground: '#ffffff',
          terminalTitlebarBorderBottomColor: '#e2e2e6',
          terminalTitlebarDotsOpacity: '0',
          inlineButtonBackground: '#ffffff',
          inlineButtonBackgroundIdleOpacity: '0.7',
          inlineButtonBorder: '#d8d8de',
        },
        textMarkers: {
          insBackground: '#edf7ef',
          insBorderColor: '#2f7d4a',
          delBackground: '#fdf0f0',
          delBorderColor: '#b83b3b',
          markBackground: '#f5effa',
          markBorderColor: '#5b2c82',
        },
      },
    }),
    mdx(),
    sitemap({
      filter: (page) => !page.endsWith('/404/') && !page.endsWith('/404.html'),
    }),
  ],
  markdown: {
    processor: satteri({
      features: {
        gfm: true,
        math: true,
        directive: true,
      },
      mdastPlugins: [satteriTcolorbox()],
      hastPlugins: [
        satteriKatex(),
        satteriMermaid(),
        satteriTikz(),
        satteriEmbeds(),
        satteriHeadingIdsPlugin(),
        satteriHeadingAnchors(),
        satteriAcademic({ siteUrl: SITE.url }),
        satteriSidenotes(),
      ],
    }),
  },
  vite: {
    plugins: [
      {
        name: 'serve-dist-pagefind',
        configureServer(server) {
          const pagefindDir = path.resolve(process.cwd(), 'dist', 'pagefind');
          const mimeTypes = {
            '.js': 'application/javascript; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.wasm': 'application/wasm',
          };

          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url ?? '';
            if (!rawUrl.startsWith('/pagefind/')) {
              next();
              return;
            }

            const pathname = decodeURIComponent(rawUrl.split('?')[0]);
            const rel = pathname.slice('/pagefind/'.length);
            const filePath = path.resolve(pagefindDir, rel);

            if (
              !filePath.startsWith(pagefindDir + path.sep) ||
              !fs.existsSync(filePath) ||
              !fs.statSync(filePath).isFile()
            ) {
              next();
              return;
            }

            const ext = path.extname(filePath).toLowerCase();
            res.setHeader('Content-Type', mimeTypes[ext] ?? 'application/octet-stream');
            fs.createReadStream(filePath).pipe(res);
          });
        },
      },
    ],
  },
});
