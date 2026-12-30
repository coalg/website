import type { APIRoute, GetStaticPaths } from 'astro';
import { getAllSeries, type SeriesInfo } from '../../../data/series';
import { ogImageResponse, renderOgImage } from '../../../lib/og';

export const getStaticPaths: GetStaticPaths = () => {
  return getAllSeries().map((series) => ({
    params: { series: series.id },
    props: { series },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { series } = props as { series: SeriesInfo };
  const png = await renderOgImage({
    title: series.title,
    kicker: 'SERIES',
    subtitle: series.description,
  });
  return ogImageResponse(png);
};
