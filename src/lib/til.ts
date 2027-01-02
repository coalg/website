import { getCollection, type CollectionEntry } from 'astro:content';
import type { TagId } from '../data/tags';
import { isEntryPublished } from './publish';

export type TilEntry = CollectionEntry<'til'>;

export async function getPublishedTils(): Promise<TilEntry[]> {
  const now = new Date();
  const entries = await getCollection('til', ({ data }) => {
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

export async function getTilsByTag(tagId: TagId): Promise<TilEntry[]> {
  const entries = await getPublishedTils();
  return entries.filter((entry) => entry.data.tags.includes(tagId));
}

export function getTilUrl(entry: TilEntry): string {
  return `/til/${entry.id}/`;
}
