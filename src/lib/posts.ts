import { getCollection, type CollectionEntry } from 'astro:content';
import type { TagId } from '../data/tags';
import {
  formatDateJst,
  formatDateTimeJst,
  getJstYear,
  isEntryPublished,
  isScheduled,
} from './publish';

export { formatDateTimeJst, isScheduled };

export type PostEntry = CollectionEntry<'posts'>;

export interface ArchiveItem {
  href: string;
  title: string;
  publishedAt: Date;
  draft?: boolean;
}

export interface ArchiveYearGroup {
  year: number;
  items: ArchiveItem[];
}

export interface PostYearGroup {
  year: number;
  posts: PostEntry[];
}

export async function getPublishedPosts(): Promise<PostEntry[]> {
  const now = new Date();
  const entries = await getCollection('posts', ({ data }) => {
    if (import.meta.env.PROD) {
      return isEntryPublished(data, now);
    }
    return true;
  });

  return entries.sort((a, b) => {
    const timeDiff = b.data.publishedAt.getTime() - a.data.publishedAt.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id, 'en');
  });
}

export async function getPostsByTag(tagId: TagId): Promise<PostEntry[]> {
  const posts = await getPublishedPosts();
  return posts.filter((post) => post.data.tags.includes(tagId));
}

export function groupItemsByYear(items: ArchiveItem[]): ArchiveYearGroup[] {
  const groups = new Map<number, ArchiveItem[]>();

  for (const item of items) {
    const year = getJstYear(item.publishedAt);
    const list = groups.get(year);
    if (list) {
      list.push(item);
    } else {
      groups.set(year, [item]);
    }
  }

  return Array.from(groups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, items: list }));
}

export function groupPostsByYear(posts: PostEntry[]): PostYearGroup[] {
  const groups = new Map<number, PostEntry[]>();

  for (const post of posts) {
    const year = getJstYear(post.data.publishedAt);
    const list = groups.get(year);
    if (list) {
      list.push(post);
    } else {
      groups.set(year, [post]);
    }
  }

  return Array.from(groups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, posts: list }));
}

/**
 * 本文に KaTeX 数式（$...$ または $$...$$）が含まれるかを簡易判定する。
 * コードブロック・インラインコード内の `$` は除外する。
 */
export function hasMathContent(body: string | undefined): boolean {
  if (!body) return false;
  const withoutCode = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
  return /\$\$[\s\S]+?\$\$|(?<!\\)\$[^$\n]+?\$/.test(withoutCode);
}

/**
 * frontmatter の description を省略したときに、
 * OGP meta / Atom summary 用のプレーンテキスト抜粋を本文から自動生成する。
 */
export function extractExcerpt(body: string | undefined, maxLength = 140): string {
  if (!body) return '';

  const cleaned = body
    .replace(/^\s*(?:import|export)\s+.*$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/^\s*\[\^[^\]]+\]:.*$/gm, ' ')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+.*$/gm, ' ')
    .replace(/^\s*>\s?/gm, ' ')
    .replace(/^\s*[-*+]\s+/gm, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/[*_~]+/g, '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength).trimEnd()}…`;
}

/**
 * 表示用の日付は JST (+09:00) 基準で YYYY-MM-DD に整形する。
 */
export function formatDate(date: Date): string {
  return formatDateJst(date);
}

export function formatIsoDate(date: Date): string {
  return date.toISOString();
}
