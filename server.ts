import { ZipArchive } from 'archiver';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createReadStream, createWriteStream } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type { CutConfig, SubtitleCue, SubtitleStyle } from './src/types.ts';
import {
  analyzeExternalUrl,
  burnSubtitlesToExistingClips,
  downloadExternalVideo,
  finalizeSourceVideo,
  runSplitJob,
} from './server/media.ts';
import { resolveSafePath, sanitizeFilename } from './server/security.ts';
import {
  createProject,
  deleteProject,
  findSourceFile,
  getProjectById,
  getProjectDirs,
  initStorage,
  listProjects,
  updateProject,
} from './server/storage.ts';
import {
  cuesToSrt,
  cuesToVtt,
  generateSubtitlesForProject,
  saveSubtitleFiles,
} from './server/subtitles.ts';
import {
  fetchExternalCatalog,
  fetchExternalDetail,
} from './server/externalSources.ts';

dotenv.config();

const PORT = 3000;

async function streamVideoWithRange(req: Request, res: Response, filePath: string, mimeType = 'video/mp4') {
  const stat = await fs.stat(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mimeType,
    });
    createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
    });
    createReadStream(filePath).pipe(res);
  }
}

function getMimeByExtension(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.avi':
      return 'video/x-msvideo';
    default:
      return 'video/mp4';
  }
}

