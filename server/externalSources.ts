import type { ExternalCatalogItem, ExternalSourceDetail } from '../src/types.ts';
import { validateExternalMediaUrl } from './security.ts';

const SOURCE_ORIGIN = 'https://seriesbiblicas.net';

function decodeHtml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&hellip;/gi, '…')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function absoluteSameSourceUrl(raw: string, base = SOURCE_ORIGIN): string | null {
  try {
    const url = new URL(raw, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (host !== 'seriesbiblicas.net' && !host.endsWith('.seriesbiblicas.net')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function safeFetchHtml(rawUrl: string): Promise<{ html: string; finalUrl: string }> {
  const initial = new URL(rawUrl);
  const host = initial.hostname.toLowerCase();
  if (host !== 'seriesbiblicas.net' && !host.endsWith('.seriesbiblicas.net')) {
    throw new Error('Solo se permite consultar seriesbiblicas.net.');
  }

  let current = rawUrl;
  for (let hop = 0; hop < 5; hop++) {
    const validated = await validateExternalMediaUrl(current);
    const response = await fetch(validated.toString(), {
      headers: { 'User-Agent': 'SMART-CLIP/1.0', Accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location) throw new Error('El sitio devolvió una redirección inválida.');
      current = new URL(location, validated).toString();
      continue;
    }
    if (!response.ok) throw new Error(`El sitio respondió con estado HTTP ${response.status}.`);
    return { html: await response.text(), finalUrl: validated.toString() };
  }
  throw new Error('El catálogo excedió el número permitido de redirecciones.');
}

function inferType(url: string, text: string): 'series' | 'pelicula' | 'otro' {
  const haystack = `${url} ${text}`.toLowerCase();
  if (/\b(temporada|capitulo|episodio|serie|season|episode)\b/.test(haystack)) return 'series';
  if (/pel[ií]cula|movie|subtitulada|subtitled/.test(haystack)) return 'pelicula';
  return 'otro';
}

function isUtilityPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const excluded = ['/sobre-nosotros', '/aviso-legal', '/terminos-y-condiciones', '/privacidad', '/politica-de-cookies', '/donaciones', '/ensenanzas', '/alabanzas', '/devocionales', '/series', '/peliculas', '/wp-admin', '/wp-content', '/wp-json'];
  if (normalized === '/') return true;
  if (excluded.includes(normalized)) return true;
  return /(?:\/page\/|\/tag\/|\/category\/|\/feed\/)/i.test(normalized);
}

export async function fetchExternalCatalog(options: {
  query?: string;
  type?: 'all' | 'series' | 'movies';
  page?: number;
}): Promise<{ items: ExternalCatalogItem[]; sourceUrl: string }> {
  const query = (options.query || '').trim();
  const type = options.type || 'all';
  const page = Math.max(1, Math.min(20, options.page || 1));

  let url = `${SOURCE_ORIGIN}/`;
  if (type === 'series') url = `${SOURCE_ORIGIN}/series/`;
  if (type === 'movies') url = `${SOURCE_ORIGIN}/peliculas/`;
  if (query) url = `${SOURCE_ORIGIN}/?s=${encodeURIComponent(query)}`;
  else if (page > 1) url += `page/${page}/`;

  const { html } = await safeFetchHtml(url);
  const items = new Map<string, ExternalCatalogItem>();
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorPattern.exec(html)) !== null) {
    const href = absoluteSameSourceUrl(match[1]);
    if (!href) continue;
    const parsed = new URL(href);
    if (isUtilityPath(parsed.pathname)) continue;

    const inner = match[2];
    const imageMatch = inner.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i);
    const altMatch = inner.match(/<img[^>]+alt=["']([^"']*)["']/i);
    const title = decodeHtml(inner);
    if (!title) continue;

    const thumbnail = imageMatch?.[1]
      ? absoluteSameSourceUrl(imageMatch[1]) || undefined
      : undefined;

    items.set(href, {
      title: title.replace(/^[#\d♦\s]+/, '').slice(0, 160),
      url: href,
      thumbnail,
      type: inferType(href, title),
    });
  }

  return { items: Array.from(items.values()).slice(0, 60), sourceUrl: url };
}

export async function fetchExternalDetail(rawUrl: string): Promise<ExternalSourceDetail> {
  const initial = new URL(rawUrl);
  const host = initial.hostname.toLowerCase();
  if (host !== 'seriesbiblicas.net' && !host.endsWith('.seriesbiblicas.net')) {
    throw new Error('Solo se admiten páginas de SeriesBiblicas.net.');
  }

  const { html, finalUrl } = await safeFetchHtml(initial.toString());
  const titleMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const imageMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i);

  const languages = new Set<string>();
  const languageLinks = new Map<string, string>();
  const episodes = new Map<string, { title: string; url: string }>();
  const mediaCandidates = new Set<string>();

  const linkPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis;
  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(html)) !== null) {
    const href = absoluteSameSourceUrl(match[1], finalUrl);
    if (!href) continue;
    const text = decodeHtml(match[2]);
    if (!text) continue;

    if (/🇲🇽|Español/i.test(text)) {
      languages.add('Español');
      languageLinks.set('Español', href);
    } else if (/🇧🇷|Português|Portuguese/i.test(text)) {
      languages.add('Portugués');
      languageLinks.set('Portugués', href);
    } else if (/🇺🇸|English|Subtitled/i.test(text)) {
      languages.add('English');
      languageLinks.set('English', href);
    }

    if (/episodio|capítulo|capitulo|temporada|episode|season|^\d{1,3}\s*[.-]/i.test(text)) {
      episodes.set(href, { title: text.slice(0, 180), url: href });
    }
  }

  const mediaPattern = /(?:src|href|file|url)[=:\s]+["']([^"']+\.(?:mp4|m3u8|webm|mov|mkv)(?:\?[^"']*)?)["']/gi;
  while ((match = mediaPattern.exec(html)) !== null) {
    try {
      const candidate = new URL(match[1], finalUrl).toString();
      mediaCandidates.add(candidate);
    } catch {
      // Ignore malformed media URLs.
    }
  }

  return {
    title: decodeHtml(titleMatch?.[1] || 'Contenido de SeriesBiblicas.net'),
    url: finalUrl,
    thumbnail: imageMatch?.[1] ? absoluteSameSourceUrl(imageMatch[1], finalUrl) || undefined : undefined,
    languages: Array.from(languages),
    languageLinks: Object.fromEntries(languageLinks),
    episodes: Array.from(episodes.values()).slice(0, 200),
    mediaCandidates: Array.from(mediaCandidates).slice(0, 30),
    iframeBlocked: true,
  };
}
