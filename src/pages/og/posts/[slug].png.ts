import type { APIRoute, GetStaticPaths } from 'astro';
import { getTag } from '../../../data/tags';
import { ogImageResponse, renderOgImage } from '../../../lib/og';
import { formatDate, getPublishedPosts, type PostEntry } from '../../../lib/posts';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getPublishedPosts();
  return posts.map((post) => ({
    params: { slug: post.id },
    props: { post },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: PostEntry };
  const kicker = post.data.tags
    .slice(0, 4)
    .map((id) => `#${getTag(id).label}`)
    .join('  ');

  const png = await renderOgImage({
    title: post.data.title,
    kicker: kicker || undefined,
    date: formatDate(post.data.publishedAt),
  });
  return ogImageResponse(png);
};
