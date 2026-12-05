import { GoogleGenAI, Type } from '@google/genai';
import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import type { SubtitleCue, SubtitleStyle } from '../src/types.ts';
import { resolveSafePath, runBinary } from './security.ts';
import { findSourceFile, getProjectById, getProjectDirs, updateProject } from './storage.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LANGUAGE_LABELS: Record<string, string> = {
  auto: 'el idioma original hablado en el audio (detectar automáticamente)',
  es: 'español',
  en: 'inglés',
  pt: 'portugués',
  fr: 'francés',
  de: 'alemán',
  it: 'italiano',
};

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

export function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

export function formatVttTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}.${pad3(ms)}`;
}

export function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.round((safe - Math.floor(safe)) * 100) % 100;
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

export function sliceCuesForWindow(
  cues: SubtitleCue[],
  windowStartSec = 0,
  windowEndSec?: number,
): SubtitleCue[] {
  return cues
    .filter((cue) => {
      if (cue.endSec <= windowStartSec) return false;
      if (windowEndSec !== undefined && cue.startSec >= windowEndSec) return false;
      return true;
    })
    .map((cue) => {
      const shiftedStart = Math.max(0, cue.startSec - windowStartSec);
      const rawEnd =
        windowEndSec !== undefined
          ? Math.min(cue.endSec, windowEndSec) - windowStartSec
          : cue.endSec - windowStartSec;
      const shiftedEnd = Math.max(shiftedStart + 0.15, rawEnd);
      return {
        ...cue,
        startSec: shiftedStart,
        endSec: shiftedEnd,
      };
    });
}

export function cuesToSrt(
  cues: SubtitleCue[],
  windowStartSec = 0,
  windowEndSec?: number,
): string {
  const sliced = sliceCuesForWindow(cues, windowStartSec, windowEndSec);
  if (sliced.length === 0) return '';
  return sliced
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text.trim()}\n`,
    )
    .join('\n');
}

export function cuesToVtt(
  cues: SubtitleCue[],
  windowStartSec = 0,
  windowEndSec?: number,
): string {
  const sliced = sliceCuesForWindow(cues, windowStartSec, windowEndSec);
  const body = sliced
    .map(
      (cue) =>
        `${formatVttTime(cue.startSec)} --> ${formatVttTime(cue.endSec)}\n${cue.text.trim()}\n`,
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

function hexToAssColor(hex: string, opacity = 1): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  // ASS alpha: 00 = fully opaque, FF = fully transparent
  const alphaVal = Math.max(0, Math.min(255, Math.round((1 - opacity) * 255)));
  const a = alphaVal.toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${b}${g}${r}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\r?\n/g, '\\N').replace(/\{/g, '(').replace(/\}/g, ')');
}

