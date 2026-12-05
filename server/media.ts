import { createWriteStream } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { v4 as uuidv4 } from 'uuid';
import type {
  CutConfig,
  UrlAnalysisResult,
  VideoClip,
  VideoMetadata,
} from '../src/types.ts';
import {
  resolveSafePath,
  runBinary,
  sanitizeFilename,
  validateExternalMediaUrl,
} from './security.ts';
import {
  findSourceFile,
  getProjectById,
  getProjectDirs,
  updateProject,
} from './storage.ts';
import { cuesToAss } from './subtitles.ts';

interface FfprobeOutput {
  format?: {
    duration?: string;
    size?: string;
    format_name?: string;
    tags?: Record<string, string>;
  };
  streams?: Array<{
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    r_frame_rate?: string;
    avg_frame_rate?: string;
  }>;
}

function parseFrameRate(rateStr?: string): number {
  if (!rateStr) return 30;
  const [numStr, denStr] = rateStr.split('/');
  const num = Number(numStr);
  const den = Number(denStr || '1');
  if (!num || !den) return 30;
  return Number((num / den).toFixed(2));
}

function getQualityLabel(height: number): string {
  if (height >= 2160) return '4K UHD (2160p)';
  if (height >= 1440) return '2K QHD (1440p)';
  if (height >= 1080) return 'Full HD (1080p)';
  if (height >= 720) return 'HD (720p)';
  if (height >= 480) return 'SD (480p)';
  if (height > 0) return `${height}p`;
  return 'Calidad original';
}

export async function probeVideo(filePathOrUrl: string, fallbackTitle?: string): Promise<VideoMetadata> {
  const res = await runBinary(
    'ffprobe',
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePathOrUrl,
    ],
    { timeoutMs: 30000 },
  );

  if (res.code !== 0 || !res.stdout.trim()) {
    throw new Error('No se pudieron leer los metadatos del video con FFprobe.');
  }

  const parsed = JSON.parse(res.stdout) as FfprobeOutput;
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error('El archivo no contiene una pista de video válida.');
  }

  const durationSec = Math.max(0, Number(parsed.format?.duration ?? 0));
  const sizeBytes = Math.max(0, Number(parsed.format?.size ?? 0));
  const width = Number(videoStream.width ?? 0);
  const height = Number(videoStream.height ?? 0);
  const fps = parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate);
  const rawFormat = (parsed.format?.format_name ?? 'mp4').split(',')[0].toUpperCase();
  const tagTitle = parsed.format?.tags?.title || parsed.format?.tags?.TITLE;
  const basename = path.basename(filePathOrUrl.split('?')[0]);

  return {
    title: sanitizeFilename(tagTitle || fallbackTitle || basename || 'Video', 'Video'),
    filename: basename,
    durationSec,
    width,
    height,
    qualityLabel: getQualityLabel(height),
    format: rawFormat,
    videoCodec: videoStream.codec_name ?? 'unknown',
    audioCodec: audioStream?.codec_name ?? '',
    fps,
    sizeBytes,
    hasAudio: Boolean(audioStream),
  };
}

export async function generateThumbnail(
  videoPath: string,
  outputPath: string,
  timestampSec: number,
): Promise<boolean> {
  const safeTs = Math.max(0, timestampSec).toFixed(2);
  const res = await runBinary(
    'ffmpeg',
    [
      '-y',
      '-ss',
      safeTs,
      '-i',
      videoPath,
      '-vframes',
      '1',
      '-q:v',
      '3',
      '-vf',
      'scale=480:-2',
      outputPath,
    ],
    { timeoutMs: 20000 },
  );
  return res.code === 0;
}

async function safeFetchWithRedirects(
  initialUrl: string,
  options: RequestInit,
  maxRedirects = 4,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateExternalMediaUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      ...options,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!loc) {
        throw new Error('Redirección inválida al consultar el enlace.');
      }
      currentUrl = new URL(loc, validated).toString();
      continue;
    }
    return { response, finalUrl: validated.toString() };
  }
  throw new Error('Demasiadas redirecciones al analizar el enlace.');
}

