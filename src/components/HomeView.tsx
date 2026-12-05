import { ArrowRight, Captions, Film, FolderUp, History, Link2, Scissors } from 'lucide-react';
import type { NavSection, VideoProject } from '../types';
import { formatBytes, formatDateEs, formatDuration } from '../utils/format';

interface HomeViewProps {
  activeProject: VideoProject | null;
  projects: VideoProject[];
  onNavigate: (section: NavSection) => void;
  onSelectProject: (projectId: string, nextSection?: NavSection) => void;
}

export function HomeView({
  activeProject,
  projects,
  onNavigate,
  onSelectProject,
}: HomeViewProps) {
  const recentProjects = projects.slice(0, 4);

  return (
    <div className="space-y-8">
      <div className="space-y-2 max-w-3xl">
        <h1 className="text-3xl font-bold tracking-tight text-slate-50 text-balance">
          Divide videos largos en fragmentos exactos sin complicaciones
        </h1>
        <p className="text-base text-slate-400 leading-relaxed">
          Importa una película, documental o grabación por enlace o desde tu PC, elige la duración de cada fragmento, añade subtítulos opcionales y descarga todo listo en MP4 o ZIP.
        </p>
      </div>

      {/* Primary entry points */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('descargar')}
          className="group text-left p-6 bg-[#111827] hover:bg-[#161F31] border border-white/[0.08] hover:border-[#3B82F6]/50 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="w-11 h-11 rounded-lg bg-[#3B82F6]/15 text-[#60A5FA] flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <ArrowRight className="w-5 h-5 text-slate-500 group-hover:text-[#60A5FA] transition-colors shrink-0" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-slate-100">
            Pegar enlace de video
          </h2>
          <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
            Analiza enlaces directos o flujos autorizados para detectar título, duración, formato y calidad antes de descargar al servidor.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('subir')}
          className="group text-left p-6 bg-[#111827] hover:bg-[#161F31] border border-white/[0.08] hover:border-[#3B82F6]/50 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="w-11 h-11 rounded-lg bg-[#3B82F6]/15 text-[#60A5FA] flex items-center justify-center shrink-0">
              <FolderUp className="w-5 h-5" />
            </div>
            <ArrowRight className="w-5 h-5 text-slate-500 group-hover:text-[#60A5FA] transition-colors shrink-0" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-slate-100">
            Subir desde mi PC
          </h2>
          <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
            Carga películas, series o grabaciones en MP4, MKV, MOV o AVI mediante transferencia por partes preparada para archivos grandes.
          </p>
        </button>
      </div>

      {/* Active project quick continuation */}
      {activeProject && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-medium text-slate-400">Proyecto activo en memoria</p>
            <h3 className="text-lg font-semibold text-slate-100 truncate">
              {activeProject.title}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              {activeProject.metadata ? (
                <>
                  <span>Duración: {formatDuration(activeProject.metadata.durationSec)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeProject.metadata.qualityLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(activeProject.metadata.sizeBytes)}</span>
                </>
              ) : (
                <span>{activeProject.progress.message}</span>
              )}
              {activeProject.clips.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">
                    {activeProject.clips.length} fragmentos listos
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeProject.metadata && (
              <button
                type="button"
                onClick={() => onNavigate('cortar')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Scissors className="w-4 h-4" />
                Cortar video
              </button>
            )}
            {activeProject.metadata && (
              <button
                type="button"
                onClick={() => onNavigate('subtitulos')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 border border-white/[0.08] transition-colors whitespace-nowrap shrink-0"
              >
                <Captions className="w-4 h-4" />
                Subtítulos
              </button>
            )}
            {activeProject.clips.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('fragmentos')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 border border-white/[0.08] transition-colors whitespace-nowrap shrink-0"
              >
                <Film className="w-4 h-4" />
                Ver fragmentos
              </button>
            )}
          </div>
        </div>
      )}

      {/* Workflow summary & recent history */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
        <div className="lg:col-span-2 bg-[#111827] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-200">Proyectos recientes</h2>
            <button
              type="button"
              onClick={() => onNavigate('historial')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD] whitespace-nowrap shrink-0"
            >
              <History className="w-3.5 h-3.5" />
              Ver historial completo
            </button>
          </div>

          {recentProjects.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-300 font-medium">Aún no hay videos procesados</p>
              <p className="text-xs text-slate-500">
                Usa Descargar video o Subir desde PC para comenzar tu primer proyecto.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {recentProjects.map((proj) => (
                <div
                  key={proj.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">{proj.title}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                      <span>
                        {proj.metadata ? formatDuration(proj.metadata.durationSec) : 'Sin analizar'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{proj.clips.length} fragmentos</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateEs(proj.updatedAt)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectProject(
                        proj.id,
                        proj.clips.length > 0 ? 'fragmentos' : proj.metadata ? 'cortar' : 'inicio',
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    Abrir
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-200">Flujo en 4 pasos</h2>
          <ol className="space-y-3 text-sm text-slate-400">
            <li className="flex gap-3">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#60A5FA] pt-0.5">01</span>
              <span>Importa tu video por enlace directo autorizado o súbelo desde tu computadora.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#60A5FA] pt-0.5">02</span>
              <span>Elige la duración por fragmento (1 a 10 min o personalizada) y modo de corte.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#60A5FA] pt-0.5">03</span>
              <span>Opcional: genera subtítulos automáticos por voz, personaliza estilo y aplícalo a todos.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#60A5FA] pt-0.5">04</span>
              <span>Reproduce y descarga fragmentos individuales, seleccionados o todos en ZIP.</span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
