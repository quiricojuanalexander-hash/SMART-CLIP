export type NavSection =
  | 'inicio'
  | 'descargar'
  | 'subir'
  | 'cortar'
  | 'subtitulos'
  | 'fragmentos'
  | 'historial'
  | 'fuentes';

export type SourceType = 'upload' | 'url';

export type ProjectStatus =
  | 'uploading'
  | 'downloading'
  | 'ready'
  | 'processing'
  | 'completed'
  | 'error';

export type CutMode = 'consecutive' | 'range';
export type EncodingMode = 'fast_copy' | 'accurate_encode';

export type SubtitlePosition = 'bottom' | 'middle' | 'top';
export type SubtitlePresetId = 'clasico' | 'moderno' | 'alto_contraste' | 'minimalista';

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleStyle {
  presetId: SubtitlePresetId;
  fontFamily: string;
  fontSize: number; // px in 1080p reference space (e.g. 32 - 72)
  primaryColor: string; // hex #RRGGBB
  outlineColor: string; // hex #RRGGBB
  outlineWidth: number; // 0 - 6
  backgroundEnabled: boolean;
  backgroundColor: string; // hex #RRGGBB
  backgroundOpacity: number; // 0 - 1
  position: SubtitlePosition;
  bold: boolean;
  applyToAllClips: boolean;
}

export interface VideoMetadata {
  title: string;
  filename: string;
  durationSec: number;
  width: number;
  height: number;
  qualityLabel: string;
  format: string;
  videoCodec: string;
  audioCodec: string;
  fps: number;
  sizeBytes: number;
  hasAudio: boolean;
}

export interface VideoClip {
  id: string;
  index: number; // 1-based
  filename: string;
  burnedFilename?: string;
  thumbnailFilename: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  sizeBytes: number;
  burnedSizeBytes?: number;
  hasBurnedSubtitles: boolean;
  downloadCount: number;
}

export interface CutConfig {
  mode: CutMode;
  clipDurationSec: number;
  rangeStartSec: number;
  rangeEndSec: number;
  encodingMode: EncodingMode;
  burnSubtitles: boolean;
}

export interface ProjectJobProgress {
  phase: 'idle' | 'downloading' | 'probing' | 'transcribing' | 'cutting' | 'burning' | 'packaging';
  percent: number;
  currentClip: number;
  totalClips: number;
  message: string;
}

export interface VideoProject {
  id: string;
  title: string;
  sourceType: SourceType;
  sourceUrl?: string;
  status: ProjectStatus;
  errorMessage?: string;
  metadata?: VideoMetadata;
  cutConfig: CutConfig;
  subtitles: SubtitleCue[];
  subtitleLanguage: string;
  subtitleStyle: SubtitleStyle;
  subtitlesStatus: 'none' | 'generating' | 'ready' | 'error';
  subtitlesError?: string;
  clips: VideoClip[];
  progress: ProjectJobProgress;
  downloadState: 'pending' | 'partial' | 'downloaded';
  createdAt: string;
  updatedAt: string;
  processedAt?: string;
}

export interface UrlAnalysisResult {
  valid: boolean;
  url: string;
  title: string;
  format: string;
  qualityLabel: string;
  durationSec: number | null;
  sizeBytes: number | null;
  supportsDirectDownload: boolean;
  availableQualities: Array<{
    label: string;
    url: string;
    format: string;
  }>;
  notice?: string;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  presetId: 'clasico',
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
  applyToAllClips: true,
};

export interface ExternalCatalogItem {
  title: string;
  url: string;
  thumbnail?: string;
  type: 'series' | 'pelicula' | 'otro';
}

export interface ExternalEpisode {
  title: string;
  url: string;
}

export interface ExternalSourceDetail {
  title: string;
  url: string;
  thumbnail?: string;
  languages: string[];
  languageLinks: Record<string, string>;
  episodes: ExternalEpisode[];
  mediaCandidates: string[];
  iframeBlocked: boolean;
}
