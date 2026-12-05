import {
  Archive,
  CheckSquare,
  Download,
  Film,
  Grid2X2,
  List,
  Loader2,
  Play,
  Square,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { downloadClipsZip, downloadProjectFile } from '../api/client';
import type { NavSection, VideoClip, VideoProject } from '../types';
import { formatBytes, formatDuration, formatTimestamp } from '../utils/format';

interface FragmentsViewProps {
  activeProject: VideoProject | null;
  onNavigate: (section: NavSection) => void;
  onRefreshProject: (projectId: string) => void;
}

export function FragmentsView({
  activeProject,
  onNavigate,
  onRefreshProject,
}: FragmentsViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [preferBurned, setPreferBurned] = useState(true);
  const [includeSubtitlesInZip, setIncludeSubtitlesInZip] = useState(true);
  const [zipLoading, setZipLoading] = useState(false);
  const [playingClip, setPlayingClip] = useState<VideoClip | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!activeProject || activeProject.clips.length === 0) {
    return (
      <div className="max-w-3xl p-8 bg-[#111827] border border-white/[0.08] rounded-xl text-center space-y-4">
        <Film className="w-9 h-9 text-slate-500 mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">
            Aún no hay fragmentos generados
          </h1>
          <p className="text-sm text-slate-400">
            Carga un video y ejecuta el corte automático para ver y descargar todos los fragmentos aquí.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate(activeProject?.metadata ? 'cortar' : 'inicio')}
          className="px-4 py-2.5 text-sm font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors"
        >
          {activeProject?.metadata ? 'Ir a Cortar video' : 'Volver a Inicio'}
        </button>
      </div>
    );
  }

  const clips = activeProject.clips;
  const hasAnyBurned = clips.some((c) => c.hasBurnedSubtitles && c.burnedFilename);
  const hasSubtitles = activeProject.subtitles.length > 0;
  const allSelected = selectedIds.size === clips.length;

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(clips.map((c) => c.id)));
    }
  }

  async function handleZipDownload(onlySelected: boolean) {
    if (!activeProject) return;
    setError(null);
    setZipLoading(true);
    try {
      const ids = onlySelected ? Array.from(selectedIds) : undefined;
      await downloadClipsZip(activeProject.id, {
        clipIds: ids,
        burned: hasAnyBurned && preferBurned,
        includeSubtitles: hasSubtitles && includeSubtitlesInZip,
        filename: `${activeProject.title}_fragmentos.zip`,
      });
      onRefreshProject(activeProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el ZIP.');
    } finally {
      setZipLoading(false);
    }
  }

  async function handleClipDownload(clip: VideoClip) {
    if (!activeProject) return;
    setError(null);
    const burned = hasAnyBurned && preferBurned && Boolean(clip.burnedFilename);
    try {
      await downloadProjectFile(
        `/api/projects/${encodeURIComponent(activeProject.id)}/clips/${encodeURIComponent(clip.id)}/download?burned=${burned}`,
        `fragmento_${String(clip.index).padStart(3, '0')}.mp4`,
      );
      window.setTimeout(() => onRefreshProject(activeProject.id), 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el fragmento.');
    }
  }

  function getClipDownloadHref(clip: VideoClip) {
    const burned = hasAnyBurned && preferBurned && Boolean(clip.burnedFilename);
    return `/api/projects/${encodeURIComponent(activeProject!.id)}/clips/${encodeURIComponent(clip.id)}/download?burned=${burned}`;
  }

  function getClipStreamSrc(clip: VideoClip) {
    const burned = hasAnyBurned && preferBurned && Boolean(clip.burnedFilename);
    return `/api/projects/${encodeURIComponent(activeProject!.id)}/clips/${encodeURIComponent(clip.id)}/stream?burned=${burned}`;
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Batch Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-50 truncate">
            Mis fragmentos · {activeProject.title}
          </h1>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            {clips.length} fragmentos generados
            {activeProject.metadata ? ` · Video original ${formatDuration(activeProject.metadata.durationSec)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center p-1 bg-[#111827] border border-white/[0.08] rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Vista galería"
              className={`p-1.5 rounded transition-colors ${
                viewMode === 'grid' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Grid2X2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="Vista lista"
              className={`p-1.5 rounded transition-colors ${
                viewMode === 'list' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleSelectAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/[0.08] transition-colors whitespace-nowrap"
          >
            {allSelected ? <CheckSquare className="w-3.5 h-3.5 text-[#60A5FA]" /> : <Square className="w-3.5 h-3.5" />}
            {allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
          </button>

          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={zipLoading}
              onClick={() => handleZipDownload(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-white border border-white/[0.14] transition-colors whitespace-nowrap"
            >
              {zipLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
              Descargar seleccionados ({selectedIds.size})
            </button>
          )}

          <button
            type="button"
            disabled={zipLoading}
            onClick={() => handleZipDownload(false)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white transition-colors whitespace-nowrap"
          >
            {zipLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
            Descargar todos en ZIP
          </button>
        </div>
      </div>

      {/* Subtitle Export Options Bar */}
      {(hasAnyBurned || hasSubtitles) && (
        <div className="p-4 bg-[#111827] border border-white/[0.08] rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs">
          {hasAnyBurned && (
            <label className="flex items-center gap-2.5 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={preferBurned}
                onChange={(e) => setPreferBurned(e.target.checked)}
                className="w-4 h-4 accent-[#3B82F6]"
              />
              <span>Descargar versión con subtítulos integrados en el video</span>
            </label>
          )}
          {hasSubtitles && (
            <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSubtitlesInZip}
                onChange={(e) => setIncludeSubtitlesInZip(e.target.checked)}
                className="w-4 h-4 accent-[#3B82F6]"
              />
              <span>Incluir archivos de subtítulos (.srt / .vtt) dentro del ZIP</span>
            </label>
          )}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Gallery or List */}
      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {clips.map((clip) => {
            const checked = selectedIds.has(clip.id);
            const activeSize =
              hasAnyBurned && preferBurned && clip.burnedSizeBytes
                ? clip.burnedSizeBytes
                : clip.sizeBytes;

            return (
              <div
                key={clip.id}
                className={`bg-[#111827] border rounded-xl overflow-hidden transition-colors ${
                  checked ? 'border-[#3B82F6]' : 'border-white/[0.08]'
                }`}
              >
                <div className="relative aspect-video bg-[#0B0F17] overflow-hidden">
                  <img
                    src={`/api/projects/${encodeURIComponent(activeProject.id)}/clips/${encodeURIComponent(clip.id)}/thumb`}
                    alt={`Miniatura del fragmento ${clip.index}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none" />

                  <button
                    type="button"
                    onClick={() => toggleSelect(clip.id)}
                    aria-label={`Seleccionar fragmento ${clip.index}`}
                    className="absolute top-3 left-3 w-7 h-7 rounded bg-black/60 hover:bg-black/80 border border-white/20 flex items-center justify-center text-white"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-[#60A5FA]" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-300" />
                    )}
                  </button>

                  <span className="absolute bottom-2.5 right-3 text-xs font-mono tabular-nums font-medium text-white bg-black/70 px-2 py-0.5 rounded">
                    {formatDuration(clip.durationSec)}
                  </span>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100 font-mono tabular-nums">
                        Fragmento #{String(clip.index).padStart(2, '0')}
                      </h3>
                      <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                        {formatTimestamp(clip.startSec)} → {formatTimestamp(clip.endSec)} · {formatBytes(activeSize)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPlayingClip(clip)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Reproducir
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleClipDownload(clip)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Descargar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#111827] border border-white/[0.08] rounded-xl overflow-hidden divide-y divide-white/[0.06]">
          {clips.map((clip) => {
            const checked = selectedIds.has(clip.id);
            const activeSize =
              hasAnyBurned && preferBurned && clip.burnedSizeBytes
                ? clip.burnedSizeBytes
                : clip.sizeBytes;

            return (
              <div
                key={clip.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.02]"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(clip.id)}
                    aria-label={`Seleccionar fragmento ${clip.index}`}
                    className="w-4 h-4 accent-[#3B82F6] shrink-0"
                  />
                  <img
                    src={`/api/projects/${encodeURIComponent(activeProject.id)}/clips/${encodeURIComponent(clip.id)}/thumb`}
                    alt={`Miniatura ${clip.index}`}
                    referrerPolicy="no-referrer"
                    className="w-24 h-14 object-cover rounded bg-[#0B0F17] border border-white/[0.08] shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-100 font-mono tabular-nums">
                      Fragmento #{String(clip.index).padStart(2, '0')}
                    </h3>
                    <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                      Duración {formatDuration(clip.durationSec)} · {formatTimestamp(clip.startSec)} →{' '}
                      {formatTimestamp(clip.endSec)} · {formatBytes(activeSize)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPlayingClip(clip)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Reproducir
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClipDownload(clip)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Playback Modal */}
      {playingClip && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPlayingClip(null)}
        >
          <div
            className="w-full max-w-4xl bg-[#111827] border border-white/[0.12] rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100 font-mono tabular-nums">
                  Fragmento #{String(playingClip.index).padStart(2, '0')} · {activeProject.title}
                </h3>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  {formatTimestamp(playingClip.startSec)} → {formatTimestamp(playingClip.endSec)} (
                  {formatDuration(playingClip.durationSec)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlayingClip(null)}
                aria-label="Cerrar reproductor"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <video
                key={`${playingClip.id}-${preferBurned}`}
                controls
                autoPlay
                src={getClipStreamSrc(playingClip)}
                className="w-full h-full object-contain"
              >
                {hasSubtitles && !preferBurned && (
                  <track
                    kind="subtitles"
                    src={`/api/projects/${encodeURIComponent(activeProject.id)}/subtitles/download?format=vtt&clipId=${encodeURIComponent(playingClip.id)}`}
                    srcLang={activeProject.subtitleLanguage || 'es'}
                    label="Subtítulos"
                    default
                  />
                )}
              </video>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
