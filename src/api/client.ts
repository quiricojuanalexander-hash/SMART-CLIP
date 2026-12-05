import type {
  CutConfig,
  SubtitleCue,
  SubtitleStyle,
  UrlAnalysisResult,
  VideoProject,
} from '../types';

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error del servidor (${res.status}).`);
  }
  return data;
}

export async function fetchProjects(): Promise<VideoProject[]> {
  const data = await handleJson<{ projects: VideoProject[] }>(await fetch('/api/projects'));
  return data.projects;
}

export async function fetchProject(projectId: string): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}`),
  );
  return data.project;
}

export async function deleteProjectById(projectId: string): Promise<void> {
  await handleJson<{ ok: boolean }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }),
  );
}

export async function analyzeUrl(url: string): Promise<UrlAnalysisResult> {
  const data = await handleJson<{ analysis: UrlAnalysisResult }>(
    await fetch('/api/url/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }),
  );
  return data.analysis;
}

export async function startUrlDownload(url: string, title?: string): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch('/api/url/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, title }),
    }),
  );
  return data.project;
}

export interface ChunkUploadProgress {
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  currentChunk: number;
  totalChunks: number;
  stage: 'uploading' | 'assembling';
}

export async function uploadFileInChunks(
  file: File,
  title: string,
  onProgress: (info: ChunkUploadProgress) => void,
  signal?: AbortSignal,
): Promise<VideoProject> {
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB chunks for reliable large movie uploads
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));

  const initRes = await handleJson<{ project: VideoProject }>(
    await fetch('/api/upload/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        sizeBytes: file.size,
        title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
      }),
      signal,
    }),
  );

  const projectId = initRes.project.id;
  let uploadedBytes = 0;

  try {
    for (let idx = 0; idx < totalChunks; idx++) {
      if (signal?.aborted) {
        throw new DOMException('Carga cancelada por el usuario.', 'AbortError');
      }
      const start = idx * CHUNK_SIZE;
      const end = Math.min(file.size, start + CHUNK_SIZE);
      const blob = file.slice(start, end);

      const chunkRes = await fetch(`/api/upload/${encodeURIComponent(projectId)}/chunk`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-chunk-index': String(idx),
          'x-total-chunks': String(totalChunks),
        },
        body: blob,
        signal,
      });

      await handleJson<{ ok: boolean }>(chunkRes);
      uploadedBytes += blob.size;
      onProgress({
        uploadedBytes,
        totalBytes: file.size,
        percent: Math.min(96, Math.round((uploadedBytes / Math.max(1, file.size)) * 95)),
        currentChunk: idx + 1,
        totalChunks,
        stage: 'uploading',
      });
    }

    onProgress({
      uploadedBytes: file.size,
      totalBytes: file.size,
      percent: 98,
      currentChunk: totalChunks,
      totalChunks,
      stage: 'assembling',
    });

    const completeData = await handleJson<{ project: VideoProject }>(
      await fetch(`/api/upload/${encodeURIComponent(projectId)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          totalChunks,
        }),
        signal,
      }),
    );

    return completeData.project;
  } catch (err) {
    // Clean up abandoned partial upload
    await deleteProjectById(projectId).catch(() => undefined);
    throw err;
  }
}

export async function startSplitProject(
  projectId: string,
  cutConfig: CutConfig,
): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cutConfig),
    }),
  );
  return data.project;
}

export async function startSubtitleGeneration(
  projectId: string,
  language: string,
): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/subtitles/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language }),
    }),
  );
  return data.project;
}

export async function saveSubtitlesAndStyle(
  projectId: string,
  payload: {
    subtitles?: SubtitleCue[];
    subtitleStyle?: SubtitleStyle;
    subtitleLanguage?: string;
  },
): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/subtitles`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
  return data.project;
}

export async function startBurnSubtitles(projectId: string): Promise<VideoProject> {
  const data = await handleJson<{ project: VideoProject }>(
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/subtitles/burn`, {
      method: 'POST',
    }),
  );
  return data.project;
}

export async function downloadClipsZip(
  projectId: string,
  options: { clipIds?: string[]; burned?: boolean; includeSubtitles?: boolean; filename: string },
): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/zip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clipIds: options.clipIds,
      burned: options.burned,
      includeSubtitles: options.includeSubtitles,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'No se pudo generar el archivo ZIP.');
  }
  const blob = await res.blob();
  triggerBrowserDownload(blob, getFilenameFromDisposition(res, options.filename));
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function getFilenameFromDisposition(res: Response, fallback: string): string {
  const disposition = res.headers.get('content-disposition') || '';
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try { return decodeURIComponent(utfMatch[1]); } catch { /* use fallback */ }
  }
  const asciiMatch = disposition.match(/filename="?([^";]+)"?/i);
  return asciiMatch?.[1] || fallback;
}

export async function downloadProjectFile(url: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error || 'No se pudo descargar el archivo.');
  }
  const blob = await res.blob();
  triggerBrowserDownload(blob, getFilenameFromDisposition(res, fallbackFilename));
}

export async function downloadSourceVideo(projectId: string): Promise<void> {
  await downloadProjectFile(
    `/api/projects/${encodeURIComponent(projectId)}/source/download`,
    `video-${projectId}.mp4`,
  );
}

export async function downloadSubtitleFile(projectId: string, format: 'srt' | 'vtt', clipId?: string): Promise<void> {
  const params = new URLSearchParams({ format });
  if (clipId) params.set('clipId', clipId);
  await downloadProjectFile(
    `/api/projects/${encodeURIComponent(projectId)}/subtitles/download?${params}`,
    `subtitulos.${format}`,
  );
}

export async function fetchSeriesBiblicasCatalog(options: {
  query?: string;
  type?: 'all' | 'series' | 'movies';
  page?: number;
}): Promise<{ items: import('../types').ExternalCatalogItem[]; sourceUrl: string }> {
  const params = new URLSearchParams();
  if (options.query) params.set('q', options.query);
  if (options.type) params.set('type', options.type);
  if (options.page) params.set('page', String(options.page));
  return handleJson(await fetch(`/api/external-sources/seriesbiblicas/catalog?${params}`));
}

export async function fetchSeriesBiblicasDetail(url: string): Promise<import('../types').ExternalSourceDetail> {
  const data = await handleJson<{ detail: import('../types').ExternalSourceDetail }>(
    await fetch(`/api/external-sources/seriesbiblicas/detail?url=${encodeURIComponent(url)}`),
  );
  return data.detail;
}
