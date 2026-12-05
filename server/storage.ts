import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import {
  DEFAULT_SUBTITLE_STYLE,
  type SourceType,
  type VideoProject,
} from '../src/types.ts';
import { resolveSafePath, sanitizeFilename } from './security.ts';

export const DATA_ROOT = path.resolve(process.cwd(), 'data');
export const PROJECTS_DIR = path.resolve(DATA_ROOT, 'projects');
const DB_PATH = path.resolve(DATA_ROOT, 'db.json');

interface DatabaseShape {
  projects: VideoProject[];
}

let dbCache: DatabaseShape | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export async function initStorage(): Promise<void> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseShape;
    if (Array.isArray(parsed.projects)) {
      dbCache = {
        projects: parsed.projects.map((proj) => {
          // Recover interrupted background jobs cleanly on server restart
          if (proj.status === 'processing' || proj.status === 'downloading') {
            return {
              ...proj,
              status: proj.metadata ? 'ready' : 'error',
              errorMessage: proj.metadata
                ? 'La tarea se interrumpió al reiniciar el servidor. Puedes volver a ejecutar el corte.'
                : 'La descarga se interrumpió al reiniciar el servidor.',
              progress: {
                ...proj.progress,
                phase: 'idle',
                message: 'Listo para continuar',
              },
            };
          }
          if (proj.subtitlesStatus === 'generating') {
            return {
              ...proj,
              subtitlesStatus: proj.subtitles.length > 0 ? 'ready' : 'none',
            };
          }
          return proj;
        }),
      };
    } else {
      dbCache = { projects: [] };
    }
  } catch {
    dbCache = { projects: [] };
    await persistDb();
  }
}

async function persistDb(): Promise<void> {
  if (!dbCache) return;
  const snapshot = JSON.stringify(dbCache, null, 2);
  writeQueue = writeQueue.then(async () => {
    const tmpPath = `${DB_PATH}.tmp`;
    await fs.writeFile(tmpPath, snapshot, 'utf8');
    await fs.rename(tmpPath, DB_PATH);
  });
  await writeQueue;
}

export function getProjectDirs(projectId: string) {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(projectId)) {
    throw new Error('ID de proyecto inválido.');
  }
  const root = resolveSafePath(PROJECTS_DIR, projectId);
  return {
    root,
    uploadsDir: resolveSafePath(root, 'uploads'),
    clipsDir: resolveSafePath(root, 'clips'),
    thumbsDir: resolveSafePath(root, 'thumbs'),
    subtitlesDir: resolveSafePath(root, 'subtitles'),
  };
}

export async function ensureProjectDirs(projectId: string) {
  const dirs = getProjectDirs(projectId);
  await fs.mkdir(dirs.root, { recursive: true });
  await fs.mkdir(dirs.uploadsDir, { recursive: true });
  await fs.mkdir(dirs.clipsDir, { recursive: true });
  await fs.mkdir(dirs.thumbsDir, { recursive: true });
  await fs.mkdir(dirs.subtitlesDir, { recursive: true });
  return dirs;
}

export function listProjects(): VideoProject[] {
  if (!dbCache) return [];
  return [...dbCache.projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export function getProjectById(projectId: string): VideoProject | undefined {
  if (!dbCache) return undefined;
  return dbCache.projects.find((p) => p.id === projectId);
}

export async function createProject(params: {
  title: string;
  sourceType: SourceType;
  sourceUrl?: string;
  status: VideoProject['status'];
}): Promise<VideoProject> {
  if (!dbCache) await initStorage();
  const id = uuidv4();
  await ensureProjectDirs(id);

  const now = new Date().toISOString();
  const project: VideoProject = {
    id,
    title: sanitizeFilename(params.title, 'Video sin título'),
    sourceType: params.sourceType,
    sourceUrl: params.sourceUrl,
    status: params.status,
    cutConfig: {
      mode: 'consecutive',
      clipDurationSec: 120,
      rangeStartSec: 0,
      rangeEndSec: 0,
      encodingMode: 'fast_copy',
      burnSubtitles: false,
    },
    subtitles: [],
    subtitleLanguage: 'es',
    subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE },
    subtitlesStatus: 'none',
    clips: [],
    progress: {
      phase: 'idle',
      percent: 0,
      currentClip: 0,
      totalClips: 0,
      message: 'Proyecto creado',
    },
    downloadState: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  dbCache!.projects.unshift(project);
  await persistDb();
  return project;
}

export async function updateProject(
  projectId: string,
  updater: (current: VideoProject) => VideoProject,
): Promise<VideoProject> {
  if (!dbCache) await initStorage();
  const idx = dbCache!.projects.findIndex((p) => p.id === projectId);
  if (idx === -1) {
    throw new Error('Proyecto no encontrado.');
  }
  const updated = updater(dbCache!.projects[idx]);
  updated.updatedAt = new Date().toISOString();
  dbCache!.projects[idx] = updated;
  await persistDb();
  return updated;
}

export async function deleteProject(projectId: string): Promise<void> {
  if (!dbCache) await initStorage();
  const idx = dbCache!.projects.findIndex((p) => p.id === projectId);
  if (idx !== -1) {
    dbCache!.projects.splice(idx, 1);
    await persistDb();
  }
  const dirs = getProjectDirs(projectId);
  await fs.rm(dirs.root, { recursive: true, force: true });
}

export async function findSourceFile(projectId: string): Promise<string | null> {
  const dirs = getProjectDirs(projectId);
  try {
    const entries = await fs.readdir(dirs.root);
    const sourceEntry = entries.find((f) => f.startsWith('source.'));
    if (!sourceEntry) return null;
    return resolveSafePath(dirs.root, sourceEntry);
  } catch {
    return null;
  }
}
