import { AlertCircle, CheckCircle2, Download, Link2, Loader2, Scissors } from 'lucide-react';
import { useState } from 'react';
import { analyzeUrl, downloadSourceVideo, startUrlDownload } from '../api/client';
import type { NavSection, UrlAnalysisResult, VideoProject } from '../types';
import { formatBytes, formatDuration } from '../utils/format';

interface DownloadUrlViewProps {
  activeProject: VideoProject | null;
  onProjectCreated: (project: VideoProject) => void;
  onNavigate: (section: NavSection) => void;
}

export function DownloadUrlView({
  activeProject,
  onProjectCreated,
  onNavigate,
}: DownloadUrlViewProps) {
  const [urlInput, setUrlInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [startingDownload, setStartingDownload] = useState(false);
  const [analysis, setAnalysis] = useState<UrlAnalysisResult | null>(null);
  const [selectedQualityUrl, setSelectedQualityUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isDownloadingActive =
    activeProject?.sourceType === 'url' && activeProject.status === 'downloading';
  const isDownloadedReady =
    activeProject?.sourceType === 'url' &&
    (activeProject.status === 'ready' || activeProject.status === 'completed') &&
    Boolean(activeProject.metadata);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAnalysis(null);
    if (!urlInput.trim()) {
      setError('Pega un enlace de video para analizarlo.');
      return;
    }

    setAnalyzing(true);
    try {
      const result = await analyzeUrl(urlInput.trim());
      setAnalysis(result);
      setSelectedQualityUrl(result.availableQualities[0]?.url || result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo analizar el enlace.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleDownload() {
    if (!analysis) return;
    setError(null);
    setStartingDownload(true);
    try {
      const targetUrl = selectedQualityUrl || analysis.url;
      const proj = await startUrlDownload(targetUrl, analysis.title);
      onProjectCreated(proj);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la descarga.');
    } finally {
      setStartingDownload(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">
          Descargar video por enlace
        </h1>
        <p className="text-sm text-slate-400">
          Analiza enlaces directos de video (.mp4, .mov, .mkv, .webm, .m3u8) o fuentes que autoricen descarga mediante mecanismos oficiales, sin evadir DRM ni restricciones de plataformas.
        </p>
      </div>

      {/* URL Input Card */}
      <form
        onSubmit={handleAnalyze}
        className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4"
      >
        <label htmlFor="video-url-input" className="block text-sm font-medium text-slate-200">
          Enlace del video
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="video-url-input"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://servidor.com/mi-video-largo.mp4"
              className="w-full pl-10 pr-4 py-2.5 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#3B82F6] focus:ring-1 focus:ring-[#3B82F6]"
            />
          </div>
          <button
            type="submit"
            disabled={analyzing}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analizando...
              </>
            ) : (
              'Analizar enlace'
            )}
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 flex items-start gap-2.5 text-sm text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </form>

      {/* Analysis Result */}
      {analysis && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-medium text-slate-400">Resultado del análisis</p>
              <h2 className="text-lg font-semibold text-slate-100 break-words">
                {analysis.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                <span>Formato: {analysis.format}</span>
                <span aria-hidden="true">·</span>
                <span>Calidad: {analysis.qualityLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Duración:{' '}
                  {analysis.durationSec !== null ? formatDuration(analysis.durationSec) : 'Desconocida'}
                </span>
                {analysis.sizeBytes !== null && analysis.sizeBytes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Tamaño: {formatBytes(analysis.sizeBytes)}</span>
                  </>
                )}
              </div>
            </div>

            {analysis.supportsDirectDownload && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={startingDownload || isDownloadingActive}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {startingDownload ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Iniciando...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Obtener video en el servidor
                  </>
                )}
              </button>
            )}
          </div>

          {analysis.availableQualities.length > 0 && (
            <div className="space-y-2">
              <label htmlFor="quality-select" className="block text-xs font-medium text-slate-400">
                Calidad disponible
              </label>
              <select
                id="quality-select"
                value={selectedQualityUrl}
                onChange={(e) => setSelectedQualityUrl(e.target.value)}
                className="w-full sm:w-80 px-3.5 py-2 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
              >
                {analysis.availableQualities.map((q) => (
                  <option key={q.url} value={q.url}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {analysis.notice && (
            <div className="p-3.5 rounded-lg bg-amber-950/35 border border-amber-500/30 flex items-start gap-2.5 text-sm text-amber-200">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>{analysis.notice}</p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => window.open(analysis.url, '_blank', 'noopener,noreferrer')}
                    className="text-xs font-medium text-[#60A5FA] hover:underline"
                  >
                    Abrir página oficial y opciones autorizadas
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('subir')}
                    className="text-xs font-medium text-[#60A5FA] hover:underline"
                  >
                    Subir el archivo desde tu PC en su lugar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Download Progress */}
      {isDownloadingActive && activeProject && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-200 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#60A5FA]" />
              {activeProject.progress.message || 'Descargando video en el servidor...'}
            </span>
            <span className="font-mono tabular-nums text-slate-300">
              {activeProject.progress.percent}%
            </span>
          </div>
          <div className="h-2 w-full bg-[#0B0F17] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#3B82F6] transition-all duration-300"
              style={{ width: `${activeProject.progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Downloaded Video Verification Player */}
      {isDownloadedReady && activeProject?.metadata && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>Video descargado y verificado</span>
              </div>
              <h3 className="text-base font-semibold text-slate-100">{activeProject.title}</h3>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {formatDuration(activeProject.metadata.durationSec)} ·{' '}
                {activeProject.metadata.width}x{activeProject.metadata.height} ·{' '}
                {activeProject.metadata.format} · {formatBytes(activeProject.metadata.sizeBytes)}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  try {
                    await downloadSourceVideo(activeProject.id);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'No se pudo descargar el video al equipo.');
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Descargar al PC
              </button>
              <button
                type="button"
                onClick={() => onNavigate('cortar')}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Scissors className="w-4 h-4" />
                Ir a Cortar video
              </button>
            </div>
          </div>

          <div className="aspect-video w-full bg-black rounded-lg overflow-hidden border border-white/[0.08]">
            <video
              key={activeProject.id}
              controls
              preload="metadata"
              poster={`/api/projects/${encodeURIComponent(activeProject.id)}/poster`}
              src={`/api/projects/${encodeURIComponent(activeProject.id)}/source`}
              className="w-full h-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
