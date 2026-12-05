import { AlertCircle, CheckCircle2, FileVideo, FolderUp, Loader2, Scissors, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { uploadFileInChunks, type ChunkUploadProgress } from '../api/client';
import type { NavSection, VideoProject } from '../types';
import { formatBytes, formatDuration } from '../utils/format';

interface UploadPcViewProps {
  activeProject: VideoProject | null;
  onProjectCreated: (project: VideoProject) => void;
  onNavigate: (section: NavSection) => void;
}

const ACCEPTED_EXTENSIONS = '.mp4,.mkv,.mov,.avi,.webm,.m4v,.ts,.flv,.wmv,video/*';

export function UploadPcView({
  activeProject,
  onProjectCreated,
  onNavigate,
}: UploadPcViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<ChunkUploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isUploadedReady =
    activeProject?.sourceType === 'upload' &&
    (activeProject.status === 'ready' || activeProject.status === 'completed') &&
    Boolean(activeProject.metadata);

  function handleFilePicked(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSelectedFile(file);
    setCustomTitle(file.name.replace(/\.[^.]+$/, ''));
  }

  async function handleStartUpload() {
    if (!selectedFile) return;
    setError(null);
    setUploading(true);
    setProgress({
      uploadedBytes: 0,
      totalBytes: selectedFile.size,
      percent: 0,
      currentChunk: 0,
      totalChunks: Math.max(1, Math.ceil(selectedFile.size / (5 * 1024 * 1024))),
      stage: 'uploading',
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const project = await uploadFileInChunks(
        selectedFile,
        customTitle,
        (info) => setProgress(info),
        controller.signal,
      );
      onProjectCreated(project);
      setSelectedFile(null);
      setProgress(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('La carga fue cancelada.');
      } else {
        setError(err instanceof Error ? err.message : 'Error al subir el video.');
      }
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  }

  function handleCancelUpload() {
    abortRef.current?.abort();
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">
          Subir video desde mi PC
        </h1>
        <p className="text-sm text-slate-400">
          Selecciona películas, series, documentales o grabaciones en MP4, MKV, MOV, AVI o WebM. Los archivos grandes se transfieren por partes de 5 MB para evitar cortes.
        </p>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFilePicked(e.dataTransfer.files[0]);
        }}
        className={`p-8 rounded-xl border-2 border-dashed transition-colors text-center space-y-4 ${
          dragOver
            ? 'border-[#3B82F6] bg-[#3B82F6]/10'
            : 'border-white/[0.14] bg-[#111827] hover:border-white/[0.24]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={(e) => handleFilePicked(e.target.files?.[0])}
          className="hidden"
        />

        <div className="w-12 h-12 mx-auto rounded-lg bg-[#3B82F6]/15 text-[#60A5FA] flex items-center justify-center">
          <FolderUp className="w-6 h-6" />
        </div>

        <div className="space-y-1">
          <p className="text-base font-semibold text-slate-100">
            Arrastra un video aquí o explora tus carpetas
          </p>
          <p className="text-xs text-slate-400">
            Compatible con MP4, MKV, MOV, AVI, WebM, M4V y archivos de larga duración
          </p>
        </div>

        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 text-slate-100 text-sm font-medium rounded-lg border border-white/[0.1] transition-colors whitespace-nowrap"
        >
          Seleccionar archivo de video
        </button>
      </div>

      {/* Selected file ready to upload */}
      {selectedFile && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-white/[0.06] text-slate-300 flex items-center justify-center shrink-0">
                <FileVideo className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-100 truncate">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                  Tamaño: {formatBytes(selectedFile.size)} · Partes estimadas:{' '}
                  {Math.max(1, Math.ceil(selectedFile.size / (5 * 1024 * 1024)))}
                </p>
              </div>
            </div>
            {!uploading && (
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                aria-label="Quitar archivo seleccionado"
                className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="upload-project-title" className="block text-xs font-medium text-slate-400">
              Nombre del proyecto
            </label>
            <input
              id="upload-project-title"
              type="text"
              value={customTitle}
              disabled={uploading}
              onChange={(e) => setCustomTitle(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0B0F17] border border-white/[0.12] rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
            />
          </div>

          {uploading && progress ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#60A5FA]" />
                  {progress.stage === 'assembling'
                    ? 'Ensamblando archivo y analizando metadatos con FFprobe...'
                    : `Subiendo parte ${progress.currentChunk} de ${progress.totalChunks} (${formatBytes(progress.uploadedBytes)} / ${formatBytes(progress.totalBytes)})`}
                </span>
                <span className="font-mono tabular-nums text-slate-200 font-medium">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-2 w-full bg-[#0B0F17] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-200"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="px-3.5 py-1.5 text-xs font-medium text-red-300 hover:text-red-200 bg-red-950/40 hover:bg-red-950/60 border border-red-500/30 rounded-lg transition-colors"
                >
                  Cancelar carga
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleStartUpload}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                <FolderUp className="w-4 h-4" />
                Iniciar carga por partes
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 flex items-start gap-2.5 text-sm text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Uploaded Video Verification Player */}
      {isUploadedReady && activeProject?.metadata && (
        <div className="p-6 bg-[#111827] border border-white/[0.08] rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>Video cargado y listo para procesar</span>
              </div>
              <h3 className="text-base font-semibold text-slate-100">{activeProject.title}</h3>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {formatDuration(activeProject.metadata.durationSec)} ·{' '}
                {activeProject.metadata.width}x{activeProject.metadata.height} ·{' '}
                {activeProject.metadata.format} · {formatBytes(activeProject.metadata.sizeBytes)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('cortar')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="w-4 h-4" />
              Ir a Cortar video
            </button>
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
