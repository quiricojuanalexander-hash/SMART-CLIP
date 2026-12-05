import {
  AlertCircle,
  Captions,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Scissors,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { startSplitProject } from '../api/client';
import type { CutConfig, CutMode, EncodingMode, NavSection, VideoProject } from '../types';
import {
  estimateClipCount,
  formatBytes,
  formatDuration,
  formatHumanDuration,
  formatTimestamp,
} from '../utils/format';

interface CutVideoViewProps {
  activeProject: VideoProject | null;
  onProjectUpdated: (project: VideoProject) => void;
  onNavigate: (section: NavSection) => void;
}

const DURATION_PRESETS = [
  { label: '1 min', seconds: 60 },
  { label: '2 min', seconds: 120 },
  { label: '3 min', seconds: 180 },
  { label: '4 min', seconds: 240 },
  { label: '5 min', seconds: 300 },
  { label: '6 min', seconds: 360 },
  { label: '7 min', seconds: 420 },
  { label: '8 min', seconds: 480 },
  { label: '9 min', seconds: 540 },
  { label: '10 min', seconds: 600 },
];

export function CutVideoView({
  activeProject,
  onProjectUpdated,
  onNavigate,
}: CutVideoViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const totalSec = activeProject?.metadata?.durationSec ?? 0;
  const [mode, setMode] = useState<CutMode>(activeProject?.cutConfig.mode ?? 'consecutive');
  const [clipDurationSec, setClipDurationSec] = useState<number>(
    activeProject?.cutConfig.clipDurationSec ?? 120,
  );
  const [isCustomPreset, setIsCustomPreset] = useState<boolean>(
    !DURATION_PRESETS.some((p) => p.seconds === (activeProject?.cutConfig.clipDurationSec ?? 120)),
  );
  const [customMin, setCustomMin] = useState<number>(
    Math.floor((activeProject?.cutConfig.clipDurationSec ?? 120) / 60),
  );
  const [customSec, setCustomSec] = useState<number>(
    (activeProject?.cutConfig.clipDurationSec ?? 120) % 60,
  );
  const [rangeStartSec, setRangeStartSec] = useState<number>(
    activeProject?.cutConfig.rangeStartSec ?? 0,
  );
  const [rangeEndSec, setRangeEndSec] = useState<number>(
    activeProject?.cutConfig.rangeEndSec || Math.floor(totalSec),
  );
  const [encodingMode, setEncodingMode] = useState<EncodingMode>(
    activeProject?.cutConfig.encodingMode ?? 'fast_copy',
  );
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(
    activeProject?.cutConfig.burnSubtitles ?? false,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProject?.metadata) return;
    setMode(activeProject.cutConfig.mode);
    setClipDurationSec(activeProject.cutConfig.clipDurationSec);
    setCustomMin(Math.floor(activeProject.cutConfig.clipDurationSec / 60));
    setCustomSec(activeProject.cutConfig.clipDurationSec % 60);
    setIsCustomPreset(
      !DURATION_PRESETS.some((p) => p.seconds === activeProject.cutConfig.clipDurationSec),
    );
    setRangeStartSec(activeProject.cutConfig.rangeStartSec || 0);
    setRangeEndSec(
      activeProject.cutConfig.rangeEndSec > 0
        ? activeProject.cutConfig.rangeEndSec
        : Math.floor(activeProject.metadata.durationSec),
    );
    setEncodingMode(activeProject.cutConfig.encodingMode);
    setBurnSubtitles(activeProject.cutConfig.burnSubtitles);
  }, [activeProject?.id]);

  if (!activeProject || !activeProject.metadata) {
    return (
      <div className="max-w-3xl p-8 bg-[#111827] border border-white/[0.08] rounded-xl text-center space-y-4">
        <Scissors className="w-9 h-9 text-slate-500 mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">
            No hay ningún video cargado todavía
          </h1>
          <p className="text-sm text-slate-400">
            Importa un video desde un enlace o súbelo desde tu computadora para configurar los cortes automáticos.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('descargar')}
            className="px-4 py-2.5 text-sm font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors"
          >
            Descargar por enlace
          </button>
          <button
            type="button"
            onClick={() => onNavigate('subir')}
            className="px-4 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/[0.08] transition-colors"
          >
            Subir desde PC
          </button>
        </div>
      </div>
    );
  }

  const effectiveConfig: CutConfig = {
    mode,
    clipDurationSec: Math.max(5, clipDurationSec),
    rangeStartSec: Math.max(0, Math.min(totalSec, rangeStartSec)),
    rangeEndSec: Math.max(rangeStartSec + 1, Math.min(totalSec, rangeEndSec || totalSec)),
    encodingMode,
    burnSubtitles: burnSubtitles && activeProject.subtitles.length > 0,
  };

  const estimatedClips = estimateClipCount(totalSec, effectiveConfig);
  const isProcessing = activeProject.status === 'processing';
  const hasSubtitles = activeProject.subtitles.length > 0;

  function selectPreset(seconds: number) {
    setIsCustomPreset(false);
    setClipDurationSec(seconds);
    setCustomMin(Math.floor(seconds / 60));
    setCustomSec(seconds % 60);
  }

  function applyCustomTime(min: number, sec: number) {
    const safeMin = Math.max(0, Math.min(600, Math.floor(min || 0)));
    const safeSec = Math.max(0, Math.min(59, Math.floor(sec || 0)));
    const total = Math.max(5, safeMin * 60 + safeSec);
    setIsCustomPreset(true);
    setCustomMin(safeMin);
    setCustomSec(safeSec);
    setClipDurationSec(total);
  }

  function captureVideoTime(target: 'start' | 'end') {
    const current = Math.floor(videoRef.current?.currentTime ?? 0);
    if (target === 'start') {
      const clamped = Math.min(current, Math.max(0, rangeEndSec - 5));
      setRangeStartSec(clamped);
    } else {
      const clamped = Math.max(current, Math.min(Math.floor(totalSec), rangeStartSec + 5));
      setRangeEndSec(clamped);
    }
  }

  async function handleStartSplit() {
    if (!activeProject) return;
    setError(null);
    if (effectiveConfig.mode === 'range' && effectiveConfig.rangeEndSec - effectiveConfig.rangeStartSec < 5) {
      setError('El intervalo seleccionado debe durar al menos 5 segundos.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await startSplitProject(activeProject.id, effectiveConfig);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la división.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-50 truncate">
            {activeProject.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400 font-mono tabular-nums">
            <span className="text-slate-200 font-semibold">
              Duración total: {formatDuration(totalSec)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeProject.metadata.qualityLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{activeProject.metadata.format}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(activeProject.metadata.sizeBytes)}</span>
          </div>
        </div>

        {activeProject.clips.length > 0 && !isProcessing && (
          <button
            type="button"
            onClick={() => onNavigate('fragmentos')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-4 h-4" />
            Ver {activeProject.clips.length} fragmentos listos
          </button>
        )}
      </div>

      {/* Main 2-column split: Configuration + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Controls */}
        <div className="xl:col-span-7 space-y-6">
          {/* 1. Duration per clip */}
          <section className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-slate-100">
                Duración de cada fragmento
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#60A5FA]">
                {formatHumanDuration(effectiveConfig.clipDurationSec)}
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {DURATION_PRESETS.map((preset) => {
                const active = !isCustomPreset && clipDurationSec === preset.seconds;
                return (
                  <button
                    key={preset.seconds}
                    type="button"
                    onClick={() => selectPreset(preset.seconds)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                        : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2] hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setIsCustomPreset(true)}
                className={`col-span-2 sm:col-span-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isCustomPreset
                    ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                    : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2] hover:text-white'
                }`}
              >
                Personalizado
              </button>
            </div>

            {/* Manual minutes & seconds */}
            <div className="pt-2 grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="manual-min" className="block text-xs font-medium text-slate-400">
                  Minutos manuales
                </label>
                <input
                  id="manual-min"
                  type="number"
                  min={0}
                  max={600}
                  value={customMin}
                  onChange={(e) => applyCustomTime(Number(e.target.value), customSec)}
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="manual-sec" className="block text-xs font-medium text-slate-400">
                  Segundos manuales
                </label>
                <input
                  id="manual-sec"
                  type="number"
                  min={0}
                  max={59}
                  value={customSec}
                  onChange={(e) => applyCustomTime(customMin, Number(e.target.value))}
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>
          </section>

          {/* 2. Cut Modality */}
          <section className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
            <h2 className="text-base font-semibold text-slate-100">
              Modalidad de corte
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('consecutive')}
                className={`p-4 text-left rounded-lg border transition-colors ${
                  mode === 'consecutive'
                    ? 'bg-[#2563EB]/15 border-[#3B82F6] text-slate-50'
                    : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                }`}
              >
                <div className="text-sm font-semibold">1. Corte seguido</div>
                <p className="mt-1 text-xs text-slate-400">
                  Divide todo el video de principio a fin en fragmentos consecutivos sin perder contenido.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('range')}
                className={`p-4 text-left rounded-lg border transition-colors ${
                  mode === 'range'
                    ? 'bg-[#2563EB]/15 border-[#3B82F6] text-slate-50'
                    : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                }`}
              >
                <div className="text-sm font-semibold">2. Corte por selección</div>
                <p className="mt-1 text-xs text-slate-400">
                  Elige un intervalo específico del video y divide solamente esa parte.
                </p>
              </button>
            </div>

            {mode === 'range' && (
              <div className="pt-3 border-t border-white/[0.08] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label htmlFor="range-start" className="text-xs font-medium text-slate-400">
                        Inicio (seg): {formatTimestamp(rangeStartSec)}
                      </label>
                      <button
                        type="button"
                        onClick={() => captureVideoTime('start')}
                        className="text-xs text-[#60A5FA] hover:underline whitespace-nowrap"
                      >
                        Usar tiempo del video
                      </button>
                    </div>
                    <input
                      id="range-start"
                      type="range"
                      min={0}
                      max={Math.max(0, Math.floor(totalSec) - 5)}
                      value={rangeStartSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setRangeStartSec(Math.min(val, rangeEndSec - 5));
                      }}
                      className="w-full accent-[#3B82F6]"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label htmlFor="range-end" className="text-xs font-medium text-slate-400">
                        Final (seg): {formatTimestamp(rangeEndSec)}
                      </label>
                      <button
                        type="button"
                        onClick={() => captureVideoTime('end')}
                        className="text-xs text-[#60A5FA] hover:underline whitespace-nowrap"
                      >
                        Usar tiempo del video
                      </button>
                    </div>
                    <input
                      id="range-end"
                      type="range"
                      min={5}
                      max={Math.max(5, Math.floor(totalSec))}
                      value={rangeEndSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setRangeEndSec(Math.max(val, rangeStartSec + 5));
                      }}
                      className="w-full accent-[#3B82F6]"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. FFmpeg Processing Mode */}
          <section className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
            <h2 className="text-base font-semibold text-slate-100">
              Motor de corte FFmpeg
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setEncodingMode('fast_copy')}
                className={`p-4 text-left rounded-lg border transition-colors ${
                  encodingMode === 'fast_copy'
                    ? 'bg-[#2563EB]/15 border-[#3B82F6] text-slate-50'
                    : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Zap className="w-4 h-4 text-[#60A5FA]" />
                  Corte rápido sin recodificar
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Priorizado. Mantiene la calidad original y procesa películas largas en segundos.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setEncodingMode('accurate_encode')}
                className={`p-4 text-left rounded-lg border transition-colors ${
                  encodingMode === 'accurate_encode'
                    ? 'bg-[#2563EB]/15 border-[#3B82F6] text-slate-50'
                    : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Clock className="w-4 h-4 text-slate-300" />
                  Corte exacto por fotograma
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Recodifica H.264/AAC para garantizar cortes exactos al segundo configurado.
                </p>
              </button>
            </div>

            {hasSubtitles && (
              <label className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.08] cursor-pointer">
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-slate-200 flex items-center gap-2">
                    <Captions className="w-4 h-4 text-[#60A5FA]" />
                    Integrar subtítulos directamente en el video
                  </span>
                  <p className="text-xs text-slate-400">
                    Graba los subtítulos configurados en cada fragmento (requiere recodificación).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={burnSubtitles}
                  onChange={(e) => setBurnSubtitles(e.target.checked)}
                  className="w-4 h-4 accent-[#3B82F6]"
                />
              </label>
            )}
          </section>
        </div>

        {/* Right: Video Preview & Action Summary */}
        <div className="xl:col-span-5 space-y-5">
          <div className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
            <h2 className="text-sm font-semibold text-slate-200">Vista previa del video</h2>
            <div className="aspect-video w-full bg-black rounded-lg overflow-hidden border border-white/[0.08]">
              <video
                ref={videoRef}
                key={activeProject.id}
                controls
                preload="metadata"
                poster={`/api/projects/${encodeURIComponent(activeProject.id)}/poster`}
                src={`/api/projects/${encodeURIComponent(activeProject.id)}/source`}
                className="w-full h-full object-contain"
              />
            </div>

            {/* Estimation summary */}
            <div className="p-4 bg-[#0B0F17] border border-white/[0.06] rounded-lg space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Modalidad</span>
                <span className="text-slate-200 font-medium">
                  {mode === 'consecutive' ? 'Corte seguido (completo)' : 'Corte por selección'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Duración por fragmento</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {formatDuration(effectiveConfig.clipDurationSec)}
                </span>
              </div>
              {mode === 'range' && (
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Intervalo elegido</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {formatTimestamp(effectiveConfig.rangeStartSec)} →{' '}
                    {formatTimestamp(effectiveConfig.rangeEndSec)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-sm font-medium text-slate-300">Fragmentos a generar</span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#60A5FA]">
                  {estimatedClips}
                </span>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 flex items-start gap-2 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {isProcessing ? (
              <div className="p-4 bg-[#0B0F17] border border-[#3B82F6]/40 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#60A5FA]" />
                    {activeProject.progress.message}
                  </span>
                  <span className="font-mono tabular-nums text-[#60A5FA] font-semibold">
                    {activeProject.progress.percent}%
                  </span>
                </div>
                <div className="h-2 w-full bg-[#111827] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#3B82F6] transition-all duration-300"
                    style={{ width: `${activeProject.progress.percent}%` }}
                  />
                </div>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  Fragmento {activeProject.progress.currentClip} de{' '}
                  {activeProject.progress.totalClips || estimatedClips} · Puedes cerrar o cambiar de pestaña; el servidor continuará procesando.
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartSplit}
                disabled={submitting || estimatedClips === 0}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                <Scissors className="w-4 h-4" />
                Dividir video en {estimatedClips} fragmentos
              </button>
            )}

            {activeProject.clips.length > 0 && !isProcessing && (
              <button
                type="button"
                onClick={() => onNavigate('fragmentos')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-sm font-medium rounded-lg border border-white/[0.08] transition-colors"
              >
                <Film className="w-4 h-4" />
                Ir a Mis fragmentos ({activeProject.clips.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
