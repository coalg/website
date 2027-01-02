import { readFile } from 'node:fs/promises';
import { defineCollection } from 'astro:content';
import { glob, type Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import { TAG_IDS } from './data/tags';
import { SERIES_IDS } from './data/series';
import {
  extractRawFrontmatterField,
  isUtcMidnight,
  parseJstDate,
} from './lib/publish';

const jstDateSchema = z.preprocess((value) => parseJstDate(value) ?? value, z.date());

/**
 * Wrap Astro's glob loader so unquoted YAML `YYYY-MM-DD` (parsed by js-yaml as
 * UTC midnight) is unambiguously distinguished from `YYYY-MM-DDTHH:MM:SS+09:00`
 * or `YYYY-MM-DDT00:00:00Z` by reading the raw frontmatter scalar when needed.
 */
function jstGlob(options: Parameters<typeof glob>[0]): Loader {
  const baseLoader = glob(options);
  return {
    name: baseLoader.name,
    async load(ctx) {
      const wrappedParseData: typeof ctx.parseData = async (args) => {
        const rawData = args.data;
        const needsRawLookup =
          Boolean(args.filePath) &&
          ((rawData.publishedAt instanceof Date && isUtcMidnight(rawData.publishedAt)) ||
            (rawData.updatedAt instanceof Date && isUtcMidnight(rawData.updatedAt)));

        if (needsRawLookup && args.filePath) {
          try {
            const source = await readFile(args.filePath, 'utf-8');
            const normalized: Record<string, unknown> = { ...rawData };
            for (const field of ['publishedAt', 'updatedAt'] as const) {
              const value = rawData[field];
              if (value instanceof Date && isUtcMidnight(value)) {
                const rawScalar = extractRawFrontmatterField(source, field);
                const parsed = parseJstDate(value, rawScalar);
                if (parsed) normalized[field] = parsed;
              }
            }
            return ctx.parseData({ ...args, data: normalized as typeof rawData });
          } catch {
            // Fall through to default parseData
          }
        }

        return ctx.parseData(args);
      };

      return baseLoader.load({ ...ctx, parseData: wrappedParseData });
    },
  };
}

const posts = defineCollection({
  loader: jstGlob({
    base: './src/content/posts',
    pattern: '**/*.{md,mdx}',
    generateId: ({ entry }) =>
      entry
        .replace(/\\/g, '/')
        .replace(/\/index\.(md|mdx)$/, '')
        .replace(/\.(md|mdx)$/, ''),
  }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string().trim().min(1, 'title は必須です'),
        description: z.string().trim().min(1).optional(),
        publishedAt: jstDateSchema,
        updatedAt: jstDateSchema.optional(),
        tags: z.array(z.enum(TAG_IDS)),
        draft: z.boolean().default(false),
        ogImage: image().optional(),
      })
      .refine((data) => !data.updatedAt || data.updatedAt >= data.publishedAt, {
        message: 'updatedAt は publishedAt 以降の日付にしてください',
        path: ['updatedAt'],
      }),
});

const series = defineCollection({
  loader: jstGlob({
    base: './src/content/series',
    pattern: '**/*.{md,mdx}',
    generateId: ({ entry }) =>
      entry
        .replace(/\\/g, '/')
        .replace(/\/index\.(md|mdx)$/, '')
        .replace(/\.(md|mdx)$/, ''),
  }),
  schema: z
    .object({
      title: z.string().trim().min(1, 'title は必須です'),
      series: z.enum(SERIES_IDS),
      order: z.number().int().positive(),
      publishedAt: jstDateSchema,
      updatedAt: jstDateSchema.optional(),
      description: z.string().trim().min(1).optional(),
      draft: z.boolean().default(false),
    })
    .refine((data) => !data.updatedAt || data.updatedAt >= data.publishedAt, {
      message: 'updatedAt は publishedAt 以降の日付にしてください',
      path: ['updatedAt'],
    }),
});

const til = defineCollection({
  loader: jstGlob({
    base: './src/content/til',
    pattern: '**/*.{md,mdx}',
    generateId: ({ entry }) =>
      entry
        .replace(/\\/g, '/')
        .replace(/\/index\.(md|mdx)$/, '')
        .replace(/\.(md|mdx)$/, ''),
  }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string().trim().min(1, 'title は必須です'),
        description: z.string().trim().min(1).optional(),
        publishedAt: jstDateSchema,
        updatedAt: jstDateSchema.optional(),
        tags: z.array(z.enum(TAG_IDS)).default([]),
        draft: z.boolean().default(false),
        ogImage: image().optional(),
      })
      .refine((data) => !data.updatedAt || data.updatedAt >= data.publishedAt, {
        message: 'updatedAt は publishedAt 以降の日付にしてください',
        path: ['updatedAt'],
      }),
});

export const collections = { posts, series, til };
