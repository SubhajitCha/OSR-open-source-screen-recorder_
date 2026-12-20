import { CaptionSegment, CaptionWord } from '../types';

export type WhisperModelChoice =
  | 'onnx-community/whisper-tiny.en_timestamped'
  | 'onnx-community/whisper-tiny_timestamped'
  | 'onnx-community/whisper-base_timestamped';

export interface WhisperProgressUpdate {
  stage: 'extracting' | 'downloading' | 'transcribing' | 'done';
  progress: number; // 0 to 100
  message: string;
}

interface RawWhisperChunk {
  text?: string;
  timestamp?: [number | null, number | null];
}

interface RawWhisperOutput {
  text?: string;
  chunks?: RawWhisperChunk[];
}

/**
 * Decodes and resamples a video/audio Blob to 16kHz mono Float32Array PCM for Whisper.
 */
export async function extractMono16kAudio(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    await ctx.close().catch(() => {});
    throw new Error('This recording has no decodable audio track for captions.');
  } finally {
    await ctx.close().catch(() => {});
  }

  const targetSampleRate = 16000;
  const targetLength = Math.max(1, Math.ceil(decoded.duration * targetSampleRate));
  const offline = new OfflineAudioContext(1, targetLength, targetSampleRate);

  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);

  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Groups word-level or chunk-level Whisper outputs into readable 4-6 word caption segments.
 */
function buildCaptionSegments(output: RawWhisperOutput, fallbackDuration: number): CaptionSegment[] {
  const chunks = Array.isArray(output?.chunks) ? output.chunks : [];
  if (chunks.length === 0) {
    const fullText = (output?.text || '').trim();
    if (!fullText) return [];
    return [
      {
        id: `cap_${Date.now()}_0`,
        start: 0,
        end: Math.max(1, fallbackDuration),
        text: fullText,
      },
    ];
  }

  // Detect if Whisper returned word-level tokens vs sentence chunks
  const shortChunks = chunks.filter((c) => (c.text || '').trim().split(/\s+/).length <= 2).length;
  const isWordLevel = chunks.length > 0 && shortChunks / chunks.length >= 0.75;

  if (!isWordLevel) {
    const segments: CaptionSegment[] = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const c = chunks[idx];
      const text = (c.text || '').trim();
      if (!text) continue;
      const start = Math.max(0, typeof c.timestamp?.[0] === 'number' ? c.timestamp[0] : 0);
      const end = Math.max(
        start + 0.3,
        typeof c.timestamp?.[1] === 'number'
          ? c.timestamp[1]
          : Math.min(fallbackDuration, start + 3)
      );
      const rawWords = text.split(/\s+/).filter(Boolean);
      const totalChars = rawWords.reduce((acc, w) => acc + Math.max(1, w.length), 0) || 1;
      const duration = end - start;

      // Build proportionally timed words so karaoke highlight & splitting stay smooth
      let cursor = start;
      const timedWords: CaptionWord[] = rawWords.map((w) => {
        const wDur = (Math.max(1, w.length) / totalChars) * duration;
        const wordObj: CaptionWord = { text: w, start: cursor, end: cursor + wDur };
        cursor += wDur;
        return wordObj;
      });

      // Split long Whisper segments into readable <= 6-word caption lines
      for (let i = 0; i < timedWords.length; i += 6) {
        const slice = timedWords.slice(i, i + 6);
        segments.push({
          id: `cap_${Date.now()}_${segments.length}`,
          start: slice[0].start,
          end: Math.max(slice[0].start + 0.3, slice[slice.length - 1].end),
          text: slice.map((w) => w.text).join(' '),
          words: slice,
        });
      }
    }
    return segments;
  }

  const segments: CaptionSegment[] = [];
  let bucket: CaptionWord[] = [];

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const text = bucket
      .map((w) => w.text)
      .join(' ')
      .replace(/\s+([,.!?;:])/g, '$1')
      .trim();
    if (text) {
      segments.push({
        id: `cap_${Date.now()}_${segments.length}`,
        start: bucket[0].start,
        end: Math.max(bucket[0].start + 0.3, bucket[bucket.length - 1].end),
        text,
        words: [...bucket],
      });
    }
    bucket = [];
  };

  for (let i = 0; i < chunks.length; i++) {
    const raw = chunks[i];
    const wordText = (raw.text || '').trim();
    if (!wordText) continue;

    const start = typeof raw.timestamp?.[0] === 'number' ? raw.timestamp[0] : bucket[bucket.length - 1]?.end ?? 0;
    const end =
      typeof raw.timestamp?.[1] === 'number'
        ? raw.timestamp[1]
        : start + 0.35;

    // Start new caption if pause > 0.7s or bucket already has 6 words or ends a sentence
    const prevEnd = bucket[bucket.length - 1]?.end ?? start;
    if (bucket.length > 0 && (start - prevEnd > 0.7 || bucket.length >= 6)) {
      flushBucket();
    }

    const clampedStart = Math.max(0, start);
    const clampedEnd = Math.max(clampedStart + 0.1, end);

    // Attach standalone punctuation tokens to the previous word so highlight indices match 1:1
    if (/^[,.!?;:]+$/.test(wordText) && bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      prev.text = `${prev.text}${wordText}`;
      prev.end = Math.max(prev.end, clampedEnd);
    } else {
      bucket.push({ text: wordText, start: clampedStart, end: clampedEnd });
    }

    if (/[.!?]$/.test(wordText) && bucket.length >= 3) {
      flushBucket();
    }
  }
  flushBucket();

  return segments;
}

/**
 * Runs local Whisper speech-to-text in a dedicated Web Worker (no server, no COOP/COEP needed).
 */
export async function generateCaptionsWithWhisper(
  videoBlob: Blob,
  durationSeconds: number,
  modelId: WhisperModelChoice,
  onProgress: (update: WhisperProgressUpdate) => void
): Promise<CaptionSegment[]> {
  onProgress({ stage: 'extracting', progress: 10, message: 'Extracting audio track...' });
  const audio = await extractMono16kAudio(videoBlob);

  return new Promise<CaptionSegment[]>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/whisperWorker.ts', import.meta.url), {
      type: 'module',
    });

    const jobId = `job_${Date.now()}`;

    worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (msg.id !== jobId) return;

      if (msg.type === 'progress') {
        const pct = typeof msg.progress === 'number' ? Math.round(msg.progress) : 40;
        onProgress({
          stage: 'downloading',
          progress: Math.min(85, Math.max(15, Math.round(15 + pct * 0.65))),
          message: msg.file ? `Loading ${msg.file.split('/').pop()} (${pct}%)` : `Loading model (${pct}%)`,
        });
      } else if (msg.type === 'status') {
        onProgress({
          stage: 'transcribing',
          progress: 85,
          message: msg.message || 'Transcribing audio locally...',
        });
      } else if (msg.type === 'result') {
        worker.terminate();
        const segments = buildCaptionSegments(msg.output as RawWhisperOutput, durationSeconds);
        onProgress({ stage: 'done', progress: 100, message: `Generated ${segments.length} captions` });
        resolve(segments);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.error || 'Failed to transcribe audio.'));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Whisper worker crashed.'));
    };

    worker.postMessage({ id: jobId, audio, modelId }, [audio.buffer]);
  });
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

export function exportCaptionsAsSrt(segments: CaptionSegment[]): string {
  return segments
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${seg.text}\n`
    )
    .join('\n');
}

export function exportCaptionsAsVtt(segments: CaptionSegment[]): string {
  const body = segments
    .map((seg) => `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n${seg.text}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function downloadSubtitleFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
