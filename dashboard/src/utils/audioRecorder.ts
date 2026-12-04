/**
 * Browser microphone capture utility using Web Audio API.
 * Uses OfflineAudioContext anti-aliased polyphase resampling (when supported)
 * to convert hardware sample rates (44.1 / 48 kHz) into 16 kHz mono 16-bit PCM WAV.
 */

const TARGET_SAMPLE_RATE = 16000;
const TRAILING_FLUSH_MS = 120;

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

export interface RecordedAudioResult {
  blob: Blob;
  durationSeconds: number;
  rmsDbfs: number;
  peakDbfs: number;
  clippedSamples: number;
  deviceLabel: string | null;
  inputSampleRate: number;
  resampler: "offline-audio-context" | "linear-fallback";
}

export async function listMicrophoneDevices(): Promise<AudioInputDeviceOption[]> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((dev) => dev.kind === "audioinput")
      .map((dev, index) => ({
        deviceId: dev.deviceId,
        label: dev.label?.trim() || `Microphone ${index + 1}`,
      }));
  } catch {
    return [];
  }
}

export class MicrophoneSession {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private inputSampleRate = 48000;
  private deviceLabel: string | null = null;
  private active = false;
  private lastLevelEmitMs = 0;

  async start(onLevel?: (levels: number[]) => void, deviceId?: string): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        "Microphone access is not supported in this browser or context (use localhost or HTTPS)."
      );
    }

    this.chunks = [];
    this.lastLevelEmitMs = 0;
    this.deviceLabel = null;

    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
    });
    const firstTrack = this.stream.getAudioTracks()[0];
    this.deviceLabel = firstTrack?.label?.trim() || null;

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
    // Allow trailing audio buffers (~120 ms) to drain before stopping capture.
    if (this.active) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, TRAILING_FLUSH_MS));
    }
    this.active = false;
    await this.cleanupNodes();

    const merged = mergeFloat32Chunks(this.chunks);
    this.chunks = [];

    if (merged.length === 0) {
      throw new Error("No audio samples were captured from the microphone.");
    }

    const durationSeconds = merged.length / this.inputSampleRate;
    const { rmsDbfs, peakDbfs, clippedSamples } = measureSignalLevels(merged);
    const { samples: resampled, method } = await resampleTo16kHz(merged, this.inputSampleRate);
    const wavBuffer = encodePcm16Wav(resampled, TARGET_SAMPLE_RATE);

    return {
      blob: new Blob([wavBuffer], { type: "audio/wav" }),
      durationSeconds: Number(durationSeconds.toFixed(2)),
      rmsDbfs,
      peakDbfs,
      clippedSamples,
      deviceLabel: this.deviceLabel,
      inputSampleRate: this.inputSampleRate,
      resampler: method,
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
      return "No microphone device found. Connect a microphone and try again.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Microphone is busy in another app or could not be opened.";
    }
    if (err.name === "OverconstrainedError") {
      return "Selected microphone device is unavailable. Choose Default or another input device.";
    }
    if (err.name === "SecurityError") {
      return "Microphone access requires localhost or HTTPS.";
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

function measureSignalLevels(samples: Float32Array): {
  rmsDbfs: number;
  peakDbfs: number;
  clippedSamples: number;
} {
  let sumSq = 0;
  let peak = 0;
  let clippedSamples = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i];
    sumSq += val * val;
    const abs = Math.abs(val);
    if (abs > peak) peak = abs;
    if (abs >= 0.99) clippedSamples += 1;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  return {
    rmsDbfs: Number((20 * Math.log10(Math.max(rms, 1e-5))).toFixed(1)),
    peakDbfs: Number((20 * Math.log10(Math.max(peak, 1e-5))).toFixed(1)),
    clippedSamples,
  };
}

async function resampleTo16kHz(
  samples: Float32Array,
  sourceRate: number
): Promise<{ samples: Float32Array; method: "offline-audio-context" | "linear-fallback" }> {
  if (sourceRate === TARGET_SAMPLE_RATE) {
    return { samples, method: "offline-audio-context" };
  }

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (OfflineCtx) {
    try {
      const durationSec = samples.length / sourceRate;
      const targetFrames = Math.max(1, Math.round(durationSec * TARGET_SAMPLE_RATE));
      const offline = new OfflineCtx(1, targetFrames, TARGET_SAMPLE_RATE);
      const buffer = offline.createBuffer(1, samples.length, sourceRate);
      buffer.copyToChannel(new Float32Array(samples), 0);

      const src = offline.createBufferSource();
      src.buffer = buffer;
      src.connect(offline.destination);
      src.start(0);

      const rendered = await offline.startRendering();
      return {
        samples: new Float32Array(rendered.getChannelData(0)),
        method: "offline-audio-context",
      };
    } catch {
      // Fall back cleanly if browser rejects OfflineAudioContext sample count/context.
    }
  }

  return {
    samples: resampleLinear(samples, sourceRate, TARGET_SAMPLE_RATE),
    method: "linear-fallback",
  };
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
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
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
    bands.push(Number(Math.min(1, rms * 5.5).toFixed(3)));
  }
  return bands;
}
