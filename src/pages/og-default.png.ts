import type { APIRoute } from 'astro';
import { SITE } from '../config';
import { ogImageResponse, renderOgImage } from '../lib/og';

export const GET: APIRoute = async () => {
  const png = await renderOgImage({ title: SITE.title });
  return ogImageResponse(png);
};
