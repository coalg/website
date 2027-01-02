import { getCollection, type CollectionEntry } from 'astro:content';
import { getSeries, type SeriesId } from '../data/series';
import { isEntryPublished } from './publish';

export type SeriesEpisodeEntry = CollectionEntry<'series'>;

export async function getPublishedSeriesEpisodes(
  seriesId?: SeriesId
): Promise<SeriesEpisodeEntry[]> {
  const now = new Date();
  const entries = await getCollection('series', ({ data }) => {
    if (import.meta.env.PROD && !isEntryPublished(data, now)) {
      return false;
    }
    if (seriesId && data.series !== seriesId) {
      return false;
    }
    return true;
  });

  return entries.sort((a, b) => {
    if (a.data.series !== b.data.series) {
      return String(a.data.series).localeCompare(String(b.data.series), 'en');
    }
    if (a.data.order !== b.data.order) {
      return a.data.order - b.data.order;
    }
    return a.id.localeCompare(b.id, 'en');
  });
}

export function getEpisodeSlug(entry: SeriesEpisodeEntry): string {
  const prefix = `${entry.data.series}/`;
  return entry.id.startsWith(prefix) ? entry.id.slice(prefix.length) : entry.id;
}

export function getEpisodeUrl(entry: SeriesEpisodeEntry): string {
  if (getSeries(entry.data.series).standalone) {
    return `/series/${entry.data.series}/`;
  }
  return `/series/${entry.data.series}/${getEpisodeSlug(entry)}/`;
}
