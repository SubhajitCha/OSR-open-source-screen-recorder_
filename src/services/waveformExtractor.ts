const waveformCache = new WeakMap<Blob, Promise<number[]>>();

/**
 * Decodes audio from a video/audio Blob once (cached per Blob) and returns
 * normalized peak amplitudes in [0.06, 1] for timeline waveform rendering.
 * Returns an empty array if the media has no audio track or cannot be decoded.
 */
export function extractAudioWaveform(blob: Blob | null | undefined, bucketCount = 160): Promise<number[]> {
  if (!blob || blob.size === 0 || typeof window === 'undefined') {
    return Promise.resolve([]);
  }

  const cached = waveformCache.get(blob);
  if (cached) {
    return cached;
  }

  const promise = (async () => {
    const AudioCtxClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxClass) return [];

    let audioCtx: AudioContext | null = null;
    try {
      const arrayBuffer = await blob.arrayBuffer();
      audioCtx = new AudioCtxClass();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      const channelData = audioBuffer.getChannelData(0);
      if (!channelData || channelData.length === 0) return [];

      const safeBuckets = Math.max(24, Math.min(320, bucketCount));
      const samplesPerBucket = Math.max(1, Math.floor(channelData.length / safeBuckets));
      const peaks: number[] = [];
      let globalMax = 0;

      for (let i = 0; i < safeBuckets; i++) {
        const start = i * samplesPerBucket;
        const end = Math.min(channelData.length, start + samplesPerBucket);
        // Sample with stride for speed on long recordings
        const stride = Math.max(1, Math.floor((end - start) / 64));
        let maxAbs = 0;
        for (let j = start; j < end; j += stride) {
          const v = Math.abs(channelData[j]);
          if (v > maxAbs) maxAbs = v;
        }
        if (maxAbs > globalMax) globalMax = maxAbs;
        peaks.push(maxAbs);
      }

      if (globalMax <= 0.0001) {
        return peaks.map(() => 0.08);
      }

      return peaks.map((p) => {
        const normalized = p / globalMax;
        return Math.max(0.08, Math.min(1, normalized));
      });
    } catch {
      // Video has no audio stream or container is not decodable by Web Audio
      return [];
    } finally {
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    }
  })();

  waveformCache.set(blob, promise);
  return promise;
}
