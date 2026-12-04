/**
 * Browser microphone capture utility using Web Audio API.
 * Records mono audio and encodes a 16 kHz 16-bit PCM WAV Blob suitable for
 * offline Vosk transcription without requiring ffmpeg on the backend.
 */

const TARGET_SAMPLE_RATE = 16000;

export interface RecordedAudioResult {
  blob: Blob;
  durationSeconds: number;
}

export class MicrophoneSession {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private inputSampleRate = 48000;
  private active = false;
  private lastLevelEmitMs = 0;

  async start(onLevel?: (levels: number[]) => void): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        "Microphone access is not supported in this browser or context (use localhost or HTTPS)."
      );
    }

    this.chunks = [];
    this.lastLevelEmitMs = 0;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    this.audioContext = new AudioCtx();
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    this.inputSampleRate = this.audioContext.sampleRate;
    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.processorNode = this.audioContext.createScriptProcessor(4096, 1, 1);

    // Connect through a zero-gain node so audio is captured without speaker feedback.
    this.silentGainNode = this.audioContext.createGain();
    this.silentGainNode.gain.value = 0;

    this.processorNode.onaudioprocess = (event: AudioProcessingEvent) => {
      if (!this.active) return;
      const channelData = event.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(channelData));
      if (onLevel) {
        const now = performance.now();
        if (now - this.lastLevelEmitMs >= 75) {
          this.lastLevelEmitMs = now;
          onLevel(computeWaveformBands(channelData, 16));
        }
      }
    };

    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.silentGainNode);
    this.silentGainNode.connect(this.audioContext.destination);
    this.active = true;
  }

  async stop(): Promise<RecordedAudioResult> {
    this.active = false;
    await this.cleanupNodes();

    const merged = mergeFloat32Chunks(this.chunks);
    this.chunks = [];

    if (merged.length === 0) {
      throw new Error("No audio samples were captured from the microphone.");
    }

    const durationSeconds = merged.length / this.inputSampleRate;
    const resampled = resampleLinear(merged, this.inputSampleRate, TARGET_SAMPLE_RATE);
    const wavBuffer = encodePcm16Wav(resampled, TARGET_SAMPLE_RATE);

    return {
      blob: new Blob([wavBuffer], { type: "audio/wav" }),
      durationSeconds: Number(durationSeconds.toFixed(2)),
    };
  }

  async cancel(): Promise<void> {
    this.active = false;
    this.chunks = [];
    await this.cleanupNodes();
  }

  private async cleanupNodes(): Promise<void> {
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      this.processorNode.disconnect();
      this.processorNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silentGainNode) {
      this.silentGainNode.disconnect();
      this.silentGainNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioContext) {
      await this.audioContext.close().catch(() => undefined);
      this.audioContext = null;
    }
  }
}

export function mapMicrophoneError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Microphone permission denied. Allow microphone access in your browser settings and try again.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No microphone device was found. Connect a microphone and try again.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Microphone is busy or could not be opened by the browser.";
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "Unable to access the microphone.";
}

function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function resampleLinear(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) {
    return samples;
  }
  const ratio = sourceRate / targetRate;
  const targetLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(targetLength);

  for (let i = 0; i < targetLength; i += 1) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, samples.length - 1);
    const frac = srcIndex - low;
    result[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return result;
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Audio format = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function computeWaveformBands(samples: Float32Array, bandCount: number): number[] {
  const step = Math.max(1, Math.floor(samples.length / bandCount));
  const bands: number[] = [];
  for (let i = 0; i < bandCount; i += 1) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let sumSq = 0;
    for (let j = start; j < end; j += 1) {
      sumSq += samples[j] * samples[j];
    }
    const rms = end > start ? Math.sqrt(sumSq / (end - start)) : 0;
    // Scale gently so quiet speech remains visible cleanly without clipping at 1.0
    bands.push(Number(Math.min(1, rms * 5.5).toFixed(3)));
  }
  return bands;
}
