import { Archive, FolderOpen, History, Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { deleteProjectById, downloadClipsZip } from '../api/client';
import type { NavSection, VideoProject } from '../types';
import { formatDateEs, formatDuration, formatHumanDuration } from '../utils/format';

interface HistoryViewProps {
  projects: VideoProject[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string, nextSection: NavSection) => void;
  onProjectsChanged: () => void;
}

const DOWNLOAD_LABELS: Record<VideoProject['downloadState'], string> = {
  pending: 'Sin descargar',
  partial: 'Descarga parcial',
  downloaded: 'Descargado',
};

export function HistoryView({
  projects,
  activeProjectId,
  onSelectProject,
  onProjectsChanged,
}: HistoryViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDownloadZip(proj: VideoProject) {
    setError(null);
    setBusyId(proj.id);
    try {
      await downloadClipsZip(proj.id, {
        burned: proj.clips.some((c) => c.hasBurnedSubtitles),
        includeSubtitles: proj.subtitles.length > 0,
        filename: `${proj.title}_fragmentos.zip`,
      });
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al descargar el ZIP.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(projId: string) {
    setError(null);
    setBusyId(projId);
    try {
      await deleteProjectById(projId);
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar el proyecto.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">
          Historial de proyectos
        </h1>
        <p className="text-sm text-slate-400">
          Recupera proyectos recientes y vuelve a descargar sus fragmentos mientras permanezcan almacenados en el servidor.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 text-sm text-red-200">
          {error}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="p-10 bg-[#111827] border border-white/[0.08] rounded-xl text-center space-y-2">
          <History className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-slate-200">
            No hay proyectos registrados todavía
          </p>
          <p className="text-xs text-slate-500">
            Cuando descargues o subas un video y lo proceses, aparecerá aquí para recuperarlo en cualquier momento.
          </p>
        </div>
      ) : (
        <div className="bg-[#111827] border border-white/[0.08] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-slate-400">
                <th className="py-3.5 px-4">Nombre del video</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Duración original</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Fragmentos</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Duración elegida</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Fecha de procesamiento</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Estado de descarga</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {projects.map((proj) => {
                const isBusy = busyId === proj.id;
                const isActive = activeProjectId === proj.id;
                return (
                  <tr
                    key={proj.id}
                    className={`hover:bg-white/[0.02] transition-colors ${
                      isActive ? 'bg-[#3B82F6]/[0.06]' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 font-medium text-slate-100 max-w-[260px] truncate">
                      {proj.title}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                      {proj.metadata ? formatDuration(proj.metadata.durationSec) : '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                      {proj.clips.length}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                      {formatHumanDuration(proj.cutConfig.clipDurationSec)}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                      {formatDateEs(proj.processedAt || proj.createdAt)}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          proj.downloadState === 'downloaded'
                            ? 'text-emerald-400'
                            : proj.downloadState === 'partial'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                        }
                      >
                        {DOWNLOAD_LABELS[proj.downloadState]}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectProject(
                              proj.id,
                              proj.clips.length > 0
                                ? 'fragmentos'
                                : proj.metadata
                                  ? 'cortar'
                                  : 'inicio',
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Abrir
                        </button>
                        {proj.clips.length > 0 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDownloadZip(proj)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Archive className="w-3.5 h-3.5" />
                            )}
                            ZIP
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(proj.id)}
                          aria-label={`Eliminar ${proj.title}`}
                          className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-white/[0.06] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