function cleanMediaUrl(rawUrl: string): string {
  let candidate = rawUrl.trim()
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '')
    .replace(/&#x22;/gi, '')
    .replace(/&#34;/gi, '')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&quot/gi, '')
    .replace(/^['"\[]+/, '')
    .replace(/[)'"\],;]+$/, '')
    .replace(/\s+/g, '');

  if (candidate.includes(',')) candidate = candidate.slice(0, candidate.indexOf(','));

  const urlMatch = candidate.match(/^https?:\/\/[^\s]+/i);
  if (urlMatch) candidate = urlMatch[0];

  try {
    const url = new URL(candidate);
    return url.toString();
  } catch {
    return '';
  }
}

function inferTitleFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const lastPart = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
    const withoutExt = lastPart.replace(/\.[a-z0-9]{2,5}$/i, '');
    return sanitizeFilename(decodeURIComponent(withoutExt).replace(/[-_]+/g, ' '), 'Video desde enlace');
  } catch {
    return 'Video desde enlace';
  }
}

function extractMetaVideoFromHtml(html: string, baseUrl: string): {
  title?: string;
  mediaUrl?: string;
  mediaCandidates: string[];
  embedCandidates: string[];
} {
  const titleMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([^<]+)<\/title>/i);

  const decoded = html
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/&amp;/gi, '&')
    .replace(/&#x2f;/gi, '/')
    .replace(/&#47;/g, '/')
    .replace(/&quot;/gi, '"');

  const candidates = new Set<string>();
  const embeds = new Set<string>();

  const addCandidate = (raw: string | undefined) => {
    if (!raw) return;
    const cleaned = cleanMediaUrl(raw);
    if (!cleaned) return;
    try {
      const url = new URL(cleaned);
      const host = url.hostname.toLowerCase();
      if (
        /\.(?:mp4|m3u8|webm|mov|mkv)(?:\?|$)/i.test(url.toString()) ||
        host.includes('vkuser.net') ||
        host.includes('okcdn.') ||
        host.includes('ok.ru') ||
        url.pathname.includes('/video.m3u8')
      ) candidates.add(url.toString());
    } catch {
      // Ignore malformed or unresolved relative values.
    }
  };

  const hlsMatch = decoded.match(/["']hlsManifestUrl["']\s*:\s*["']([^"']+)/i);
  if (hlsMatch?.[1]) addCandidate(hlsMatch[1].replace(/\\u0026/gi, '&').replace(/\\\//g, '/'));

  const fullVideoMatch = decoded.match(/["']name["']\s*:\s*["']full["'][^}]*?["']url["']\s*:\s*["']([^"']+)/i);
  if (fullVideoMatch?.[1]) addCandidate(fullVideoMatch[1].replace(/\\u0026/gi, '&').replace(/\\\//g, '/'));

  const ogVideoMatch = decoded.match(/<meta[^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/i);
  addCandidate(ogVideoMatch?.[1]);

  const sourcePattern = /<(?:source|video)[^>]+(?:src|data-src|data-video-src)=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = sourcePattern.exec(decoded)) !== null) addCandidate(match[1]);

  const iframePattern = /<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi;
  while ((match = iframePattern.exec(decoded)) !== null) {
    try { embeds.add(new URL(match[1], baseUrl).toString()); } catch { /* ignore */ }
  }

  const okEmbedPattern = /https?:\\?\/\\?\/ok\.ru\\?\/videoembed\\?\/([0-9]+)|https?:\/\/ok\.ru\/videoembed\/([0-9]+)/gi;
  while ((match = okEmbedPattern.exec(decoded)) !== null) {
    const id = match[1] || match[2];
    if (id) embeds.add(`https://ok.ru/videoembed/${id}`);
  }

  const absolutePattern = /https?:\\?\/\\?\/[^\s"'<>&]+(?:\.(?:mp4|m3u8|webm|mov|mkv)|vkuser\.net|okcdn\.[^\s"'<>&]+)/gi;
  while ((match = absolutePattern.exec(decoded)) !== null) addCandidate(match[0].replace(/[),;]+$/, ''));

  const signedMediaPattern = new RegExp("https?://[^\"'\\s<>]+(?:vkuser\\.net|video\\.m3u8)[^\"'\\s<>]*", 'gi');
  while ((match = signedMediaPattern.exec(decoded)) !== null) addCandidate(match[0].replace(/[),;]+$/, ''));

  const escapedUrlPattern = /https?:\\?\/\\?\/[^"'\s]+/gi;
  while ((match = escapedUrlPattern.exec(decoded)) !== null) addCandidate(match[0].replace(/[),;]+$/, ''));

  const firstCandidate = candidates.values().next().value as string | undefined;
  return {
    title: titleMatch?.[1]?.trim(),
    mediaUrl: firstCandidate,
    mediaCandidates: Array.from(candidates).slice(0, 30),
    embedCandidates: Array.from(embeds).slice(0, 10),
  };
}

export async function analyzeExternalUrl(rawUrl: string): Promise<UrlAnalysisResult> {
  const cleanedUrl = cleanMediaUrl(rawUrl);
  if (!cleanedUrl) {
    throw new Error('El enlace ingresado no contiene una URL válida.');
  }
  rawUrl = cleanedUrl;

  const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'SMART-CLIP/1.0',
      Referer: 'https://seriesbiblicas.net/',
      Accept: '*/*',
    },
  });

  if (!response.ok && response.status !== 206) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`El servidor remoto respondió con estado HTTP ${response.status}.`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const contentRange = response.headers.get('content-range');
  const contentLengthHeader = response.headers.get('content-length');
  let sizeBytes: number | null = null;
  if (contentRange) {
    const totalMatch = contentRange.match(/\/(\d+)$/);
    if (totalMatch) sizeBytes = Number(totalMatch[1]);
  } else if (contentLengthHeader) {
    sizeBytes = Number(contentLengthHeader);
  }

  let candidateUrl = finalUrl;
  let detectedTitle = inferTitleFromUrl(finalUrl);

  if (contentType.includes('text/html')) {
    const reader = response.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder();
      let received = 0;
      while (received < 262144) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
      await reader.cancel().catch(() => undefined);
    }

    const extracted = extractMetaVideoFromHtml(html, finalUrl);
    if (extracted.title) detectedTitle = sanitizeFilename(extracted.title, detectedTitle);

    for (const embedUrl of extracted.embedCandidates) {
      try {
        const embedResult = await safeFetchWithRedirects(embedUrl, {
          method: 'GET',
          headers: { 'User-Agent': 'SMART-CLIP/1.0', Range: 'bytes=0-65535' },
        });
        if (embedResult.response.ok) {
          const embedHtml = await embedResult.response.text().catch(() => '');
          const embedExtracted = extractMetaVideoFromHtml(embedHtml, embedResult.finalUrl);
          for (const candidate of embedExtracted.mediaCandidates) {
            extracted.mediaCandidates.push(candidate);
          }
          if (!extracted.mediaUrl && embedExtracted.mediaUrl) {
            extracted.mediaUrl = embedExtracted.mediaUrl;
          }
        } else {
          await embedResult.response.body?.cancel().catch(() => undefined);
        }
      } catch {
        // Un iframe protegido o inaccesible se deja sin intentar evadir su protección.
      }
    }

    if (extracted.mediaUrl && /\.(mp4|mov|mkv|webm|m3u8)(\?|$)/i.test(extracted.mediaUrl)) {
      const redirected = await safeFetchWithRedirects(extracted.mediaUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023', 'User-Agent': 'SMART-CLIP/1.0' },
      });
      await redirected.response.body?.cancel().catch(() => undefined);
      candidateUrl = redirected.finalUrl;
    } else if (extracted.mediaCandidates.length > 0) {
      let foundMedia = false;
      for (const mediaCandidate of extracted.mediaCandidates) {
        if (!/\.(?:mp4|mov|mkv|webm|m3u8)(?:\?|$)/i.test(mediaCandidate)) continue;
        try {
          const redirected = await safeFetchWithRedirects(mediaCandidate, {
            method: 'GET',
            headers: { Range: 'bytes=0-1023', 'User-Agent': 'SMART-CLIP/1.0' },
          });
          const candidateType = (redirected.response.headers.get('content-type') || '').toLowerCase();
          const candidateUrlValue = redirected.finalUrl;
          await redirected.response.body?.cancel().catch(() => undefined);
          if (
            redirected.response.status === 206 ||
            redirected.response.status === 200 ||
            candidateType.startsWith('video/') ||
            candidateType.includes('mpegurl') ||
            /\.(?:mp4|mov|mkv|webm|m3u8)(?:\?|$)/i.test(candidateUrlValue)
          ) {
            candidateUrl = candidateUrlValue;
            foundMedia = true;
            break;
          }
        } catch {
          // Probar el siguiente enlace directo anunciado por la página.
        }
      }
      if (!foundMedia) {
        return {
          valid: true,
          url: finalUrl,
          title: detectedTitle,
          format: 'Página web',
          qualityLabel: 'No expone flujo directo',
          durationSec: null,
          sizeBytes: null,
          supportsDirectDownload: false,
          availableQualities: [],
          notice:
            'No se encontró una fuente MP4, M3U8 o multimedia directa públicamente verificable. El contenido puede estar protegido o reproducirse desde un reproductor externo. SMART CLIP no evadirá DRM ni restricciones; abre la página oficial para usar sus opciones autorizadas o pega aquí un enlace directo que tengas permiso de descargar.',
        };
      }
    } else {
      return {
        valid: true,
        url: finalUrl,
        title: detectedTitle,
        format: 'Página web',
        qualityLabel: 'No expone flujo directo',
        durationSec: null,
        sizeBytes: null,
        supportsDirectDownload: false,
        availableQualities: [],
        notice:
          'No se encontró una fuente MP4, M3U8 o multimedia directa públicamente verificable. El contenido puede estar protegido o reproducirse desde un reproductor externo. SMART CLIP no evadirá DRM ni restricciones; abre la página oficial para usar sus opciones autorizadas o pega aquí un enlace directo que tengas permiso de descargar.',
      };
    }
  } else {
    await response.body?.cancel().catch(() => undefined);
  }

  try {
    const meta = await probeVideo(candidateUrl, detectedTitle);
    const extMatch = candidateUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
    const format = extMatch ? extMatch[1].toUpperCase() : meta.format;
    return {
      valid: true,
      url: candidateUrl,
      title: meta.title || detectedTitle,
      format,
      qualityLabel: meta.qualityLabel,
      durationSec: meta.durationSec,
      sizeBytes: sizeBytes ?? (meta.sizeBytes || null),
      supportsDirectDownload: true,
      availableQualities: [
        {
          label: `${meta.qualityLabel} (${format})`,
          url: candidateUrl,
          format,
        },
      ],
    };
  } catch {
    if (contentType.startsWith('video/') || /\.(mp4|mov|mkv|avi|webm|m3u8)(\?|$)/i.test(candidateUrl)) {
      const extMatch = candidateUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
      const format = extMatch ? extMatch[1].toUpperCase() : 'MP4';
      return {
        valid: true,
        url: candidateUrl,
        title: detectedTitle,
        format,
        qualityLabel: 'Calidad original',
        durationSec: null,
        sizeBytes,
        supportsDirectDownload: true,
        availableQualities: [
          {
            label: `Original (${format})`,
            url: candidateUrl,
            format,
          },
        ],
      };
    }
    throw new Error(
      'El enlace no apunta a un video compatible ni expone un archivo multimedia directo.',
    );
  }
}

export async function downloadExternalVideo(projectId: string, rawUrl: string): Promise<void> {
  const dirs = getProjectDirs(projectId);
  rawUrl = cleanMediaUrl(rawUrl);
  if (!rawUrl) {
    await updateProject(projectId, (p) => ({
      ...p,
      status: 'error',
      errorMessage: 'El enlace de descarga está incompleto o contiene datos del reproductor mezclados.',
      progress: { phase: 'idle', percent: 0, currentClip: 0, totalClips: 0, message: 'Enlace multimedia inválido' },
    }));
    return;
  }

  await updateProject(projectId, (p) => ({
    ...p,
    status: 'downloading',
    errorMessage: undefined,
    progress: {
      phase: 'downloading',
      percent: 2,
      currentClip: 0,
      totalClips: 0,
      message: 'Conectando con el servidor de origen...',
    },
  }));

  try {
    const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'SMART-CLIP/1.0',
        Referer: 'https://seriesbiblicas.net/',
        Accept: '*/*',
      },
    });

    if (!response.ok || !response.body) {
      throw new Error(`No se pudo descargar el video (HTTP ${response.status}).`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHls =
      finalUrl.toLowerCase().includes('.m3u8') ||
      contentType.includes('mpegurl');

    let ext = 'mp4';
    if (!isHls) {
      const urlExt = finalUrl.split('?')[0].match(/\.(mp4|mkv|mov|avi|webm|m4v)$/i)?.[1];
      if (urlExt) ext = urlExt.toLowerCase();
      else if (contentType.includes('webm')) ext = 'webm';
      else if (contentType.includes('quicktime')) ext = 'mov';
      else if (contentType.includes('matroska')) ext = 'mkv';
    }

    const sourcePath = resolveSafePath(dirs.root, `source.${ext}`);

    if (isHls) {
      await response.body.cancel().catch(() => undefined);
      await updateProject(projectId, (p) => ({
        ...p,
        progress: {
          phase: 'downloading',
          percent: 15,
          currentClip: 0,
          totalClips: 0,
          message: 'Descargando flujo HLS autorizado...',
        },
      }));
      let hlsDurationSec = 0;
      try {
        const hlsMetadata = await probeVideo(finalUrl, 'Flujo HLS');
        hlsDurationSec = hlsMetadata.durationSec;
      } catch {
        hlsDurationSec = 0;
      }

      const hlsRes = await runBinary('ffmpeg', [
        '-y',
        '-headers',
        'Referer: https://seriesbiblicas.net/\r\nUser-Agent: SMART-CLIP/1.0\r\n',
        '-i',
        finalUrl,
        '-c',
        'copy',
        '-bsf:a',
        'aac_adtstoasc',
        sourcePath,
      ], {
        onStderrLine: (line) => {
          if (hlsDurationSec <= 0) return;
          const timeMatch = line.match(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)?/);
          if (!timeMatch) return;
          const processedSec =
            Number(timeMatch[1]) * 3600 +
            Number(timeMatch[2]) * 60 +
            Number(timeMatch[3] || 0);
          const percent = Math.min(92, 15 + Math.round((processedSec / hlsDurationSec) * 77));
          void updateProject(projectId, (p) => ({
            ...p,
            progress: {
              phase: 'downloading',
              percent,
              currentClip: 0,
              totalClips: 0,
              message: `Descargando flujo HLS autorizado... ${percent}%`,
            },
          }));
        },
      });
      if (hlsRes.code !== 0) {
        throw new Error('Error al descargar el flujo HLS.');
      }
    } else {
      const totalBytes = Number(response.headers.get('content-length') || 0);
      let downloadedBytes = 0;
      let lastReportAt = Date.now();

      const fileStream = createWriteStream(sourcePath);
      const nodeStream = Readable.fromWeb(response.body as unknown as import('stream/web').ReadableStream);

      await new Promise<void>((resolve, reject) => {
        nodeStream.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.byteLength;
          const now = Date.now();
          if (now - lastReportAt > 400) {
            lastReportAt = now;
            const pct = totalBytes > 0 ? Math.min(92, Math.round((downloadedBytes / totalBytes) * 90)) : 45;
            void updateProject(projectId, (p) => ({
              ...p,
              progress: {
                phase: 'downloading',
                percent: pct,
                currentClip: 0,
                totalClips: 0,
                message:
                  totalBytes > 0
                    ? `Descargando: ${(downloadedBytes / 1048576).toFixed(1)} MB de ${(totalBytes / 1048576).toFixed(1)} MB`
                    : `Descargando: ${(downloadedBytes / 1048576).toFixed(1)} MB`,
              },
            }));
          }
        });
        nodeStream.on('error', reject);
        fileStream.on('error', reject);
        fileStream.on('finish', resolve);
        nodeStream.pipe(fileStream);
      });
    }

    await finalizeSourceVideo(projectId, sourcePath);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al descargar el video.';
    await updateProject(projectId, (p) => ({
      ...p,
      status: 'error',
      errorMessage: message,
      progress: {
        phase: 'idle',
        percent: 0,
        currentClip: 0,
        totalClips: 0,
        message,
      },
    }));
  }
}

