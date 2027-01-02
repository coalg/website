import type { APIRoute, GetStaticPaths } from 'astro';
import { getAllSeries, type SeriesInfo } from '../../../data/series';
import { ogImageResponse, renderOgImage } from '../../../lib/og';
import { formatDate } from '../../../lib/posts';
import { getPublishedSeriesEpisodes } from '../../../lib/series';

export const getStaticPaths: GetStaticPaths = async () => {
  const paths = [];
  for (const series of getAllSeries()) {
    if (series.standalone) {
      const episodes = await getPublishedSeriesEpisodes(series.id);
      if (episodes.length === 0) continue;
      paths.push({
        params: { series: series.id },
        props: { series, date: formatDate(episodes[0].data.publishedAt) },
      });
    } else {
      paths.push({
        params: { series: series.id },
        props: { series },
      });
    }
  }
  return paths;
};

export const GET: APIRoute = async ({ props }) => {
  const { series, date } = props as { series: SeriesInfo; date?: string };
  const png = await renderOgImage({
    title: series.title,
    kicker: series.standalone ? 'TRANSLATION' : 'SERIES',
    subtitle: series.description,
    date,
  });
  return ogImageResponse(png);
};