async function startServer() {
  await initStorage();

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // --- Projects & History ---
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Proyecto no encontrado.' });
      return;
    }
    res.json({ project });
  });

  app.delete('/api/projects/:id', async (req, res) => {
    try {
      await deleteProject(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error al eliminar.' });
    }
  });

  // --- Option A: Analyze & Download External URL ---
  app.post('/api/url/analyze', async (req, res) => {
    try {
      const { url } = req.body as { url?: string };
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Debes ingresar un enlace válido.' });
        return;
      }
      const analysis = await analyzeExternalUrl(url);
      res.json({ analysis });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo analizar el enlace.',
      });
    }
  });

  app.post('/api/url/download', async (req, res) => {
    try {
      const { url, title } = req.body as { url?: string; title?: string };
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Debes ingresar un enlace válido.' });
        return;
      }
      const project = await createProject({
        title: title || 'Video desde enlace',
        sourceType: 'url',
        sourceUrl: url.trim(),
        status: 'downloading',
      });

      const visibleProject = await updateProject(project.id, (p) => ({
        ...p,
        status: 'downloading',
        progress: {
          phase: 'downloading',
          percent: 2,
          currentClip: 0,
          totalClips: 0,
          message: 'Conectando con el servidor multimedia autorizado...',
        },
      }));

      // Run download asynchronously so large files don't time out the HTTP request
      void downloadExternalVideo(project.id, url.trim());

      res.status(202).json({ project: visibleProject });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo iniciar la descarga.',
      });
    }
  });

  // --- Option B: Chunked Upload from PC ---
  app.post('/api/upload/init', async (req, res) => {
    try {
      const { filename, title } = req.body as {
        filename?: string;
        sizeBytes?: number;
        title?: string;
      };
      if (!filename || typeof filename !== 'string') {
        res.status(400).json({ error: 'Nombre de archivo requerido.' });
        return;
      }
      const baseTitle = title || filename.replace(/\.[^.]+$/, '');
      const project = await createProject({
        title: baseTitle,
        sourceType: 'upload',
        status: 'uploading',
      });
      res.json({ project });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error al iniciar la carga.',
      });
    }
  });

  app.put(
    '/api/upload/:id/chunk',
    express.raw({ type: 'application/octet-stream', limit: '32mb' }),
    async (req, res) => {
      try {
        const project = getProjectById(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Proyecto de carga no encontrado.' });
          return;
        }
        const chunkIndex = Number(req.header('x-chunk-index'));
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
          res.status(400).json({ error: 'Índice de parte inválido.' });
          return;
        }
        if (!Buffer.isBuffer(req.body)) {
          res.status(400).json({ error: 'Cuerpo binario requerido.' });
          return;
        }

        const dirs = getProjectDirs(project.id);
        const chunkPath = resolveSafePath(
          dirs.uploadsDir,
          `chunk_${String(chunkIndex).padStart(6, '0')}`,
        );
        await fs.writeFile(chunkPath, req.body);
        res.json({ ok: true, chunkIndex, bytes: req.body.byteLength });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Error al guardar parte del archivo.',
        });
      }
    },
  );

  app.post('/api/upload/:id/complete', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Proyecto no encontrado.' });
        return;
      }
      const { filename, totalChunks } = req.body as {
        filename?: string;
        totalChunks?: number;
      };
      if (!filename || !totalChunks || totalChunks < 1) {
        res.status(400).json({ error: 'Datos de finalización incompletos.' });
        return;
      }

      const dirs = getProjectDirs(project.id);
      const rawExt = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.mp4';
      const allowedExts = ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.m4v', '.ts', '.flv', '.wmv'];
      const ext = allowedExts.includes(rawExt) ? rawExt : '.mp4';
      const sourcePath = resolveSafePath(dirs.root, `source${ext}`);

      const writeStream = createWriteStream(sourcePath);
      await new Promise<void>(async (resolve, reject) => {
        writeStream.on('error', reject);
        writeStream.on('finish', resolve);
        try {
          for (let i = 0; i < totalChunks; i++) {
            const chunkPath = resolveSafePath(
              dirs.uploadsDir,
              `chunk_${String(i).padStart(6, '0')}`,
            );
            const data = await fs.readFile(chunkPath);
            if (!writeStream.write(data)) {
              await new Promise<void>((r) => writeStream.once('drain', r));
            }
            await fs.rm(chunkPath, { force: true });
          }
          writeStream.end();
        } catch (e) {
          writeStream.destroy();
          reject(e);
        }
      });

      await fs.rm(dirs.uploadsDir, { recursive: true, force: true }).catch(() => undefined);
      await fs.mkdir(dirs.uploadsDir, { recursive: true });

      await finalizeSourceVideo(project.id, sourcePath, sanitizeFilename(filename));
      const updated = getProjectById(project.id);
      res.json({ project: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al ensamblar el archivo.';
      await updateProject(req.params.id, (p) => ({
        ...p,
        status: 'error',
        errorMessage: message,
      })).catch(() => undefined);
      res.status(500).json({ error: message });
    }
  });

  // --- Source Streaming & Poster ---
  app.get('/api/projects/:id/source', async (req, res) => {
    try {
      const sourcePath = await findSourceFile(req.params.id);
      if (!sourcePath) {
        res.status(404).json({ error: 'Video fuente no encontrado.' });
        return;
      }
      await streamVideoWithRange(req, res, sourcePath, getMimeByExtension(sourcePath));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error de reproducción.' });
    }
  });

  app.get('/api/projects/:id/poster', async (req, res) => {
    try {
      const dirs = getProjectDirs(req.params.id);
      const posterPath = resolveSafePath(dirs.thumbsDir, 'poster.jpg');
      await fs.access(posterPath);
      res.sendFile(posterPath);
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/projects/:id/source/download', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Proyecto no encontrado.' });
        return;
      }
      const sourcePath = await findSourceFile(req.params.id);
      if (!sourcePath) {
        res.status(404).json({ error: 'Video fuente no encontrado.' });
        return;
      }
      const ext = path.extname(sourcePath).toLowerCase() || '.mp4';
      const downloadName = `${sanitizeFilename(project.title)}${ext}`;
      res.download(sourcePath, downloadName);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error al descargar el video fuente.' });
    }
  });

  // --- Automatic Video Splitting ---
  app.post('/api/projects/:id/split', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project || !project.metadata) {
        res.status(404).json({ error: 'El proyecto no tiene un video listo.' });
        return;
      }
      if (project.status === 'processing') {
        res.status(409).json({ error: 'Ya hay un procesamiento en curso para este video.' });
        return;
      }

      const body = req.body as Partial<CutConfig>;
      const cutConfig: CutConfig = {
        mode: body.mode === 'range' ? 'range' : 'consecutive',
        clipDurationSec: Math.max(5, Math.min(36000, Number(body.clipDurationSec) || 120)),
        rangeStartSec: Math.max(0, Number(body.rangeStartSec) || 0),
        rangeEndSec: Math.max(
          1,
          Math.min(project.metadata.durationSec, Number(body.rangeEndSec) || project.metadata.durationSec),
        ),
        encodingMode: body.encodingMode === 'accurate_encode' ? 'accurate_encode' : 'fast_copy',
        burnSubtitles: Boolean(body.burnSubtitles),
      };

      void runSplitJob(project.id, cutConfig).catch(() => undefined);

      // Give immediate updated snapshot
      const updated = await updateProject(project.id, (p) => ({
        ...p,
        status: 'processing',
        cutConfig,
      }));
      res.status(202).json({ project: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo iniciar el corte.',
      });
    }
  });

  // --- Subtitles (Speech Recognition, Style, Burn-in, SRT/VTT) ---
  app.post('/api/projects/:id/subtitles/generate', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project || !project.metadata) {
        res.status(404).json({ error: 'Proyecto o video no encontrado.' });
        return;
      }
      if (project.subtitlesStatus === 'generating') {
        res.status(409).json({ error: 'Ya se están generando subtítulos para este video.' });
        return;
      }
      const { language = 'es' } = req.body as { language?: string };

      void generateSubtitlesForProject(project.id, language).catch(() => undefined);

      const updated = await updateProject(project.id, (p) => ({
        ...p,
        subtitleLanguage: language,
        subtitlesStatus: 'generating',
        subtitlesError: undefined,
      }));
      res.status(202).json({ project: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error al iniciar generación de subtítulos.',
      });
    }
  });

  app.put('/api/projects/:id/subtitles', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Proyecto no encontrado.' });
        return;
      }
      const { subtitles, subtitleStyle, subtitleLanguage } = req.body as {
        subtitles?: SubtitleCue[];
        subtitleStyle?: SubtitleStyle;
        subtitleLanguage?: string;
      };

      const nextCues = Array.isArray(subtitles) ? subtitles : project.subtitles;
      if (nextCues.length > 0) {
        await saveSubtitleFiles(project.id, nextCues);
      }

      const updated = await updateProject(project.id, (p) => ({
        ...p,
        subtitles: nextCues,
        subtitleStyle: subtitleStyle ? { ...p.subtitleStyle, ...subtitleStyle } : p.subtitleStyle,
        subtitleLanguage: subtitleLanguage ?? p.subtitleLanguage,
        subtitlesStatus: nextCues.length > 0 ? 'ready' : p.subtitlesStatus,
      }));

      res.json({ project: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error al guardar subtítulos.',
      });
    }
  });

  app.post('/api/projects/:id/subtitles/burn', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Proyecto no encontrado.' });
        return;
      }
      if (project.subtitles.length === 0) {
        res.status(400).json({ error: 'No hay subtítulos disponibles para integrar.' });
        return;
      }
      if (project.clips.length === 0) {
        res.status(400).json({ error: 'Primero genera los fragmentos del video.' });
        return;
      }
      if (project.status === 'processing') {
        res.status(409).json({ error: 'Hay un procesamiento activo en este momento.' });
        return;
      }

      void burnSubtitlesToExistingClips(project.id).catch(() => undefined);

      const updated = await updateProject(project.id, (p) => ({
        ...p,
        status: 'processing',
      }));
      res.status(202).json({ project: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudieron integrar los subtítulos.',
      });
    }
  });

  app.get('/api/projects/:id/subtitles/download', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Proyecto no encontrado.' });
        return;
      }
      if (project.subtitles.length === 0) {
        res.status(400).json({ error: 'No hay subtítulos generados.' });
        return;
      }

      const format = req.query.format === 'vtt' ? 'vtt' : 'srt';
      const clipId = typeof req.query.clipId === 'string' ? req.query.clipId : undefined;
      let startSec = 0;
      let endSec: number | undefined;
      let suffix = '';

      if (clipId) {
        const clip = project.clips.find((c) => c.id === clipId);
        if (clip) {
          startSec = clip.startSec;
          endSec = clip.endSec;
          suffix = `_frag_${String(clip.index).padStart(3, '0')}`;
        }
      }

      const content =
        format === 'vtt'
          ? cuesToVtt(project.subtitles, startSec, endSec)
          : cuesToSrt(project.subtitles, startSec, endSec);

      const safeName = `${sanitizeFilename(project.title)}${suffix}.${format}`;
      res.setHeader('Content-Type', format === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(content);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error al exportar subtítulos.' });
    }
  });

  // --- Clips Playback, Thumbnails, Individual & ZIP Downloads ---
  app.get('/api/projects/:id/clips/:clipId/stream', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      const clip = project?.clips.find((c) => c.id === req.params.clipId);
      if (!project || !clip) {
        res.status(404).json({ error: 'Fragmento no encontrado.' });
        return;
      }
      const useBurned = req.query.burned === 'true' && Boolean(clip.burnedFilename);
      const dirs = getProjectDirs(project.id);
      const clipPath = resolveSafePath(
        dirs.clipsDir,
        useBurned && clip.burnedFilename ? clip.burnedFilename : clip.filename,
      );
      await streamVideoWithRange(req, res, clipPath, 'video/mp4');
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error al reproducir fragmento.' });
    }
  });

  app.get('/api/projects/:id/clips/:clipId/thumb', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      const clip = project?.clips.find((c) => c.id === req.params.clipId);
      if (!project || !clip) {
        res.status(404).end();
        return;
      }
      const dirs = getProjectDirs(project.id);
      const thumbPath = resolveSafePath(dirs.thumbsDir, clip.thumbnailFilename);
      await fs.access(thumbPath);
      res.sendFile(thumbPath);
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/projects/:id/clips/:clipId/download', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      const clip = project?.clips.find((c) => c.id === req.params.clipId);
      if (!project || !clip) {
        res.status(404).json({ error: 'Fragmento no encontrado.' });
        return;
      }
      const useBurned = req.query.burned === 'true' && Boolean(clip.burnedFilename);
      const dirs = getProjectDirs(project.id);
      const fileToSend = useBurned && clip.burnedFilename ? clip.burnedFilename : clip.filename;
      const clipPath = resolveSafePath(dirs.clipsDir, fileToSend);
      const downloadName = `${sanitizeFilename(project.title)}_fragmento_${String(clip.index).padStart(3, '0')}${useBurned ? '_sub' : ''}.mp4`;

      await updateProject(project.id, (p) => {
        const nextClips = p.clips.map((c) =>
          c.id === clip.id ? { ...c, downloadCount: c.downloadCount + 1 } : c,
        );
        const allDownloaded = nextClips.every((c) => c.downloadCount > 0);
        return {
          ...p,
          clips: nextClips,
          downloadState: allDownloaded ? 'downloaded' : 'partial',
        };
      });

      res.download(clipPath, downloadName);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error al descargar fragmento.' });
    }
  });

  app.post('/api/projects/:id/zip', async (req, res) => {
    try {
      const project = getProjectById(req.params.id);
      if (!project || project.clips.length === 0) {
        res.status(404).json({ error: 'No hay fragmentos para empaquetar.' });
        return;
      }

      const { clipIds, burned, includeSubtitles } = req.body as {
        clipIds?: string[];
        burned?: boolean;
        includeSubtitles?: boolean;
      };

      const selectedClips =
        Array.isArray(clipIds) && clipIds.length > 0
          ? project.clips.filter((c) => clipIds.includes(c.id))
          : project.clips;

      if (selectedClips.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos un fragmento.' });
        return;
      }

      const dirs = getProjectDirs(project.id);
      const zipName = `${sanitizeFilename(project.title)}_fragmentos.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

      const archive = new ZipArchive({ store: true });
      archive.on('error', (err: Error) => {
        if (!res.headersSent) res.status(500).json({ error: err.message });
        else res.end();
      });

      archive.pipe(res);

      for (const clip of selectedClips) {
        const useBurned = Boolean(burned) && Boolean(clip.burnedFilename);
        const sourceFile = useBurned && clip.burnedFilename ? clip.burnedFilename : clip.filename;
        const clipPath = resolveSafePath(dirs.clipsDir, sourceFile);
        const entryName = `${sanitizeFilename(project.title)}_fragmento_${String(clip.index).padStart(3, '0')}${useBurned ? '_sub' : ''}.mp4`;
        archive.file(clipPath, { name: entryName });

        if (includeSubtitles && project.subtitles.length > 0) {
          const srt = cuesToSrt(project.subtitles, clip.startSec, clip.endSec);
          if (srt) {
            archive.append(srt, {
              name: `${sanitizeFilename(project.title)}_fragmento_${String(clip.index).padStart(3, '0')}.srt`,
            });
          }
        }
      }

      if (includeSubtitles && project.subtitles.length > 0) {
        archive.append(cuesToSrt(project.subtitles), { name: `${sanitizeFilename(project.title)}_completo.srt` });
        archive.append(cuesToVtt(project.subtitles), { name: `${sanitizeFilename(project.title)}_completo.vtt` });
      }

      await archive.finalize();

      await updateProject(project.id, (p) => {
        const selectedSet = new Set(selectedClips.map((c) => c.id));
        const nextClips = p.clips.map((c) =>
          selectedSet.has(c.id) ? { ...c, downloadCount: c.downloadCount + 1 } : c,
        );
        const allDownloaded = nextClips.every((c) => c.downloadCount > 0);
        return {
          ...p,
          clips: nextClips,
          downloadState: allDownloaded ? 'downloaded' : 'partial',
        };
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Error al generar el ZIP.' });
      }
    }
  });

  // --- External Sources: SeriesBiblicas.net ---
  app.get('/api/external-sources/seriesbiblicas/catalog', async (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : undefined;
      const type = req.query.type === 'series' || req.query.type === 'movies'
        ? req.query.type
        : 'all';
      const page = Number(req.query.page || 1);
      const result = await fetchExternalCatalog({ query, type, page });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'No se pudo consultar el catálogo externo.',
      });
    }
  });

  app.get('/api/external-sources/seriesbiblicas/detail', async (req, res) => {
    try {
      if (typeof req.query.url !== 'string' || !req.query.url.trim()) {
        res.status(400).json({ error: 'Debes seleccionar una página de contenido válida.' });
        return;
      }
      const detail = await fetchExternalDetail(req.query.url);
      res.json({ detail });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'No se pudo consultar el contenido seleccionado.',
      });
    }
  });

  // --- Vite Dev / Production Static Serving ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART CLIP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SMART CLIP server:', err);
  process.exit(1);
});
