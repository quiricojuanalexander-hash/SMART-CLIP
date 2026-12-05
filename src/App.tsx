/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Captions,
  Film,
  FolderUp,
  Globe2,
  History,
  Home,
  Link2,
  Loader2,
  Menu,
  Scissors,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchProject, fetchProjects } from './api/client';
import { CutVideoView } from './components/CutVideoView';
import { DownloadUrlView } from './components/DownloadUrlView';
import { FragmentsView } from './components/FragmentsView';
import { HistoryView } from './components/HistoryView';
import { HomeView } from './components/HomeView';
import { SubtitlesView } from './components/SubtitlesView';
import { UploadPcView } from './components/UploadPcView';
import { ExternalSourcesView } from './components/ExternalSourcesView';
import type { NavSection, VideoProject } from './types';

const ACTIVE_PROJECT_KEY = 'smartclip_active_project_id';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'inicio', label: 'Inicio', icon: Home },
  { id: 'descargar', label: 'Descargar video', icon: Link2 },
  { id: 'subir', label: 'Subir desde PC', icon: FolderUp },
  { id: 'cortar', label: 'Cortar video', icon: Scissors },
  { id: 'subtitulos', label: 'Subtítulos', icon: Captions },
  { id: 'fragmentos', label: 'Mis fragmentos', icon: Film },
  { id: 'historial', label: 'Historial', icon: History },
  { id: 'fuentes', label: 'Fuentes externas', icon: Globe2 },
];