export function cuesToAss(
  cues: SubtitleCue[],
  style: SubtitleStyle,
  videoWidth = 1920,
  videoHeight = 1080,
  windowStartSec = 0,
  windowEndSec?: number,
): string {
  const sliced = sliceCuesForWindow(cues, windowStartSec, windowEndSec);
  const alignment = style.position === 'top' ? 8 : style.position === 'middle' ? 5 : 2;
  const marginV = style.position === 'middle' ? 0 : Math.round(videoHeight * 0.055);
  const marginH = Math.round(videoWidth * 0.06);

  // Scale fontSize proportionally to videoHeight (reference 1080p)
  const scaledFontSize = Math.max(16, Math.round((style.fontSize * videoHeight) / 1080));
  const primaryAss = hexToAssColor(style.primaryColor, 1);
  const secondaryAss = hexToAssColor(style.primaryColor, 1);
  const outlineAss = style.backgroundEnabled
    ? hexToAssColor(style.backgroundColor, style.backgroundOpacity)
    : hexToAssColor(style.outlineColor, 1);
  const backAss = style.backgroundEnabled
    ? hexToAssColor(style.backgroundColor, style.backgroundOpacity)
    : hexToAssColor(style.outlineColor, 0.7);
  const borderStyle = style.backgroundEnabled ? 3 : 1;
  const outlinePx = style.backgroundEnabled ? Math.max(6, style.outlineWidth * 2) : style.outlineWidth;
  const shadowPx = style.backgroundEnabled ? 0 : Math.min(2, style.outlineWidth);
  const boldFlag = style.bold ? -1 : 0;

  const header = `[Script Info]
Title: SMART CLIP Subtitles
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily},${scaledFontSize},${primaryAss},${secondaryAss},${outlineAss},${backAss},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outlinePx},${shadowPx},${alignment},${marginH},${marginH},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = sliced
    .map(
      (cue) =>
        `Dialogue: 0,${formatAssTime(cue.startSec)},${formatAssTime(cue.endSec)},Default,,0,0,0,,${escapeAssText(cue.text)}`,
    )
    .join('\n');

  return `${header}${events}\n`;
}

export async function generateSubtitlesForProject(
  projectId: string,
  language: string,
): Promise<SubtitleCue[]> {
  const project = getProjectById(projectId);
  if (!project) throw new Error('Proyecto no encontrado.');
  if (!project.metadata?.hasAudio) {
    throw new Error('El video no contiene pista de audio para transcribir.');
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en el servidor (panel Secrets de AI Studio) para el reconocimiento de voz.',
    );
  }

  const sourcePath = await findSourceFile(projectId);
  if (!sourcePath) throw new Error('Archivo fuente no encontrado.');

  const dirs = getProjectDirs(projectId);
  const totalDuration = project.metadata.durationSec;
  const chunkLengthSec = 600; // 10 minutes per audio chunk (~2.4 MB MP3 at 32kbps)
  const totalChunks = Math.max(1, Math.ceil(totalDuration / chunkLengthSec));
  const langLabel = LANGUAGE_LABELS[language] ?? language;

  await updateProject(projectId, (p) => ({
    ...p,
    subtitleLanguage: language,
    subtitlesStatus: 'generating',
    subtitlesError: undefined,
    progress: {
      phase: 'transcribing',
      percent: 5,
      currentClip: 0,
      totalClips: totalChunks,
      message: 'Extrayendo pista de audio para reconocimiento de voz...',
    },
  }));

  const allCues: SubtitleCue[] = [];

  try {
    for (let i = 0; i < totalChunks; i++) {
      const chunkStart = i * chunkLengthSec;
      const chunkDuration = Math.min(chunkLengthSec, Math.max(1, totalDuration - chunkStart));
      const audioChunkPath = resolveSafePath(dirs.subtitlesDir, `audio_chunk_${i}.mp3`);

      await updateProject(projectId, (p) => ({
        ...p,
        progress: {
          phase: 'transcribing',
          percent: Math.round((i / totalChunks) * 90) + 5,
          currentClip: i + 1,
          totalClips: totalChunks,
          message: `Transcribiendo segmento de audio ${i + 1} de ${totalChunks}...`,
        },
      }));

      const extractRes = await runBinary('ffmpeg', [
        '-y',
        '-ss',
        String(chunkStart),
        '-t',
        String(chunkDuration),
        '-i',
        sourcePath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-b:a',
        '32k',
        '-f',
        'mp3',
        audioChunkPath,
      ]);

      if (extractRes.code !== 0) {
        throw new Error(`No se pudo extraer el audio del video: ${extractRes.stderr.slice(-300)}`);
      }

      const audioBuffer = await fs.readFile(audioChunkPath);
      const base64Audio = audioBuffer.toString('base64');

      const prompt = `Transcribe el habla de este audio con precisión para subtítulos en ${langLabel}.
Reglas obligatorias:
1. Devuelve una lista ordenada cronológicamente de líneas de subtítulos cortas y legibles (máximo 12-14 palabras por línea).
2. "startSec" y "endSec" son tiempos en segundos relativos al inicio de ESTE archivo de audio (entre 0 y ${chunkDuration.toFixed(1)}).
3. Asegúrate de que endSec > startSec y que no haya superposiciones.
4. Si no hay voz en un tramo, omite ese silencio. No inventes texto si no se habla.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/mp3',
                data: base64Audio,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startSec: {
                  type: Type.NUMBER,
                  description: 'Inicio del subtítulo en segundos dentro del clip de audio.',
                },
                endSec: {
                  type: Type.NUMBER,
                  description: 'Fin del subtítulo en segundos dentro del clip de audio.',
                },
                text: {
                  type: Type.STRING,
                  description: 'Texto transcrito del subtítulo.',
                },
              },
              required: ['startSec', 'endSec', 'text'],
            },
          },
        },
      });

      await fs.rm(audioChunkPath, { force: true }).catch(() => undefined);

      const rawJson = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawJson) as Array<{
        startSec: number;
        endSec: number;
        text: string;
      }>;

      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const text = String(item.text ?? '').trim();
          if (!text) continue;
          const relStart = Math.max(0, Math.min(chunkDuration, Number(item.startSec) || 0));
          const relEnd = Math.max(relStart + 0.3, Math.min(chunkDuration, Number(item.endSec) || relStart + 2));
          allCues.push({
            id: uuidv4(),
            startSec: Number((chunkStart + relStart).toFixed(2)),
            endSec: Number((chunkStart + relEnd).toFixed(2)),
            text,
          });
        }
      }
    }

    allCues.sort((a, b) => a.startSec - b.startSec);

    await saveSubtitleFiles(projectId, allCues);

    await updateProject(projectId, (p) => ({
      ...p,
      subtitles: allCues,
      subtitleLanguage: language,
      subtitlesStatus: 'ready',
      subtitlesError: undefined,
      progress: {
        phase: 'idle',
        percent: 100,
        currentClip: totalChunks,
        totalClips: totalChunks,
        message: `Subtítulos generados (${allCues.length} líneas)`,
      },
    }));

    return allCues;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al generar subtítulos.';
    await updateProject(projectId, (p) => ({
      ...p,
      subtitlesStatus: 'error',
      subtitlesError: message,
      progress: {
        phase: 'idle',
        percent: 0,
        currentClip: 0,
        totalClips: 0,
        message,
      },
    }));
    throw err;
  }
}

export async function saveSubtitleFiles(projectId: string, cues: SubtitleCue[]): Promise<void> {
  const dirs = getProjectDirs(projectId);
  const srtPath = resolveSafePath(dirs.subtitlesDir, 'subtitles.srt');
  const vttPath = resolveSafePath(dirs.subtitlesDir, 'subtitles.vtt');
  await fs.writeFile(srtPath, cuesToSrt(cues), 'utf8');
  await fs.writeFile(vttPath, cuesToVtt(cues), 'utf8');
}
