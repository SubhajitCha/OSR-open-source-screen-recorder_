import { createFile, type Movie, type Sample } from 'mp4box';
import type { CutSegment, SpeedSegment } from '../types';

type MP4BoxArrayBuffer = ArrayBuffer & { fileStart: number };

export interface TimedEdlSegment {
  start: number; // source seconds
  end: number;   // source seconds
  speed: number;
  outStartUs: number;
}

export interface Mp4TimingStats {
  videoDurationSec: number;
  declaredVideoDurationSec: number;
  audioDurationSec: number;
  maxVideoSampleDurationSec: number;
  minVideoSampleDurationSec: number;
  videoSampleCount: number;
  audioSampleCount: number;
  monotonicVideoTimestamps: boolean;
}

export interface Mp4ValidationResult {
  valid: boolean;
  errors: string[];
  stats: Mp4TimingStats;
}

/**
 * Splits [trimStart, trimEnd] into contiguous kept segments excluding cuts and
 * aligned to speed-ramp boundaries, with exact cumulative output microsecond offsets.
 */
export function buildTimedEdlSegments(
  trimStart: number,
  trimEnd: number,
  cuts: CutSegment[],
  speeds: SpeedSegment[]
): { segments: TimedEdlSegment[]; totalDurationSec: number } {
  const safeStart = Math.max(0, trimStart);
  const safeEnd = Math.max(safeStart, trimEnd);
  const points = new Set<number>([safeStart, safeEnd]);

  for (const c of cuts) {
    if (c.start > safeStart && c.start < safeEnd) points.add(c.start);
    if (c.end > safeStart && c.end < safeEnd) points.add(c.end);
  }
  for (const s of speeds) {
    if (s.start > safeStart && s.start < safeEnd) points.add(s.start);
    if (s.end > safeStart && s.end < safeEnd) points.add(s.end);
  }

  const sorted = Array.from(points).sort((a, b) => a - b);
  const segments: TimedEdlSegment[] = [];
  let outStartUs = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b - a < 0.005) continue;
    const mid = (a + b) / 2;
    if (cuts.some((c) => mid >= c.start && mid < c.end)) continue;

    const spd = speeds.find((s) => mid >= s.start && mid < s.end);
    const speed = spd ? Math.max(0.25, Math.min(8, spd.speed)) : 1.0;

    segments.push({ start: a, end: b, speed, outStartUs });
    outStartUs += Math.round(((b - a) / speed) * 1_000_000);
  }

  return {
    segments,
    totalDurationSec: Math.max(0, outStartUs / 1_000_000),
  };
}

/**
 * Maps a source presentation timestamp (in microseconds) through the EDL segments.
 * Returns null if the timestamp falls inside a cut or outside [trimStart, trimEnd].
 */
export function mapSourceUsToOutputUs(
  srcUs: number,
  segments: TimedEdlSegment[]
): { outUs: number; speed: number } | null {
  const srcSec = srcUs / 1_000_000;
  for (const seg of segments) {
    if (srcSec >= seg.start - 0.002 && srcSec <= seg.end + 0.002) {
      const clampedUs = Math.max(
        Math.round(seg.start * 1_000_000),
        Math.min(Math.round(seg.end * 1_000_000), srcUs)
      );
      const localUs = clampedUs - Math.round(seg.start * 1_000_000);
      return {
        outUs: seg.outStartUs + Math.round(localUs / seg.speed),
        speed: seg.speed,
      };
    }
  }
  return null;
}

/**
 * Computes a positive, bounded frame duration from adjacent timestamps (preserving VFR
 * while preventing multi-second gaps from stalled frames).
 */
export function clampFrameDurationUs(
  rawDurationUs: number,
  maxAllowedUs = 500_000,
  fallbackUs = 33_333
): number {
  if (!Number.isFinite(rawDurationUs) || rawDurationUs <= 0) return fallbackUs;
  return Math.max(1000, Math.min(maxAllowedUs, Math.round(rawDurationUs)));
}

/**
 * Inspects an exported MP4 Blob using mp4box and validates track durations,
 * sample timestamp monotonicity, and absence of multi-second sample duration spikes.
 */
