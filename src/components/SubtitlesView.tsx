import {
  AlertCircle,
  Captions,
  CheckCircle2,
  Download,
  Flame,
  Loader2,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  saveSubtitlesAndStyle,
  startBurnSubtitles,
  startSubtitleGeneration,
} from '../api/client';
import type {
  NavSection,
  SubtitleCue,
  SubtitlePosition,
  SubtitlePresetId,
  SubtitleStyle,
  VideoProject,
} from '../types';
import { formatTimestamp } from '../utils/format';

interface SubtitlesViewProps {
  activeProject: VideoProject | null;
  onProjectUpdated: (project: VideoProject) => void;
  onNavigate: (section: NavSection) => void;
}

const LANGUAGES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'Inglés' },
  { code: 'pt', label: 'Portugués' },
  { code: 'fr', label: 'Francés' },
  { code: 'de', label: 'Alemán' },
  { code: 'it', label: 'Italiano' },
  { code: 'auto', label: 'Detectar automáticamente' },
];

const FONTS = [
  { value: 'Noto Sans', label: 'Noto Sans' },
  { value: 'DejaVu Sans', label: 'DejaVu Sans' },
  { value: 'Liberation Sans', label: 'Liberation Sans' },
  { value: 'Liberation Serif', label: 'Liberation Serif' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono' },
];

const STYLE_PRESETS: Array<{
  id: SubtitlePresetId;
  label: string;
  patch: Partial<SubtitleStyle>;
}> = [
  {
    id: 'clasico',
    label: 'Clásico TV',
    patch: {
      fontFamily: 'Noto Sans',
      fontSize: 44,
      primaryColor: '#FFFFFF',
      outlineColor: '#000000',
      outlineWidth: 3,
      backgroundEnabled: true,
      backgroundColor: '#000000',
      backgroundOpacity: 0.65,
      position: 'bottom',
      bold: true,
    },
  },
  {
    id: 'moderno',
    label: 'Moderno Social',
    patch: {
      fontFamily: 'DejaVu Sans',
      fontSize: 52,
      primaryColor: '#FACC15',
      outlineColor: '#000000',
      outlineWidth: 4,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      position: 'bottom',
      bold: true,
    },
  },
  {
    id: 'alto_contraste',
    label: 'Alto Contraste',
    patch: {
      fontFamily: 'Liberation Sans',
      fontSize: 46,
      primaryColor: '#FFFFFF',
      outlineColor: '#0F172A',
      outlineWidth: 2,
      backgroundEnabled: true,
      backgroundColor: '#0F172A',
      backgroundOpacity: 0.9,
      position: 'bottom',
      bold: true,
    },
  },
  {
    id: 'minimalista',
    label: 'Minimalista',
    patch: {
      fontFamily: 'Noto Sans',
      fontSize: 38,
      primaryColor: '#F8FAFC',
      outlineColor: '#000000',
      outlineWidth: 2,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      position: 'bottom',
      bold: false,
    },
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function SubtitlesView({
  activeProject,
  onProjectUpdated,
  onNavigate,
}: SubtitlesViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const [language, setLanguage] = useState(activeProject?.subtitleLanguage || 'es');
  const [style, setStyle] = useState<SubtitleStyle>(
    activeProject?.subtitleStyle ?? STYLE_PRESETS[0].patch as SubtitleStyle,
  );
  const [cues, setCues] = useState<SubtitleCue[]>(activeProject?.subtitles ?? []);
  const [currentTime, setCurrentTime] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProject) return;
    setLanguage(activeProject.subtitleLanguage || 'es');
    setStyle(activeProject.subtitleStyle);
    setCues(activeProject.subtitles);
  }, [activeProject?.id, activeProject?.subtitles.length, activeProject?.subtitlesStatus]);

  const activePreviewText = useMemo(() => {
    const match = cues.find((c) => currentTime >= c.startSec && currentTime <= c.endSec);
    if (match) return match.text;
    if (cues.length > 0 && currentTime === 0) return cues[0].text;
    return 'Vista previa de subtítulos con el estilo seleccionado';
  }, [cues, currentTime]);

  if (!activeProject || !activeProject.metadata) {
    return (
      <div className="max-w-3xl p-8 bg-[#111827] border border-white/[0.08] rounded-xl text-center space-y-4">
        <Captions className="w-9 h-9 text-slate-500 mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">
            Primero importa un video
          </h1>
          <p className="text-sm text-slate-400">
            Para generar subtítulos por voz y previsualizar estilos, carga primero un video desde enlace o desde tu PC.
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

  const isGenerating = activeProject.subtitlesStatus === 'generating';
  const isBurning = activeProject.status === 'processing' && activeProject.progress.phase === 'burning';

  async function handleGenerateSpeechSubtitles() {
    if (!activeProject) return;
    setError(null);
    setNotice(null);
    try {
      const updated = await startSubtitleGeneration(activeProject.id, language);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la transcripción.');
    }
  }

  async function handleSaveStyleAndCues(applyAllMessage?: string) {
    if (!activeProject) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const updated = await saveSubtitlesAndStyle(activeProject.id, {
        subtitles: cues,
        subtitleStyle: { ...style, applyToAllClips: true },
        subtitleLanguage: language,
      });
      onProjectUpdated(updated);
      setNotice(applyAllMessage || 'Subtítulos y estilo guardados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  }

  async function handleBurnIntoClips() {
    if (!activeProject) return;
    setError(null);
    setNotice(null);
    try {
      await saveSubtitlesAndStyle(activeProject.id, {
        subtitles: cues,
        subtitleStyle: { ...style, applyToAllClips: true },
        subtitleLanguage: language,
      });
      const updated = await startBurnSubtitles(activeProject.id);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron integrar los subtítulos.');
    }
  }

  function applyPreset(presetId: SubtitlePresetId) {
    const found = STYLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setStyle((prev) => ({ ...prev, ...found.patch, presetId }));
  }

  function updateCue(id: string, patch: Partial<SubtitleCue>) {
    setCues((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function addCue() {
    const lastEnd = cues.length > 0 ? cues[cues.length - 1].endSec : 0;
    setCues((prev) => [
      ...prev,
      {
        id: crypto.randomUUID ? crypto.randomUUID() : `cue_${Date.now()}`,
        startSec: Number(lastEnd.toFixed(1)),
        endSec: Number((lastEnd + 3).toFixed(1)),
        text: 'Nuevo subtítulo',
      },
    ]);
  }

  function removeCue(id: string) {
    setCues((prev) => prev.filter((c) => c.id !== id));
  }

  const positionClass =
    style.position === 'top'
      ? 'top-5'
      : style.position === 'middle'
        ? 'top-1/2 -translate-y-1/2'
        : 'bottom-12';

  const previewFontSizePx = Math.max(13, Math.round((style.fontSize / 1080) * 340));

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            Subtítulos automáticos y estilo
          </h1>
          <p className="text-sm text-slate-400">
            Genera subtítulos por reconocimiento de voz, personaliza su aspecto con vista previa en vivo y descárgalos en SRT/VTT o integrados en tus fragmentos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href={
              cues.length > 0
                ? `/api/projects/${encodeURIComponent(activeProject.id)}/subtitles/download?format=srt`
                : undefined
            }
            aria-disabled={cues.length === 0}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              cues.length > 0
                ? 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 border-white/[0.1]'
                : 'bg-white/[0.02] text-slate-600 border-white/[0.05] pointer-events-none'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Descargar SRT
          </a>
          <a
            href={
              cues.length > 0
                ? `/api/projects/${encodeURIComponent(activeProject.id)}/subtitles/download?format=vtt`
                : undefined
            }
            aria-disabled={cues.length === 0}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              cues.length > 0
                ? 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 border-white/[0.1]'
                : 'bg-white/[0.02] text-slate-600 border-white/[0.05] pointer-events-none'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Descargar VTT
          </a>
        </div>
      </div>

      {/* Speech Recognition Bar */}
      <div className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="sub-lang" className="block text-xs font-medium text-slate-400">
              Idioma del audio
            </label>
            <select
              id="sub-lang"
              value={language}
              disabled={isGenerating}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleGenerateSpeechSubtitles}
              disabled={isGenerating}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Reconociendo voz...
                </>
              ) : (
                <>
                  <Captions className="w-4 h-4" />
                  Generar subtítulos automáticamente
                </>
              )}
            </button>
          </div>
        </div>

        <div className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
          {cues.length} líneas activas
        </div>
      </div>

      {isGenerating && (
        <div className="p-4 bg-[#111827] border border-[#3B82F6]/40 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#60A5FA]" />
              {activeProject.progress.message}
            </span>
            <span className="font-mono tabular-nums text-[#60A5FA]">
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

      {(error || activeProject.subtitlesError) && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 flex items-start gap-2.5 text-sm text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{error || activeProject.subtitlesError}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-950/40 border border-emerald-500/30 flex items-start gap-2.5 text-sm text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Main 2-Column Layout: Style Controls + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Style Controls */}
        <div className="xl:col-span-5 p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-5">
          <h2 className="text-base font-semibold text-slate-100">Estilo visual</h2>

          {/* Presets */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-400">Estilos predefinidos</span>
            <div className="grid grid-cols-2 gap-2">
              {STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                    style.presetId === preset.id
                      ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                      : 'bg-[#0B0F17] border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Font & Size */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="sub-font" className="block text-xs font-medium text-slate-400">
                Tipografía
              </label>
              <select
                id="sub-font"
                value={style.fontFamily}
                onChange={(e) => setStyle({ ...style, fontFamily: e.target.value })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
              >
                {FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="sub-size" className="block text-xs font-medium text-slate-400">
                Tamaño ({style.fontSize} px)
              </label>
              <input
                id="sub-size"
                type="range"
                min={24}
                max={72}
                value={style.fontSize}
                onChange={(e) => setStyle({ ...style, fontSize: Number(e.target.value) })}
                className="w-full accent-[#3B82F6] mt-2"
              />
            </div>
          </div>

          {/* Color & Position */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="sub-color" className="block text-xs font-medium text-slate-400">
                Color de texto
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="sub-color"
                  type="color"
                  value={style.primaryColor}
                  onChange={(e) => setStyle({ ...style, primaryColor: e.target.value })}
                  className="w-10 h-9 rounded border border-white/[0.12] bg-[#0B0F17] cursor-pointer"
                />
                <span className="text-xs font-mono text-slate-300 uppercase">
                  {style.primaryColor}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-400">Posición</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['bottom', 'middle', 'top'] as SubtitlePosition[]).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setStyle({ ...style, position: pos })}
                    className={`py-2 text-xs font-medium rounded-lg border transition-colors ${
                      style.position === pos
                        ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                        : 'bg-[#0B0F17] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    {pos === 'bottom' ? 'Inferior' : pos === 'middle' ? 'Centro' : 'Superior'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Outline */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="sub-outline-w" className="block text-xs font-medium text-slate-400">
                Contorno ({style.outlineWidth} px)
              </label>
              <input
                id="sub-outline-w"
                type="range"
                min={0}
                max={6}
                value={style.outlineWidth}
                onChange={(e) => setStyle({ ...style, outlineWidth: Number(e.target.value) })}
                className="w-full accent-[#3B82F6] mt-2"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="sub-outline-c" className="block text-xs font-medium text-slate-400">
                Color de contorno
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="sub-outline-c"
                  type="color"
                  value={style.outlineColor}
                  onChange={(e) => setStyle({ ...style, outlineColor: e.target.value })}
                  className="w-10 h-9 rounded border border-white/[0.12] bg-[#0B0F17] cursor-pointer"
                />
                <span className="text-xs font-mono text-slate-300 uppercase">
                  {style.outlineColor}
                </span>
              </div>
            </div>
          </div>

          {/* Background box */}
          <div className="pt-2 border-t border-white/[0.08] space-y-3">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-sm font-medium text-slate-200">Fondo detrás del texto</span>
              <input
                type="checkbox"
                checked={style.backgroundEnabled}
                onChange={(e) => setStyle({ ...style, backgroundEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#3B82F6]"
              />
            </label>

            {style.backgroundEnabled && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="sub-bg-color" className="block text-xs font-medium text-slate-400">
                    Color de fondo
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="sub-bg-color"
                      type="color"
                      value={style.backgroundColor}
                      onChange={(e) => setStyle({ ...style, backgroundColor: e.target.value })}
                      className="w-10 h-9 rounded border border-white/[0.12] bg-[#0B0F17] cursor-pointer"
                    />
                    <span className="text-xs font-mono text-slate-300 uppercase">
                      {style.backgroundColor}
                    </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="sub-bg-op" className="block text-xs font-medium text-slate-400">
                    Opacidad ({Math.round(style.backgroundOpacity * 100)}%)
                  </label>
                  <input
                    id="sub-bg-op"
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={style.backgroundOpacity}
                    onChange={(e) =>
                      setStyle({ ...style, backgroundOpacity: Number(e.target.value) })
                    }
                    className="w-full accent-[#3B82F6] mt-2"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                handleSaveStyleAndCues('Estilo aplicado a todos los fragmentos del proyecto.')
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-sm font-medium rounded-lg border border-white/[0.1] transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Aplicar el mismo estilo a todos los fragmentos
            </button>

            {activeProject.clips.length > 0 && (
              <button
                type="button"
                disabled={isBurning || cues.length === 0}
                onClick={handleBurnIntoClips}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
              >
                {isBurning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Integrando ({activeProject.progress.percent}%)...
                  </>
                ) : (
                  <>
                    <Flame className="w-4 h-4" />
                    Generar versión con subtítulos integrados
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Live Video Preview + Cue Editor */}
        <div className="xl:col-span-7 space-y-5">
          <div className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-200">Vista previa en vivo</h2>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {formatTimestamp(currentTime)}
              </span>
            </div>

            <div className="relative aspect-video w-full bg-black rounded-lg overflow-hidden border border-white/[0.08]">
              <video
                ref={videoRef}
                key={activeProject.id}
                controls
                preload="metadata"
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                poster={`/api/projects/${encodeURIComponent(activeProject.id)}/poster`}
                src={`/api/projects/${encodeURIComponent(activeProject.id)}/source`}
                className="w-full h-full object-contain"
              />

              {/* Live Subtitle Overlay */}
              <div
                className={`pointer-events-none absolute inset-x-6 flex justify-center text-center ${positionClass}`}
              >
                <span
                  style={{
                    fontFamily: style.fontFamily,
                    fontSize: `${previewFontSizePx}px`,
                    fontWeight: style.bold ? 700 : 400,
                    color: style.primaryColor,
                    backgroundColor: style.backgroundEnabled
                      ? hexToRgba(style.backgroundColor, style.backgroundOpacity)
                      : 'transparent',
                    padding: style.backgroundEnabled ? '4px 12px' : '2px 6px',
                    borderRadius: style.backgroundEnabled ? '6px' : '0',
                    textShadow:
                      style.outlineWidth > 0
                        ? `0 0 ${style.outlineWidth * 1.5}px ${style.outlineColor}, 1px 1px 0 ${style.outlineColor}, -1px -1px 0 ${style.outlineColor}, 1px -1px 0 ${style.outlineColor}, -1px 1px 0 ${style.outlineColor}`
                        : 'none',
                    lineHeight: 1.3,
                  }}
                >
                  {activePreviewText}
                </span>
              </div>
            </div>
          </div>

          {/* Cue List Editor */}
          <div className="bg-[#111827] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-slate-200">
                Líneas de subtítulos ({cues.length})
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addCue}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Añadir línea
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveStyleAndCues('Líneas de subtítulos guardadas.')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Guardar
                </button>
              </div>
            </div>

            {cues.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Genera subtítulos automáticamente por reconocimiento de voz o añade líneas manualmente.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-white/[0.06]">
                {cues.map((cue) => (
                  <div key={cue.id} className="p-3.5 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={cue.startSec}
                        onChange={(e) => updateCue(cue.id, { startSec: Number(e.target.value) })}
                        aria-label="Inicio en segundos"
                        className="w-20 px-2 py-1.5 bg-[#0B0F17] border border-white/[0.1] rounded text-xs font-mono tabular-nums text-slate-200"
                      />
                      <span className="text-xs text-slate-500">→</span>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={cue.endSec}
                        onChange={(e) => updateCue(cue.id, { endSec: Number(e.target.value) })}
                        aria-label="Final en segundos"
                        className="w-20 px-2 py-1.5 bg-[#0B0F17] border border-white/[0.1] rounded text-xs font-mono tabular-nums text-slate-200"
                      />
                    </div>
                    <input
                      type="text"
                      value={cue.text}
                      onChange={(e) => updateCue(cue.id, { text: e.target.value })}
                      className="flex-1 w-full px-3 py-1.5 bg-[#0B0F17] border border-white/[0.1] rounded text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                    />
                    <button
                      type="button"
                      onClick={() => removeCue(cue.id)}
                      aria-label="Eliminar línea"
                      className="p-1.5 text-slate-500 hover:text-red-400 rounded hover:bg-white/[0.05] shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
