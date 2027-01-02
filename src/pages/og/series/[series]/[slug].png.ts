import type { APIRoute, GetStaticPaths } from 'astro';
import { getSeries } from '../../../../data/series';
import { ogImageResponse, renderOgImage } from '../../../../lib/og';
import { formatDate } from '../../../../lib/posts';
import {
  getEpisodeSlug,
  getPublishedSeriesEpisodes,
  type SeriesEpisodeEntry,
} from '../../../../lib/series';

export const getStaticPaths: GetStaticPaths = async () => {
  const episodes = await getPublishedSeriesEpisodes();
  return episodes
    .filter((episode) => !getSeries(episode.data.series).standalone)
    .map((episode) => ({
    params: {
      series: episode.data.series,
      slug: getEpisodeSlug(episode),
    },
    props: { episode },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { episode } = props as { episode: SeriesEpisodeEntry };
  const series = getSeries(episode.data.series);

  const png = await renderOgImage({
    title: episode.data.title,
    kicker: `${series.title} · 第 ${episode.data.order} 回`,
    date: formatDate(episode.data.publishedAt),
  });
  return ogImageResponse(png);
};
