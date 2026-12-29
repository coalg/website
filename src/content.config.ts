import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { TAG_IDS } from './data/tags';
import { SERIES_IDS } from './data/series';

const posts = defineCollection({
  loader: glob({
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
        publishedAt: z.coerce.date(),
        updatedAt: z.coerce.date().optional(),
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
  loader: glob({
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
      publishedAt: z.coerce.date(),
      updatedAt: z.coerce.date().optional(),
      description: z.string().trim().min(1).optional(),
      draft: z.boolean().default(false),
    })
    .refine((data) => !data.updatedAt || data.updatedAt >= data.publishedAt, {
      message: 'updatedAt は publishedAt 以降の日付にしてください',
      path: ['updatedAt'],
    }),
});

const til = defineCollection({
  loader: glob({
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
        publishedAt: z.coerce.date(),
        updatedAt: z.coerce.date().optional(),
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
