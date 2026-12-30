import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import expressiveCode from 'astro-expressive-code';
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import { SITE } from './src/config.ts';
import { remarkEmbeds } from './src/plugins/remark-embeds.ts';
import { remarkMermaid } from './src/plugins/remark-mermaid.ts';
import { remarkTcolorbox } from './src/plugins/remark-tcolorbox.ts';
import { remarkTikz } from './src/plugins/remark-tikz.ts';
import { rehypeAcademic } from './src/plugins/rehype-academic.ts';
import { rehypeSidenotes } from './src/plugins/rehype-sidenotes.ts';

const remarkPlugins = [remarkMath, remarkTcolorbox, remarkMermaid, remarkTikz, remarkEmbeds];

const rehypePlugins = [
  rehypeKatex,
  rehypeSlug,
  [
    rehypeAutolinkHeadings,
    {
      behavior: 'append',
      properties: {
        className: ['heading-anchor'],
        ariaLabel: 'この見出しへのリンク',
      },
      content: {
        type: 'text',
        value: '#',
      },
    },
  ],
  [rehypeAcademic, { siteUrl: SITE.url }],
  rehypeSidenotes,
];

// Workaround for Astro 6.3 + @astrojs/mdx 5.0 + astro-expressive-code 0.44:
// astro-expressive-code pushes its rehype plugin onto `config.markdown.processor.options.rehypePlugins`,
// which @astrojs/mdx 5.0 does not yet read. Share that exact plugin instance with MDX without duplicating it on .md files.
const mdxRehypePlugins = [...rehypePlugins];

const syncExpressiveCodeToMdx = {
  name: 'sync-ec-to-mdx',
  hooks: {
    'astro:config:setup': ({ config }) => {
      const processorPlugins = config.markdown?.processor?.options?.rehypePlugins;
      if (Array.isArray(processorPlugins) && processorPlugins.length > 0) {
        mdxRehypePlugins.unshift(...processorPlugins);
      }
    },
  },
};

export default defineConfig({
  site: SITE.url,
  output: 'static',
  trailingSlash: 'always',
  integrations: [
    expressiveCode({
      themes: ['github-light'],
      useStyleReset: false,
      emitExternalStylesheet: false,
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
        codeBackground: '#fefefe',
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
          editorBackground: '#fefefe',
          editorTabBarBackground: '#fefefe',
          editorTabBarBorderColor: 'transparent',
          editorTabBarBorderBottomColor: '#e2e2e6',
          editorActiveTabBackground: 'transparent',
          editorActiveTabBorderColor: 'transparent',
          editorActiveTabIndicatorTopColor: 'transparent',
          editorActiveTabIndicatorBottomColor: 'transparent',
          editorTabBorderRadius: '0px',
          terminalBackground: '#fefefe',
          terminalTitlebarBackground: '#fefefe',
          terminalTitlebarBorderBottomColor: '#e2e2e6',
          terminalTitlebarDotsOpacity: '0',
          inlineButtonBackground: '#fefefe',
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
    syncExpressiveCodeToMdx,
    mdx({
      gfm: true,
      syntaxHighlight: false,
      remarkPlugins,
      rehypePlugins: mdxRehypePlugins,
    }),
    sitemap({
      filter: (page) => !page.endsWith('/404/') && !page.endsWith('/404.html'),
    }),
  ],
  markdown: {
    remarkPlugins,
    rehypePlugins,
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
