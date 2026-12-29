import type { APIRoute } from 'astro';
import { SITE } from '../config';
import { extractExcerpt, getPublishedPosts } from '../lib/posts';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = async ({ site }) => {
  const baseUrl = (site ?? new URL(SITE.url)).toString().replace(/\/$/, '');
  const posts = await getPublishedPosts();

  const updatedDates = posts.map((p) => (p.data.updatedAt ?? p.data.publishedAt).getTime());
  const feedUpdated =
    updatedDates.length > 0 ? new Date(Math.max(...updatedDates)).toISOString() : new Date().toISOString();

  const entries = posts
    .map((post) => {
      const url = `${baseUrl}/posts/${post.id}/`;
      const published = post.data.publishedAt.toISOString();
      const updated = (post.data.updatedAt ?? post.data.publishedAt).toISOString();
      const categories = post.data.tags
        .map((tag) => `    <category term="${escapeXml(tag)}" />`)
        .join('\n');

      const summary = post.data.description ?? (extractExcerpt(post.body) || post.data.title);
      return [
        '  <entry>',
        `    <title>${escapeXml(post.data.title)}</title>`,
        `    <id>${escapeXml(url)}</id>`,
        `    <link href="${escapeXml(url)}" rel="alternate" type="text/html" />`,
        `    <published>${published}</published>`,
        `    <updated>${updated}</updated>`,
        `    <summary type="text">${escapeXml(summary)}</summary>`,
        categories,
        '  </entry>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(SITE.lang)}">
  <title>${escapeXml(SITE.title)}</title>
  <subtitle>${escapeXml(SITE.description)}</subtitle>
  <id>${escapeXml(`${baseUrl}/`)}</id>
  <link href="${escapeXml(`${baseUrl}/atom.xml`)}" rel="self" type="application/atom+xml" />
  <link href="${escapeXml(`${baseUrl}/`)}" rel="alternate" type="text/html" />
  <updated>${feedUpdated}</updated>
  <author>
    <name>${escapeXml(SITE.author.name)}</name>
  </author>
${entries}
</feed>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
    },
  });
};