export async function finalizeSourceVideo(
  projectId: string,
  sourcePath: string,
  originalFilename?: string,
): Promise<VideoMetadata> {
  const dirs = getProjectDirs(projectId);
  const project = getProjectById(projectId);
  const fallbackTitle = originalFilename
    ? originalFilename.replace(/\.[^.]+$/, '')
    : project?.title;

  await updateProject(projectId, (p) => ({
    ...p,
    progress: {
      phase: 'probing',
      percent: 95,
      currentClip: 0,
      totalClips: 0,
      message: 'Analizando duración, códecs y resolución con FFprobe...',
    },
  }));

  const meta = await probeVideo(sourcePath, fallbackTitle);
  const stat = await fs.stat(sourcePath);
  meta.sizeBytes = stat.size;
  if (originalFilename) meta.filename = originalFilename;

  const posterPath = resolveSafePath(dirs.thumbsDir, 'poster.jpg');
  const previewTs = meta.durationSec > 4 ? Math.min(meta.durationSec * 0.1, 15) : 0;
  await generateThumbnail(sourcePath, posterPath, previewTs);

  await updateProject(projectId, (p) => ({
    ...p,
    title: p.title === 'Video sin título' || !p.title ? meta.title : p.title,
    status: 'ready',
    errorMessage: undefined,
    metadata: meta,
    cutConfig: {
      ...p.cutConfig,
      rangeStartSec: 0,
      rangeEndSec: Math.floor(meta.durationSec),
    },
    progress: {
      phase: 'idle',
      percent: 100,
      currentClip: 0,
      totalClips: 0,
      message: 'Video listo para cortar',
    },
  }));

  return meta;
}

