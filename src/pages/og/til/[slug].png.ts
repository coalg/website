import type { APIRoute, GetStaticPaths } from 'astro';
import { getTag } from '../../../data/tags';
import { ogImageResponse, renderOgImage } from '../../../lib/og';
import { formatDate } from '../../../lib/posts';
import { getPublishedTils, type TilEntry } from '../../../lib/til';

export const getStaticPaths: GetStaticPaths = async () => {
  const entries = await getPublishedTils();
  return entries.map((entry) => ({
    params: { slug: entry.id },
    props: { entry },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { entry } = props as { entry: TilEntry };
  const tagText = entry.data.tags
    .slice(0, 4)
    .map((id) => `#${getTag(id).label}`)
    .join('  ');
  const kicker = tagText ? `TIL  ·  ${tagText}` : 'TIL';

  const png = await renderOgImage({
    title: entry.data.title,
    kicker,
    date: formatDate(entry.data.publishedAt),
  });
  return ogImageResponse(png);
};