export default function App() {
  const [section, setSection] = useState<NavSection>('inicio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(ACTIVE_PROJECT_KEY);
    } catch {
      return null;
    }
  });
  const [loadingInit, setLoadingInit] = useState(true);

  const loadAllProjects = useCallback(async () => {
    try {
      const list = await fetchProjects();
      setProjects(list);
      setActiveProjectId((currentId) => {
        if (currentId && list.some((p) => p.id === currentId)) {
          return currentId;
        }
        const running = list.find(
          (p) =>
            p.status === 'processing' ||
            p.status === 'downloading' ||
            p.subtitlesStatus === 'generating',
        );
        if (running) return running.id;
        return list[0]?.id ?? null;
      });
    } catch {
      // Keep current state if transient network glitch occurs
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    void loadAllProjects();
  }, [loadAllProjects]);

  useEffect(() => {
    try {
      if (activeProjectId) {
        sessionStorage.setItem(ACTIVE_PROJECT_KEY, activeProjectId);
      } else {
        sessionStorage.removeItem(ACTIVE_PROJECT_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const isBusy = Boolean(
    activeProject &&
      (activeProject.status === 'downloading' ||
        activeProject.status === 'processing' ||
        activeProject.subtitlesStatus === 'generating'),
  );

  // Poll active background task every 1.2s until finished
  useEffect(() => {
    if (!activeProject || !isBusy) return;
    const id = activeProject.id;
    const timer = setInterval(async () => {
      try {
        const fresh = await fetchProject(id);
        setProjects((prev) => {
          const idx = prev.findIndex((p) => p.id === fresh.id);
          if (idx === -1) return [fresh, ...prev];
          const copy = [...prev];
          copy[idx] = fresh;
          return copy;
        });
      } catch {
        // Retry on next tick
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [activeProject?.id, isBusy]);

  function handleUpsertProject(project: VideoProject) {
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === project.id);
      if (idx === -1) return [project, ...prev];
      const copy = [...prev];
      copy[idx] = project;
      return copy;
    });
    setActiveProjectId(project.id);
  }

  async function handleRefreshProject(projectId: string) {
    try {
      const fresh = await fetchProject(projectId);
      handleUpsertProject(fresh);
    } catch {
      void loadAllProjects();
    }
  }

  function handleSelectProject(projectId: string, nextSection?: NavSection) {
    setActiveProjectId(projectId);
    if (nextSection) setSection(nextSection);
    setMobileMenuOpen(false);
  }

  function navigateTo(next: NavSection) {
    setSection(next);
    setMobileMenuOpen(false);
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Inicio';

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0E1420] border-r border-white/[0.08]">
        <div className="h-16 px-6 flex items-center border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => navigateTo('inicio')}
            className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            SMART CLIP
          </button>
        </div>

        <nav aria-label="Menú principal" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badgeCount =
              item.id === 'fragmentos' && activeProject?.clips.length
                ? activeProject.clips.length
                : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {activeProject && (
          <div className="p-4 border-t border-white/[0.08] space-y-1">
            <p className="text-[11px] font-medium text-slate-500">Proyecto actual</p>
            <p className="text-xs font-medium text-slate-200 truncate">{activeProject.title}</p>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0E1420] border-r border-white/[0.08] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
              <span className="text-lg font-extrabold tracking-tight text-white">SMART CLIP</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-white/[0.08] bg-[#0B0F17]/95 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 whitespace-nowrap">SMART CLIP</span>
              <span className="text-slate-600" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-100 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeProject?.metadata && section !== 'cortar' && (
              <button
                type="button"
                onClick={() => navigateTo('cortar')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3.5 h-3.5" />
                Cortar video
              </button>
            )}
            {(!activeProject || !activeProject.metadata) && section !== 'subir' && (
              <button
                type="button"
                onClick={() => navigateTo('subir')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <FolderUp className="w-3.5 h-3.5" />
                Subir video
              </button>
            )}
          </div>
        </header>

        {/* Background task banner */}
        {isBusy && activeProject && (
          <div className="px-4 sm:px-8 py-2.5 bg-[#111827] border-b border-[#3B82F6]/30 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#60A5FA] shrink-0" />
              <span className="text-slate-200 truncate">
                {activeProject.title}: {activeProject.progress.message}
              </span>
            </div>
            <span className="font-mono tabular-nums font-semibold text-[#60A5FA] shrink-0">
              {activeProject.progress.percent}%
            </span>
          </div>
        )}

        {/* Active View */}
        <main className="flex-1 p-4 sm:p-8">
          {loadingInit ? (
            <div className="flex items-center gap-3 text-sm text-slate-400 py-12">
              <Loader2 className="w-4 h-4 animate-spin text-[#60A5FA]" />
              <span>Cargando proyectos guardados...</span>
            </div>
          ) : (
            <>
              {section === 'inicio' && (
                <HomeView
                  activeProject={activeProject}
                  projects={projects}
                  onNavigate={navigateTo}
                  onSelectProject={handleSelectProject}
                />
              )}
              {section === 'descargar' && (
                <DownloadUrlView
                  activeProject={activeProject}
                  onProjectCreated={handleUpsertProject}
                  onNavigate={navigateTo}
                />
              )}
              {section === 'fuentes' && (
                <ExternalSourcesView
                  activeProject={activeProject}
                  onProjectCreated={handleUpsertProject}
                  onNavigate={navigateTo}
                />
              )}
              {section === 'subir' && (
                <UploadPcView
                  activeProject={activeProject}
                  onProjectCreated={handleUpsertProject}
                  onNavigate={navigateTo}
                />
              )}
              {section === 'cortar' && (
                <CutVideoView
                  activeProject={activeProject}
                  onProjectUpdated={handleUpsertProject}
                  onNavigate={navigateTo}
                />
              )}
              {section === 'subtitulos' && (
                <SubtitlesView
                  activeProject={activeProject}
                  onProjectUpdated={handleUpsertProject}
                  onNavigate={navigateTo}
                />
              )}
              {section === 'fragmentos' && (
                <FragmentsView
                  activeProject={activeProject}
                  onNavigate={navigateTo}
                  onRefreshProject={handleRefreshProject}
                />
              )}
              {section === 'historial' && (
                <HistoryView
                  projects={projects}
                  activeProjectId={activeProjectId}
                  onSelectProject={handleSelectProject}
                  onProjectsChanged={loadAllProjects}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
