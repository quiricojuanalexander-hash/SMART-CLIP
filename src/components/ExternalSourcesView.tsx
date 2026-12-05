import { AlertCircle, ExternalLink, Globe2, Languages, Loader2, Search, Play, Download, Scissors } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  analyzeUrl,
  fetchSeriesBiblicasCatalog,
  fetchSeriesBiblicasDetail,
  startUrlDownload,
} from '../api/client';
import type {
  ExternalCatalogItem,
  ExternalSourceDetail,
  NavSection,
  UrlAnalysisResult,
  VideoProject,
} from '../types';

interface Props {
  activeProject: VideoProject | null;
  onProjectCreated: (project: VideoProject) => void;
  onNavigate: (section: NavSection) => void;
}

export function ExternalSourcesView({ activeProject, onProjectCreated, onNavigate }: Props) {
  const [query, setQuery] = useState('');
  const [contentType, setContentType] = useState<'all' | 'series' | 'movies'>('all');
  const [items, setItems] = useState<ExternalCatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<ExternalSourceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [manualAnalysis, setManualAnalysis] = useState<UrlAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  async function loadCatalog(nextQuery = query, nextType = contentType) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchSeriesBiblicasCatalog({ query: nextQuery, type: nextType });
      setItems(result.items);
      if (!result.items.length) setError('No se encontraron resultados visibles en el catálogo público.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el catálogo.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCatalog('', 'all');
  }, []);

  async function selectItem(item: ExternalCatalogItem) {
    setLoading(true);
    setError(null);
    setDetail(null);
    try {
      setDetail(await fetchSeriesBiblicasDetail(item.url));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el contenido.');
    } finally {
      setLoading(false);
    }
  }

  async function analyzeManualUrl(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setManualAnalysis(null);
    if (!manualUrl.trim()) {
      setError('Pega un enlace autorizado de descarga o reproducción.');
      return;
    }
    setAnalyzing(true);
    try {
      setManualAnalysis(await analyzeUrl(manualUrl.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo analizar el enlace.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function importAuthorizedUrl(url: string, title: string) {
    setError(null);
    try {
      const project = await startUrlDownload(url, title);
      onProjectCreated(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la importación.');
    }
  }

  function openExternal(url: string) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Globe2 className="w-5 h-5 text-[#60A5FA]" />
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">Fuentes externas</h1>
        </div>
        <p className="text-sm text-slate-400">
          Catálogo integrado de SeriesBiblicas.net. Solo se importan archivos multimedia directos que la página exponga y autorice.
        </p>
      </div>

      <section className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <span className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-400/20 flex items-center justify-center text-xs text-blue-300">1</span>
          Seleccionar fuente
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <button type="button" className="px-4 py-2.5 rounded-lg bg-[#2563EB] text-white text-sm font-semibold border border-blue-400/30">
            SeriesBiblicas.net
          </button>
          <button type="button" onClick={() => openExternal('https://seriesbiblicas.net/')} className="px-4 py-2.5 rounded-lg bg-white/[0.04] text-slate-200 text-sm border border-white/[0.08] inline-flex items-center gap-2">
            Abrir sitio original <ExternalLink className="w-4 h-4" />
          </button>
        </div>
      </section>

      <section className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
        <form onSubmit={(e) => { e.preventDefault(); void loadCatalog(); }} className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar películas o series..." className="w-full pl-10 pr-4 py-2.5 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm" />
          </div>
          <select value={contentType} onChange={(e) => setContentType(e.target.value as typeof contentType)} className="px-3 py-2.5 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm">
            <option value="all">Todo el catálogo</option>
            <option value="series">Series</option>
            <option value="movies">Películas</option>
          </select>
          <button type="submit" disabled={loading} className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Buscar
          </button>
        </form>

        {error && <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 text-sm text-red-200 flex gap-2"><AlertCircle className="w-4 h-4 mt-0.5" />{error}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {items.map((item) => (
            <button key={item.url} type="button" onClick={() => void selectItem(item)} className="text-left p-3 rounded-xl bg-[#0B0F17] border border-white/[0.08] hover:border-blue-400/40 transition-colors flex gap-3">
              {item.thumbnail ? <img src={item.thumbnail} alt="" className="w-20 h-28 object-cover rounded-lg shrink-0" referrerPolicy="no-referrer" /> : <div className="w-20 h-28 rounded-lg bg-white/[0.04] shrink-0 flex items-center justify-center"><Play className="w-6 h-6 text-slate-600" /></div>}
              <div className="min-w-0 py-1">
                <p className="text-sm font-semibold text-slate-100 line-clamp-3">{item.title}</p>
                <p className="mt-2 text-xs text-slate-500 capitalize">{item.type}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {detail && (
        <section className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            {detail.thumbnail && <img src={detail.thumbnail} alt={detail.title} className="w-full sm:w-40 h-56 object-cover rounded-lg" referrerPolicy="no-referrer" />}
            <div className="flex-1 space-y-3">
              <h2 className="text-xl font-bold text-slate-100">{detail.title}</h2>
              {detail.languages.length > 0 && <div className="flex flex-wrap gap-2 items-center text-sm text-slate-300"><Languages className="w-4 h-4" />{detail.languages.join(' · ')}</div>}
              <button type="button" onClick={() => openExternal(detail.url)} className="px-4 py-2 rounded-lg bg-white/[0.06] border border-white/[0.10] text-sm inline-flex items-center gap-2">
                Abrir página original <ExternalLink className="w-4 h-4" />
              </button>
              {detail.iframeBlocked && <p className="text-xs text-amber-300">El sitio bloquea iframe. Se utiliza navegación segura en una pestaña nueva y no se reproduce contenido protegido dentro de SMART CLIP.</p>}

              {detail.episodes.length > 0 && <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Episódios detectados</p><div className="flex flex-wrap gap-2">{detail.episodes.slice(0, 30).map((episode) => <button key={episode.url} type="button" onClick={() => openExternal(episode.url)} className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/[0.08] text-xs text-slate-300">{episode.title}</button>)}</div></div>}

              {detail.mediaCandidates.length > 0 && <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fuentes multimedia encontradas</p>{detail.mediaCandidates.map((url) => <button key={url} type="button" onClick={() => void importAuthorizedUrl(url, detail.title)} className="mr-2 mb-2 px-3 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/30 text-xs text-emerald-200 inline-flex items-center gap-2"><Download className="w-3.5 h-3.5" />Importar fuente detectada</button>)}</div>}
            </div>
          </div>
        </section>
      )}

      <section className="p-5 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-100">Importación manual autorizada</h2>
          <p className="text-xs text-slate-400">Pega únicamente un enlace que tengas derecho a descargar o una URL multimedia directa MP4/HLS autorizada.</p>
        </div>
        <form onSubmit={analyzeManualUrl} className="flex flex-col sm:flex-row gap-3">
          <input type="url" value={manualUrl} onChange={(e) => setManualUrl(e.target.value)} placeholder="https://.../video.mp4 o .../playlist.m3u8" className="flex-1 px-3.5 py-2.5 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm" />
          <button type="submit" disabled={analyzing} className="px-5 py-2.5 bg-[#2563EB] disabled:opacity-50 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2">{analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Analizar enlace'}</button>
        </form>
        {manualAnalysis?.supportsDirectDownload && <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div><p className="text-sm font-semibold text-emerald-200">Fuente compatible detectada: {manualAnalysis.format}</p><p className="text-xs text-slate-400">SMART CLIP la descargará desde el backend y la enviará al módulo de corte.</p></div><button type="button" onClick={() => void importAuthorizedUrl(manualAnalysis.url, manualAnalysis.title)} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold inline-flex items-center gap-2"><Scissors className="w-4 h-4" />Importar y cortar</button></div>}
        {manualAnalysis && !manualAnalysis.supportsDirectDownload && <div className="p-3.5 rounded-lg bg-amber-950/35 border border-amber-500/30 text-sm text-amber-200"><p>{manualAnalysis.notice}</p><button type="button" onClick={() => openExternal(manualUrl)} className="mt-2 text-xs underline">Abrir opciones oficiales del sitio</button></div>}
      </section>

      {activeProject?.status === 'downloading' && <div className="p-4 rounded-xl bg-[#111827] border border-blue-500/20 text-sm text-slate-300">Descargando/importando {activeProject.title}: {activeProject.progress.percent}%</div>}
      {activeProject?.metadata && <button type="button" onClick={() => onNavigate('cortar')} className="px-4 py-2.5 rounded-lg bg-[#2563EB] text-white text-sm font-semibold inline-flex items-center gap-2"><Scissors className="w-4 h-4" />Ir al módulo de corte</button>}
    </div>
  );
}
