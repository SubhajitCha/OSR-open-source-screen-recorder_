import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/';
}

type AsrPipeline = Awaited<ReturnType<typeof pipeline<'automatic-speech-recognition'>>>;

const pipelineCache = new Map<string, Promise<AsrPipeline>>();

async function getWhisperPipeline(
  modelId: string,
  onProgress: (info: { status: string; progress?: number; file?: string }) => void
): Promise<AsrPipeline> {
  if (!pipelineCache.has(modelId)) {
    const loadPromise = (async () => {
      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      const progress_callback = (p: { status?: string; progress?: number; file?: string }) => {
        onProgress({
          status: p.status || 'loading',
          progress: typeof p.progress === 'number' ? p.progress : undefined,
          file: p.file,
        });
      };

      if (hasWebGpu) {
        try {
          return await pipeline('automatic-speech-recognition', modelId, {
            device: 'webgpu',
            dtype: 'q4',
            progress_callback,
          });
        } catch {
          // Fall back to single-threaded WASM cleanly
        }
      }

      return await pipeline('automatic-speech-recognition', modelId, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback,
      });
    })();

    pipelineCache.set(modelId, loadPromise);
  }

  try {
    return await pipelineCache.get(modelId)!;
  } catch (err) {
    pipelineCache.delete(modelId);
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent) => {
  const { id, audio, modelId } = event.data as {
    id: string;
    audio: Float32Array;
    modelId: string;
  };

  try {
    self.postMessage({ id, type: 'status', message: 'Loading Whisper model...' });

    const transcriber = await getWhisperPipeline(modelId, (info) => {
      self.postMessage({
        id,
        type: 'progress',
        status: info.status,
        progress: info.progress,
        file: info.file,
      });
    });

    self.postMessage({ id, type: 'status', message: 'Transcribing audio locally...' });

    const isEnglishOnly = modelId.includes('.en');
    const output = await transcriber(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: 'word',
      ...(isEnglishOnly ? {} : { task: 'transcribe' }),
    });

    self.postMessage({ id, type: 'result', output });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : 'Whisper transcription failed.',
    });
  }
});