export async function validateExportedMp4Blob(
  blob: Blob,
  expectedDurationSec: number
): Promise<Mp4ValidationResult> {
  const errors: string[] = [];

  const parsed = await new Promise<{
    info: Movie;
    videoSamples: Sample[];
    audioSamples: Sample[];
  }>(async (resolve, reject) => {
    const mp4box = createFile();
    const videoSamples: Sample[] = [];
    const audioSamples: Sample[] = [];
    let infoRef: Movie | null = null;
    let vId: number | null = null;
    let aId: number | null = null;

    mp4box.onError = (_m: string, msg: string) => reject(new Error(msg));
    mp4box.onReady = (info: Movie) => {
      infoRef = info;
      const vt = info.videoTracks[0];
      const at = info.audioTracks[0];
      if (vt) {
        vId = vt.id;
        mp4box.setExtractionOptions(vt.id, null, { nbSamples: 1000 });
      }
      if (at) {
        aId = at.id;
        mp4box.setExtractionOptions(at.id, null, { nbSamples: 1000 });
      }
      mp4box.start();
    };
    mp4box.onSamples = (id: number, _u: unknown, samples: Sample[]) => {
      for (const s of samples) {
        if (id === vId) videoSamples.push(s);
        else if (id === aId) audioSamples.push(s);
      }
      const last = samples[samples.length - 1]?.number;
      if (typeof last === 'number') {
        try {
          (mp4box as unknown as { releaseUsedSamples?: (tid: number, num: number) => void }).releaseUsedSamples?.(
            id,
            last
          );
        } catch {}
      }
    };

    try {
      const chunkSize = 2 * 1024 * 1024;
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        const ab = (await blob.slice(offset, Math.min(blob.size, offset + chunkSize)).arrayBuffer()) as MP4BoxArrayBuffer;
        ab.fileStart = offset;
        mp4box.appendBuffer(ab);
      }
      mp4box.flush();
      if (!infoRef) {
        reject(new Error('Invalid MP4 container: missing movie header (moov).'));
        return;
      }
      resolve({ info: infoRef, videoSamples, audioSamples });
    } catch (e) {
      reject(e);
    }
  });

  const vt = parsed.info.videoTracks[0];
  const at = parsed.info.audioTracks[0];

  if (!vt || parsed.videoSamples.length === 0) {
    return {
      valid: false,
      errors: ['Exported MP4 contains no video samples.'],
      stats: {
        videoDurationSec: 0,
        declaredVideoDurationSec: 0,
        audioDurationSec: 0,
        maxVideoSampleDurationSec: 0,
        minVideoSampleDurationSec: 0,
        videoSampleCount: 0,
        audioSampleCount: parsed.audioSamples.length,
        monotonicVideoTimestamps: false,
      },
    };
  }

  const vScale = vt.timescale || 30000;
  const declaredVideoDurationSec = (vt.duration || 0) / vScale;

  let vDurSum = 0;
  let maxSampleDurSec = 0;
  let minSampleDurSec = Number.POSITIVE_INFINITY;
  let monotonic = true;
  let prevCts = -Infinity;

  for (const s of parsed.videoSamples) {
    if (s.cts < prevCts) monotonic = false;
    prevCts = s.cts;
    const durSec = (s.duration || 0) / vScale;
    vDurSum += durSec;
    if (durSec > maxSampleDurSec) maxSampleDurSec = durSec;
    if (durSec > 0 && durSec < minSampleDurSec) minSampleDurSec = durSec;
  }
  if (!Number.isFinite(minSampleDurSec)) minSampleDurSec = 0;

  let audioDurationSec = 0;
  if (at && parsed.audioSamples.length > 0) {
    const aScale = at.timescale || 48000;
    for (const s of parsed.audioSamples) {
      audioDurationSec += (s.duration || 0) / aScale;
    }
  }

  if (!monotonic) {
    errors.push('Video sample presentation timestamps are not monotonic.');
  }

  // Flag abnormal multi-second video sample durations (e.g. 1s / 7.6s / 31.8s stalls)
  if (expectedDurationSec > 2 && maxSampleDurSec > 1.5) {
    errors.push(
      `Abnormal video sample duration detected (${maxSampleDurSec.toFixed(2)}s max sample duration).`
    );
  }

  if (Math.abs(vDurSum - declaredVideoDurationSec) > 1.25) {
    errors.push(
      `Video sample durations (${vDurSum.toFixed(2)}s) disagree with track duration (${declaredVideoDurationSec.toFixed(2)}s).`
    );
  }

  if (expectedDurationSec > 1 && Math.abs(vDurSum - expectedDurationSec) > Math.max(2.0, expectedDurationSec * 0.05)) {
    errors.push(
      `Exported video duration (${vDurSum.toFixed(2)}s) does not match expected timeline (${expectedDurationSec.toFixed(2)}s).`
    );
  }

  if (audioDurationSec > 0 && audioDurationSec - vDurSum > 1.5) {
    errors.push(
      `Audio duration (${audioDurationSec.toFixed(2)}s) exceeds video duration (${vDurSum.toFixed(2)}s).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      videoDurationSec: vDurSum,
      declaredVideoDurationSec,
      audioDurationSec,
      maxVideoSampleDurationSec: maxSampleDurSec,
      minVideoSampleDurationSec: minSampleDurSec,
      videoSampleCount: parsed.videoSamples.length,
      audioSampleCount: parsed.audioSamples.length,
      monotonicVideoTimestamps: monotonic,
    },
  };
}