export function buildClipWindows(
  totalDurationSec: number,
  cutConfig: CutConfig,
): Array<{ index: number; startSec: number; endSec: number }> {
  const clipDur = Math.max(5, Math.round(cutConfig.clipDurationSec));
  const startBound =
    cutConfig.mode === 'range'
      ? Math.max(0, Math.min(totalDurationSec - 1, cutConfig.rangeStartSec))
      : 0;
  const endBound =
    cutConfig.mode === 'range'
      ? Math.max(startBound + 1, Math.min(totalDurationSec, cutConfig.rangeEndSec || totalDurationSec))
      : totalDurationSec;

  const windows: Array<{ index: number; startSec: number; endSec: number }> = [];
  let cursor = startBound;
  let index = 1;

  while (cursor < endBound - 0.25) {
    const nextEnd = Math.min(endBound, cursor + clipDur);
    if (nextEnd - cursor < 0.5 && windows.length > 0) {
      windows[windows.length - 1].endSec = Number(endBound.toFixed(2));
      break;
    }
    windows.push({
      index,
      startSec: Number(cursor.toFixed(2)),
      endSec: Number(nextEnd.toFixed(2)),
    });
    cursor = nextEnd;
    index += 1;
  }

  return windows;
}

export async function runSplitJob(projectId: string, cutConfig: CutConfig): Promise<void> {
  const project = getProjectById(projectId);
  if (!project || !project.metadata) throw new Error('El proyecto aún no tiene un video listo para procesar.');

  const sourcePath = await findSourceFile(projectId);
  if (!sourcePath) throw new Error('No se encontró el archivo de video en el servidor.');

  const dirs = getProjectDirs(projectId);
  const windows = buildClipWindows(project.metadata.durationSec, cutConfig);
  if (windows.length === 0) throw new Error('El intervalo seleccionado es demasiado corto para generar fragmentos.');

  const existingClips = await fs.readdir(dirs.clipsDir).catch(() => []);
  for (const f of existingClips) await fs.rm(resolveSafePath(dirs.clipsDir, f), { force: true });
  const existingThumbs = await fs.readdir(dirs.thumbsDir).catch(() => []);
  for (const f of existingThumbs) if (f !== 'poster.jpg') await fs.rm(resolveSafePath(dirs.thumbsDir, f), { force: true });

  const shouldBurnSubs = cutConfig.burnSubtitles && project.subtitles.length > 0;

  await updateProject(projectId, (p) => ({
    ...p,
    status: 'processing',
    errorMessage: undefined,
    cutConfig,
    clips: [],
    progress: {
      phase: 'cutting', percent: 2, currentClip: 0, totalClips: windows.length,
      message: `Iniciando división en ${windows.length} fragmentos...`,
    },
  }));

  try {
    const canStreamCopyVideo = ['h264', 'hevc', 'h265'].includes(project.metadata.videoCodec.toLowerCase());
    const canStreamCopyAudio = !project.metadata.hasAudio || ['aac', 'mp3'].includes(project.metadata.audioCodec.toLowerCase());
    const useFastCopy = cutConfig.encodingMode === 'fast_copy' && !shouldBurnSubs && canStreamCopyVideo;
    const generatedClips: VideoClip[] = [];

    if (useFastCopy) {
      await updateProject(projectId, (p) => ({
        ...p,
        progress: {
          phase: 'cutting', percent: 15, currentClip: 0, totalClips: windows.length,
          message: 'Dividiendo rápidamente sin recodificar el video...',
        },
      }));

      const segmentPattern = resolveSafePath(dirs.clipsDir, 'seg_%04d.mp4');
      const args: string[] = ['-y'];
      if (cutConfig.mode === 'range') {
        const rangeLen = Math.max(1, cutConfig.rangeEndSec - cutConfig.rangeStartSec);
        args.push('-ss', String(cutConfig.rangeStartSec), '-t', String(rangeLen));
      }
      args.push('-i', sourcePath, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'copy', '-c:a', canStreamCopyAudio ? 'copy' : 'aac', ...(canStreamCopyAudio ? [] : ['-b:a', '192k']), '-f', 'segment', '-segment_time', String(Math.max(5, Math.round(cutConfig.clipDurationSec))), '-reset_timestamps', '1', '-avoid_negative_ts', 'make_zero', segmentPattern);

      const segRes = await runBinary('ffmpeg', args);
      if (segRes.code !== 0) throw new Error(`FFmpeg falló al segmentar: ${segRes.stderr.slice(-400)}`);

      const files = (await fs.readdir(dirs.clipsDir)).filter((f) => f.startsWith('seg_') && f.endsWith('.mp4')).sort();
      let runningStart = cutConfig.mode === 'range' ? cutConfig.rangeStartSec : 0;

      for (let i = 0; i < files.length; i++) {
        const rawName = files[i];
        const idx = i + 1;
        const finalName = `fragmento_${String(idx).padStart(3, '0')}.mp4`;
        const oldPath = resolveSafePath(dirs.clipsDir, rawName);
        const newPath = resolveSafePath(dirs.clipsDir, finalName);
        await fs.rename(oldPath, newPath);
        const clipMeta = await probeVideo(newPath);
        const clipStat = await fs.stat(newPath);
        const actualDur = clipMeta.durationSec > 0 ? clipMeta.durationSec : cutConfig.clipDurationSec;
        const startSec = Number(runningStart.toFixed(2));
        const endSec = Number((runningStart + actualDur).toFixed(2));
        runningStart = endSec;
        const thumbName = `thumb_${String(idx).padStart(3, '0')}.jpg`;
        const thumbPath = resolveSafePath(dirs.thumbsDir, thumbName);
        await generateThumbnail(newPath, thumbPath, Math.min(actualDur * 0.25, 3));

        generatedClips.push({ id: uuidv4(), index: idx, filename: finalName, thumbnailFilename: thumbName, startSec, endSec, durationSec: Number(actualDur.toFixed(2)), sizeBytes: clipStat.size, hasBurnedSubtitles: false, downloadCount: 0 });
        await updateProject(projectId, (p) => ({
          ...p,
          clips: [...generatedClips],
          progress: {
            phase: 'cutting', percent: Math.min(99, 50 + Math.round(((i + 1) / files.length) * 48)),
            currentClip: idx, totalClips: files.length,
            message: `Generando miniaturas y verificando fragmento ${idx} de ${files.length}...`,
          },
        }));
      }
    } else {
      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        const dur = Math.max(0.5, w.endSec - w.startSec);
        const clipName = `fragmento_${String(w.index).padStart(3, '0')}.mp4`;
        const clipPath = resolveSafePath(dirs.clipsDir, clipName);

        await updateProject(projectId, (p) => ({
          ...p,
          progress: {
            phase: shouldBurnSubs ? 'burning' : 'cutting',
            percent: Math.round((i / windows.length) * 95) + 2,
            currentClip: w.index, totalClips: windows.length,
            message: shouldBurnSubs
              ? `Procesando y grabando subtítulos en fragmento ${w.index} de ${windows.length}...`
              : `Codificando fragmento exacto ${w.index} de ${windows.length}...`,
          },
        }));

        let vfArgs: string[] = [];
        let tempAssPath: string | null = null;
        if (shouldBurnSubs) {
          const assContent = cuesToAss(project.subtitles, project.subtitleStyle, project.metadata.width || 1920, project.metadata.height || 1080, w.startSec, w.endSec);
          tempAssPath = resolveSafePath(dirs.subtitlesDir, `clip_${w.index}.ass`);
          await fs.writeFile(tempAssPath, assContent, 'utf8');
          vfArgs = ['-vf', `ass=${tempAssPath}`];
        }

        const encodeArgs = ['-y', '-ss', String(w.startSec), '-i', sourcePath, '-t', String(dur), '-map', '0:v:0', '-map', '0:a?', ...vfArgs, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', clipPath];
        const encRes = await runBinary('ffmpeg', encodeArgs);
        if (tempAssPath) await fs.rm(tempAssPath, { force: true }).catch(() => undefined);
        if (encRes.code !== 0) throw new Error(`Error al procesar fragmento ${w.index}: ${encRes.stderr.slice(-300)}`);

        const clipStat = await fs.stat(clipPath);
        const thumbName = `thumb_${String(w.index).padStart(3, '0')}.jpg`;
        const thumbPath = resolveSafePath(dirs.thumbsDir, thumbName);
        await generateThumbnail(clipPath, thumbPath, Math.min(dur * 0.25, 3));

        generatedClips.push({
          id: uuidv4(), index: w.index, filename: clipName,
          burnedFilename: shouldBurnSubs ? clipName : undefined,
          thumbnailFilename: thumbName, startSec: w.startSec, endSec: w.endSec,
          durationSec: Number(dur.toFixed(2)), sizeBytes: clipStat.size,
          burnedSizeBytes: shouldBurnSubs ? clipStat.size : undefined,
          hasBurnedSubtitles: shouldBurnSubs, downloadCount: 0,
        });
        await updateProject(projectId, (p) => ({ ...p, clips: [...generatedClips] }));
      }
    }

    await updateProject(projectId, (p) => ({
      ...p, status: 'completed', processedAt: new Date().toISOString(), clips: generatedClips,
      progress: { phase: 'idle', percent: 100, currentClip: generatedClips.length, totalClips: generatedClips.length, message: `${generatedClips.length} fragmentos generados correctamente` },
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al procesar el video.';
    await updateProject(projectId, (p) => ({
      ...p,
      status: 'error',
      errorMessage: message,
      progress: {
        phase: 'idle',
        percent: 0,
        currentClip: 0,
        totalClips: 0,
        message,
      },
    }));
    throw err;
  }
}

export async function burnSubtitlesToExistingClips(projectId: string): Promise<void> {
  const project = getProjectById(projectId);
  if (!project || !project.metadata) throw new Error('Proyecto no encontrado.');
  if (project.subtitles.length === 0) throw new Error('Primero genera o agrega subtítulos antes de integrarlos.');
  if (project.clips.length === 0) throw new Error('Primero corta el video para generar los fragmentos.');

  const dirs = getProjectDirs(projectId);
  const total = project.clips.length;
  await updateProject(projectId, (p) => ({
    ...p, status: 'processing', errorMessage: undefined,
    progress: { phase: 'burning', percent: 2, currentClip: 0, totalClips: total, message: 'Aplicando estilo de subtítulos a los fragmentos...' },
  }));

  try {
    const updatedClips: VideoClip[] = [];
    for (let i = 0; i < project.clips.length; i++) {
      const clip = project.clips[i];
      const baseClipPath = resolveSafePath(dirs.clipsDir, clip.filename);
      const burnedName = `fragmento_${String(clip.index).padStart(3, '0')}_sub.mp4`;
      const burnedPath = resolveSafePath(dirs.clipsDir, burnedName);

      await updateProject(projectId, (p) => ({
        ...p,
        progress: {
          phase: 'burning', percent: Math.round((i / total) * 95) + 3,
          currentClip: i + 1, totalClips: total,
          message: `Integrando subtítulos en fragmento ${i + 1} de ${total}...`,
        },
      }));

      const assContent = cuesToAss(project.subtitles, project.subtitleStyle, project.metadata.width || 1920, project.metadata.height || 1080, clip.startSec, clip.endSec);
      const tempAssPath = resolveSafePath(dirs.subtitlesDir, `burn_${clip.index}.ass`);
      await fs.writeFile(tempAssPath, assContent, 'utf8');

      const res = await runBinary('ffmpeg', ['-y', '-i', baseClipPath, '-vf', `ass=${tempAssPath}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'copy', '-movflags', '+faststart', burnedPath]);
      await fs.rm(tempAssPath, { force: true }).catch(() => undefined);
      if (res.code !== 0) throw new Error(`No se pudieron grabar subtítulos en fragmento ${clip.index}.`);

      const stat = await fs.stat(burnedPath);
      updatedClips.push({ ...clip, burnedFilename: burnedName, burnedSizeBytes: stat.size, hasBurnedSubtitles: true });
    }

    await updateProject(projectId, (p) => ({
      ...p, status: 'completed', clips: updatedClips,
      progress: { phase: 'idle', percent: 100, currentClip: total, totalClips: total, message: 'Subtítulos integrados en todos los fragmentos' },
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al integrar subtítulos.';
    await updateProject(projectId, (p) => ({
      ...p, status: 'completed', errorMessage: message,
      progress: { phase: 'idle', percent: 0, currentClip: 0, totalClips: 0, message },
    }));
    throw err;
  }
}
