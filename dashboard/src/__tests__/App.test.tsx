import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { scaleBoxToDisplayed } from "../components/LiveGamePanel";
import * as audioRecorder from "../utils/audioRecorder";

function createMockFetch(options?: {
  healthOk?: boolean;
  visionOk?: boolean;
  arenaElixir?: number;
  pipelineExecuted?: boolean;
  blockedBySafety?: boolean;
}) {
  const {
    healthOk = true,
    visionOk = true,
    arenaElixir = 8.0,
    pipelineExecuted = true,
    blockedBySafety = false,
  } = options ?? {};

  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/health")) {
      if (!healthOk) {
        return new Response(JSON.stringify({ detail: "down" }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "VOXARE Backend",
          version: "0.2.0",
          environment: "development",
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/speech/engines")) {
      return new Response(
        JSON.stringify({
          hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
          engines: [
            {
              engine: "vosk",
              status: "ready",
              model_name: "vosk-small",
              device: "cpu",
              compute_type: "default",
              ready: true,
              model_load_ms: 120,
              message: "ready",
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/vision/status")) {
      if (!visionOk) {
        return new Response(
          JSON.stringify({
            available: false,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "unavailable",
            num_classes: null,
            input_size: [640, 640],
            message: "ONNX model missing.",
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          available: true,
          model: "YOLO11s",
          model_path: "models/yolo/best.onnx",
          provider: "CPUExecutionProvider",
          num_classes: 155,
          input_size: [640, 640],
          message: "YOLO11s ONNX ready (CPUExecutionProvider, 155 classes, 640x640).",
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/game/status")) {
      return new Response(
        JSON.stringify({
          running: false,
          target_url: "https://webroyale.dev/",
          control_enabled: false,
          calibrated: false,
          browser_available: true,
          image_width: null,
          image_height: null,
          frame_b64: null,
          detections: [],
          elixir_approximate: null,
          elixir_is_approximate: true,
          hand_slots: [],
          whitelisted_regions: [],
          capture_ms: null,
          vision_ms: null,
          total_ms: null,
          click_log: [],
          message: "Live browser stopped.",
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/arena/state") || url.endsWith("/api/arena/reset")) {
      return new Response(
        JSON.stringify({
          hand: ["Arrows", "Fireball", "Giant", "Minions"],
          next_card: "Musketeer",
          deck_cycle: ["Knight", "Valkyrie", "Archers"],
          elixir: arenaElixir,
          max_elixir: 10,
          enemy_left_princess_down: false,
          enemy_right_princess_down: true,
          updated_at_ms: Date.now(),
          action_history: [],
        }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/pipeline/execute")) {
      return new Response(
        JSON.stringify({
          execution_mode: blockedBySafety ? "advisory_only" : "mock_arena",
          executed: pipelineExecuted,
          blocked_by_safety_policy: blockedBySafety,
          decision: {
            valid: true,
            execution_mode: blockedBySafety ? "advisory_only" : "mock_arena",
            stale_state: false,
            confirmation_required: false,
            overall_reason: "OK",
            action_details: [],
            projected_elixir: 5,
          },
          records: [],
          arena_state: null,
          message: blockedBySafety
            ? "Advisory mode is read-only"
            : "Executed inside Mock Arena",
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ detail: "Not mocked" }), { status: 404 });
  });
}

describe("VOXARE Companion Dashboard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders accessible landmarks, tagline, skip link, and Mock Arena battlefield state", async () => {
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));
    render(<App />);

    expect(screen.getByRole("link", { name: /skip to main controls/i })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByText(/Advisory-only — real game is never controlled/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Voice \+ Vision/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    expect(screen.getByRole("complementary", { name: /voice assistant and controls/i })).toBeInTheDocument();
    expect(screen.getByText(/Speak • Plan • Play/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Mock Arena Elixir/i)).toBeInTheDocument();
    });
    expect(screen.getByText("8/10")).toBeInTheDocument();

    // Step 1 Idle copy and actual-metrics-only placeholders
    expect(screen.getByText(/Speak your command\./i)).toBeInTheDocument();
    expect(screen.getAllByText(/Not measured/i).length).toBeGreaterThanOrEqual(1);

    // Arena towers, bridges, lanes, and waveform present
    expect(screen.getByText(/Opp\. Left Princess/i)).toBeInTheDocument();
    expect(screen.getByText(/Opp\. Right Princess/i)).toBeInTheDocument();
    expect(screen.getByText(/Left Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/Right Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/Left Lane/i)).toBeInTheDocument();
    expect(screen.getByText(/Right Lane/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Microphone audio waveform/i })).toBeInTheDocument();

    // Card hand inspection click toggles aria-pressed
    const giantTile = screen.getByRole("button", { name: /Giant/i });
    fireEvent.click(giantTile);
    expect(giantTile).toHaveAttribute("aria-pressed", "true");
  });

  it("completes voice-to-Mock-Arena execution and updates hand, elixir, and history", async () => {
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "stop").mockResolvedValue({
      blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
      durationSeconds: 1.5,
      rmsDbfs: -20.0,
      peakDbfs: -6.0,
      clippedSamples: 0,
      deviceLabel: "Test Mic",
      inputSampleRate: 48000,
      resampler: "offline-audio-context",
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ status: "ok", service: "VOXARE", version: "0.2.0", environment: "dev" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/engines")) {
        return new Response(
          JSON.stringify({
            hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
            engines: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/arena/state")) {
        return new Response(
          JSON.stringify({
            hand: ["Arrows", "Fireball", "Giant", "Minions"],
            next_card: "Musketeer",
            deck_cycle: ["Knight", "Valkyrie", "Archers"],
            elixir: 8,
            max_elixir: 10,
            enemy_left_princess_down: false,
            enemy_right_princess_down: true,
            updated_at_ms: Date.now(),
            action_history: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/transcribe")) {
        return new Response(
          JSON.stringify({
            status: "success",
            text: "Deploy Giant at the left bridge",
            engine: "vosk",
            confidence: 0.91,
            duration_ms: 412,
            audio_duration_seconds: 1.5,
            message: "ok",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            original_transcript: "Deploy Giant at the left bridge",
            proposed_transcript: null,
            actions: [
              {
                action: "deploy",
                card: "Giant",
                target_type: "bridge",
                target_side: "left",
                target_phrase: "left bridge",
                confidence: 0.91,
                notes: "exact",
              },
            ],
            corrections: [],
            asr_confidence: 0.91,
            confirmation_required: false,
            executable: true,
            status: "parsed",
            message: "Parsed",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        const updatedArena = {
          hand: ["Arrows", "Fireball", "Minions", "Musketeer"],
          next_card: "Knight",
          deck_cycle: ["Valkyrie", "Archers", "Giant"],
          elixir: 3,
          max_elixir: 10,
          enemy_left_princess_down: false,
          enemy_right_princess_down: true,
          updated_at_ms: Date.now(),
          action_history: [
            {
              action_id: 1,
              timestamp_utc: "2026-12-05T00:00:00Z",
              mode: "mock_arena",
              card: "Giant",
              card_cost: 5,
              target_type: "bridge",
              target_side: "left",
              status: "executed_mock",
              message: "Executed inside Mock Arena",
            },
          ],
        };
        return new Response(
          JSON.stringify({
            execution_mode: "mock_arena",
            executed: true,
            blocked_by_safety_policy: false,
            decision: {
              valid: true,
              execution_mode: "mock_arena",
              stale_state: false,
              confirmation_required: false,
              overall_reason: "Giant validated at left bridge",
              action_details: [],
              projected_elixir: 3,
            },
            records: updatedArena.action_history,
            arena_state: updatedArena,
            message: "Executed Giant at left bridge",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ method: init?.method }), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => expect(screen.getByText("8/10")).toBeInTheDocument());

    const micStartBtn = screen.getByRole("button", { name: /Start microphone recording/i });
    fireEvent.click(micStartBtn);
    const micStopBtn = await screen.findByRole("button", { name: /Stop recording/i });
    fireEvent.click(micStopBtn);

    // Parsed command waits for confirmation before mutating Mock Arena
    const confirmExecBtn = await screen.findByRole("button", { name: /Confirm & Execute/i });
    expect(screen.getByText("8/10")).toBeInTheDocument();
    expect(screen.getByText(/AWAITING CONFIRMATION/i)).toBeInTheDocument();

    fireEvent.click(confirmExecBtn);

    await waitFor(() => {
      expect(screen.getByText("3/10")).toBeInTheDocument();
    });
    expect(screen.getByText(/EXECUTED \(MOCK ARENA\)/i)).toBeInTheDocument();
    // Tactical Arena Left Bridge renders deployed Giant token from executed_mock record
    const arenaRegion = screen.getByRole("region", { name: /VOXARE Mock Arena tactical battlefield/i });
    expect(arenaRegion).toHaveTextContent("Giant");
    expect(screen.getByText("91%")).toBeInTheDocument();
    expect(screen.getByText("412 ms")).toBeInTheDocument();
    // Returned cleanly to idle for the next command
    expect(screen.getByRole("button", { name: /Start microphone recording/i })).toBeInTheDocument();
  });

  it("gates uncertain transcripts behind confirmation before Mock Arena execution", async () => {
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "stop").mockResolvedValue({
      blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
      durationSeconds: 1.2,
      rmsDbfs: -22.0,
      peakDbfs: -8.0,
      clippedSamples: 0,
      deviceLabel: "Test Mic",
      inputSampleRate: 48000,
      resampler: "offline-audio-context",
    });

    const pipelinePayloads: Array<{ confirm_proposed?: boolean }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ status: "ok", service: "VOXARE", version: "0.2.0", environment: "dev" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/engines")) {
        return new Response(
          JSON.stringify({
            hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
            engines: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/arena/state")) {
        return new Response(
          JSON.stringify({
            hand: ["Arrows", "Fireball", "Giant", "Minions"],
            next_card: "Musketeer",
            deck_cycle: ["Knight", "Valkyrie", "Archers"],
            elixir: 8,
            max_elixir: 10,
            enemy_left_princess_down: false,
            enemy_right_princess_down: true,
            updated_at_ms: Date.now(),
            action_history: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/transcribe")) {
        return new Response(
          JSON.stringify({
            status: "success",
            text: "play arrows at the right blood",
            engine: "vosk",
            confidence: 0.72,
            duration_ms: 350,
            audio_duration_seconds: 1.2,
            message: "ok",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            original_transcript: "play arrows at the right blood",
            proposed_transcript: "play arrows at the right bridge",
            actions: [
              {
                action: "deploy",
                card: "Arrows",
                target_type: "bridge",
                target_side: "right",
                target_phrase: "right bridge",
                confidence: 0.72,
                notes: "proposed correction",
              },
            ],
            corrections: [
              {
                original_phrase: "right blood",
                proposed_phrase: "right bridge",
                reason: "Phonetic confusion",
                ambiguous: false,
              },
            ],
            asr_confidence: 0.72,
            confirmation_required: true,
            executable: false,
            status: "needs_confirmation",
            message: "Please confirm",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { confirm_proposed?: boolean };
        pipelinePayloads.push(body);
        const isConfirmed = Boolean(body.confirm_proposed);
        return new Response(
          JSON.stringify({
            execution_mode: "mock_arena",
            executed: isConfirmed,
            blocked_by_safety_policy: false,
            decision: {
              valid: isConfirmed,
              execution_mode: "mock_arena",
              stale_state: false,
              confirmation_required: !isConfirmed,
              overall_reason: isConfirmed ? "Confirmed" : "Needs confirmation",
              action_details: [],
              projected_elixir: isConfirmed ? 5 : 8,
            },
            records: [],
            arena_state: null,
            message: isConfirmed ? "Executed Arrows" : "Awaiting confirmation",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => expect(screen.getByText("8/10")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Stop recording/i }));

    const confirmBtn = await screen.findByRole("button", { name: /Confirm Interpretation/i });
    expect(pipelinePayloads).toHaveLength(0);
    expect(screen.getAllByText(/NEEDS CONFIRMATION/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(pipelinePayloads[0]?.confirm_proposed).toBe(true);
    });
    expect(screen.getByText(/EXECUTED \(MOCK ARENA\)/i)).toBeInTheDocument();
  });

  it("opens dashboard settings drawer and toggles between Tactical Arena and Reference Frame", async () => {
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));
    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));

    const settingsBtn = await screen.findByRole("button", { name: /Dashboard settings/i });
    expect(settingsBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(settingsBtn);
    expect(settingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: /Dashboard settings/i })).toBeInTheDocument();

    const refTab = screen.getByRole("tab", { name: /Reference Frame/i });
    fireEvent.click(refTab);
    expect(refTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText(/Battlefield reference annotations/i)).toBeInTheDocument();
  });

  it("switches cleanly between Mock Arena and Advisory Only read-only mode", async () => {
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));
    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Mock Arena Elixir/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Dashboard settings/i }));
    const advisoryTab = screen.getByRole("tab", { name: /Advisory Only \(Read-Only\)/i });
    fireEvent.click(advisoryTab);

    expect(advisoryTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Sample Elixir/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reset Arena$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Reset Arena State$/i })).toBeDisabled();
  });

  it("displays disconnected health state safely when backend is unreachable", async () => {
    vi.stubGlobal("fetch", createMockFetch({ healthOk: false }));
    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Disconnected/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Sample Elixir/i)).toBeInTheDocument();
  });

  it("resets Mock Arena when clicking Reset Arena", async () => {
    const mockFetch = createMockFetch({ arenaElixir: 8 });
    vi.stubGlobal("fetch", mockFetch);
    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));

    const resetBtn = await screen.findByRole("button", { name: /Reset Arena/i });
    await waitFor(() => expect(resetBtn).not.toBeDisabled());

    fireEvent.click(resetBtn);
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/arena\/reset$/),
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  it("handles voice recording start/stop UI states gracefully when mic unavailable", async () => {
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    const micBtn = await screen.findByRole("button", { name: /Start microphone recording/i });
    fireEvent.click(micBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });

  it("defaults to Web Speech en-US when supported, shows interim without executing, parses final once, and falls back offline on network error", async () => {
    interface FakeRecognitionInstance {
      lang: string;
      onresult: ((e: unknown) => void) | null;
      onerror: ((e: unknown) => void) | null;
      onend: (() => void) | null;
    }
    const recorderRef: { current: FakeRecognitionInstance | null } = { current: null };
    const captureInstance = (inst: FakeRecognitionInstance) => {
      recorderRef.current = inst;
    };
    let shouldErrorNext = false;

    class MockWebSpeechRecognition {
      lang = "en-US";
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        captureInstance(this);
        if (shouldErrorNext) {
          window.setTimeout(() => this.onerror?.({ error: "network" }), 5);
        }
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    vi.stubGlobal("webkitSpeechRecognition", MockWebSpeechRecognition);

    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ status: "ok", service: "VOXARE", version: "0.2.0", environment: "dev" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/engines")) {
        return new Response(
          JSON.stringify({
            hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
            engines: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/arena/state")) {
        return new Response(
          JSON.stringify({
            hand: ["Arrows", "Fireball", "Giant", "Minions"],
            next_card: "Musketeer",
            deck_cycle: ["Knight", "Valkyrie", "Archers"],
            elixir: 8,
            max_elixir: 10,
            enemy_left_princess_down: false,
            enemy_right_princess_down: true,
            updated_at_ms: Date.now(),
            action_history: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            original_transcript: "Deploy Giant at the left bridge",
            proposed_transcript: null,
            actions: [
              {
                action: "deploy",
                card: "Giant",
                target_type: "bridge",
                target_side: "left",
                target_phrase: "left bridge",
                confidence: 0.9,
                notes: "exact",
              },
            ],
            corrections: [],
            asr_confidence: null,
            confirmation_required: false,
            executable: true,
            status: "parsed",
            message: "Parsed",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { execution_mode?: string };
        return new Response(
          JSON.stringify({
            execution_mode: body.execution_mode ?? "mock_arena",
            executed: body.execution_mode === "mock_arena",
            blocked_by_safety_policy: body.execution_mode === "advisory_only",
            decision: {
              valid: true,
              execution_mode: body.execution_mode ?? "mock_arena",
              stale_state: false,
              confirmation_required: false,
              overall_reason: "OK",
              action_details: [],
              projected_elixir: 3,
            },
            records: [],
            arena_state: null,
            message: body.execution_mode === "advisory_only" ? "Advisory only" : "Executed Giant",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    const engineSelect = await screen.findByLabelText(/Speech recognition engine/i);
    const localeSelect = await screen.findByLabelText(/Web Speech accent language/i);
    expect(engineSelect).toHaveValue("web-speech");
    expect(localeSelect).toHaveValue("en-US");

    // Start en-US speech recognition
    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    expect(recorderRef.current?.lang).toBe("en-US");

    // Interim transcript updates UI without calling parser or execute
    recorderRef.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "deploy giant" } }],
    });
    expect(await screen.findByText(/Interim \(not executed\): “deploy giant”/i)).toBeInTheDocument();
    expect(calledUrls.filter((u) => u.endsWith("/api/commands/parse"))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(0);

    // Finalize transcript (confidence=0 -> normalized to null / Not measured)
    recorderRef.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "Deploy Giant at the left bridge", confidence: 0 } }],
    });
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));

    // Final transcript parsed ONCE; Mock Arena waits for confirmation; no backend STT endpoints called
    const confirmExecBtn = await screen.findByRole("button", { name: /Confirm & Execute/i });
    expect(calledUrls.filter((u) => u.endsWith("/api/commands/parse"))).toHaveLength(1);
    expect(calledUrls.filter((u) => u.includes("/api/speech/transcribe"))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.includes("/api/speech/benchmark"))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(0);
    expect(screen.getByText(/Not measured/i)).toBeInTheDocument();

    // Confirm executes Mock Arena
    fireEvent.click(confirmExecBtn);
    await waitFor(() => {
      expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(1);
    });
    expect(screen.getByText(/EXECUTED \(MOCK ARENA\)/i)).toBeInTheDocument();

    // Switching to Advisory Only via Settings prevents execution button and returns read-only
    fireEvent.click(screen.getByRole("button", { name: /Dashboard settings/i }));
    fireEvent.click(screen.getByRole("tab", { name: /Advisory Only \(Read-Only\)/i }));
    expect(screen.queryByRole("button", { name: /Confirm & Execute/i })).not.toBeInTheDocument();

    // Trigger Web Speech network error -> Switch to Offline Engine fallback
    shouldErrorNext = true;
    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    const fallbackBtn = await screen.findByRole("button", { name: /Switch to Offline Engine/i });
    expect(screen.getByRole("alert")).toHaveTextContent(/network error/i);
    fireEvent.click(fallbackBtn);
    expect(engineSelect).toHaveValue("auto");
  });

  it("displays 'Ground truth missing' for null WER and explicit benchmark engine failure messages", async () => {
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "stop").mockResolvedValue({
      blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
      durationSeconds: 1.8,
      rmsDbfs: -24.0,
      peakDbfs: -9.0,
      clippedSamples: 0,
      deviceLabel: "Test Mic",
      inputSampleRate: 48000,
      resampler: "offline-audio-context",
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ status: "ok", service: "VOXARE", version: "0.2.0", environment: "dev" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/engines")) {
        return new Response(
          JSON.stringify({
            hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
            engines: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/arena/state")) {
        return new Response(
          JSON.stringify({
            hand: ["Arrows", "Fireball", "Giant", "Minions"],
            next_card: "Musketeer",
            deck_cycle: ["Knight", "Valkyrie", "Archers"],
            elixir: 8,
            max_elixir: 10,
            enemy_left_princess_down: false,
            enemy_right_princess_down: true,
            updated_at_ms: Date.now(),
            action_history: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/benchmark")) {
        return new Response(
          JSON.stringify({
            expected_transcript: "",
            audio_duration_seconds: 1.8,
            audio_diagnostics: { rms_dbfs: -24.0, peak_dbfs: -9.0, silence_ratio: 0.25, clipped_samples: 0 },
            saved_sample_path: null,
            hardware: { cpu: "TestCPU", cpu_cores: 4, cuda_available: false, cuda_device_count: 0 },
            results: [
              {
                engine: "vosk",
                status: "success",
                raw_transcript: "they play will katie",
                normalized_transcript: "they play will katie",
                wer: null,
                exact_match: null,
                card_match: null,
                lane_match: null,
                location_match: null,
                action_match: null,
                confidence: null,
                latency_ms: 910,
                model_load_ms: 400,
                device: "cpu",
                compute_type: "default",
                error_code: null,
                error_message: null,
              },
              {
                engine: "faster-whisper",
                status: "transcription_failed",
                raw_transcript: "",
                normalized_transcript: "",
                wer: null,
                exact_match: null,
                card_match: null,
                lane_match: null,
                location_match: null,
                action_match: null,
                confidence: null,
                latency_ms: 120,
                model_load_ms: null,
                device: "cpu",
                compute_type: "int8",
                error_code: "RuntimeError",
                error_message: "faster-whisper recognition failed (RuntimeError)",
              },
            ],
            summary_note: "Comparison incomplete — failed: faster-whisper [transcription_failed].",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            original_transcript: "they play will katie",
            proposed_transcript: null,
            actions: [],
            corrections: [],
            asr_confidence: null,
            confirmation_required: true,
            executable: false,
            status: "unrecognized",
            message: "Unrecognized",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        return new Response(
          JSON.stringify({
            execution_mode: "mock_arena",
            executed: false,
            blocked_by_safety_policy: false,
            decision: {
              valid: false,
              execution_mode: "mock_arena",
              stale_state: false,
              confirmation_required: true,
              overall_reason: "Unrecognized",
              action_details: [],
              projected_elixir: 8,
            },
            records: [],
            arena_state: null,
            message: "Rejected",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Developer$/i }));
    fireEvent.click(screen.getByRole("tab", { name: /^Benchmark$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Stop recording/i }));

    await waitFor(() => {
      expect(screen.getByText(/WER: Ground truth missing/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/\[RuntimeError\] faster-whisper recognition failed/i)).toBeInTheDocument();
    expect(screen.getByText(/Conf: Not measured/i)).toBeInTheDocument();
  });

  it("preserves recognized transcript and exposes expandable technical details if command parser returns HTTP 500", async () => {
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "stop").mockResolvedValue({
      blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
      durationSeconds: 1.3,
      rmsDbfs: -21.0,
      peakDbfs: -7.0,
      clippedSamples: 0,
      deviceLabel: "Test Mic",
      inputSampleRate: 48000,
      resampler: "offline-audio-context",
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ status: "ok", service: "VOXARE", version: "0.2.0", environment: "dev" }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/speech/transcribe")) {
        return new Response(
          JSON.stringify({
            status: "success",
            text: "Deploy Knight at left bridge",
            engine: "vosk",
            confidence: 0.88,
            duration_ms: 290,
            audio_duration_seconds: 1.3,
            message: "ok",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            error_code: "command_parser_failed",
            detail: "Simulated backend failure",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => expect(screen.getByText("8/10")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Stop recording/i }));

    await waitFor(() => {
      expect(screen.getByText(/Couldn't understand this command\. Please try again\./i)).toBeInTheDocument();
    });
    // Recognized transcript remains visibly displayed and captureState stays idle (no bogus capture error)
    expect(screen.getByText(/"Deploy Knight at left bridge"/i)).toBeInTheDocument();
    expect(screen.getByText(/Ready for voice command/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Command parser failed \(HTTP 500\): \[command_parser_failed\] Simulated backend failure/i)
    ).toBeInTheDocument();

    // Activity log is collapsed by default and toggles cleanly
    const activityToggle = screen.getByRole("button", { name: /Activity Log/i });
    expect(activityToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(activityToggle);
    expect(activityToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("list", { name: /Recent activity events/i })).toBeInTheDocument();
  });

  it("keeps raw transcript, suggested interpretation, and confirmed command separate on partial commands", async () => {
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "start").mockResolvedValue(undefined);
    vi.spyOn(audioRecorder.MicrophoneSession.prototype, "stop").mockResolvedValue({
      blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
      durationSeconds: 1.1,
      rmsDbfs: -23.0,
      peakDbfs: -8.0,
      clippedSamples: 0,
      deviceLabel: "Test Mic",
      inputSampleRate: 48000,
      resampler: "offline-audio-context",
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/speech/transcribe")) {
        return new Response(
          JSON.stringify({
            status: "success",
            text: "Modi Fireball",
            engine: "vosk",
            confidence: 0.78,
            duration_ms: 210,
            audio_duration_seconds: 1.1,
            message: "ok",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/commands/parse")) {
        return new Response(
          JSON.stringify({
            original_transcript: "Modi Fireball",
            proposed_transcript: null,
            suggested_interpretation: "Play Fireball",
            actions: [
              {
                action: "deploy",
                card: "Fireball",
                target_type: "unknown",
                target_side: "unknown",
                target_phrase: null,
                confidence: 0.55,
                notes: "Card recognized, target missing.",
              },
            ],
            corrections: [],
            asr_confidence: 0.78,
            confirmation_required: true,
            executable: false,
            status: "ambiguous",
            message: "Suggested 'Play Fireball', but card/location details are incomplete; please confirm or repeat with a lane or bridge.",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => expect(screen.getByText("8/10")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Stop recording/i }));

    await waitFor(() => {
      expect(screen.getByText(/"Modi Fireball"/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Suggested Interpretation/i)).toBeInTheDocument();
    expect(screen.getByText(/“Play Fireball”/i)).toBeInTheDocument();
    // Missing lane/bridge must NOT enable autonomous or unconfirmed Mock Arena execution
    expect(screen.queryByRole("button", { name: /Confirm & Execute/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Confirmed command/i)).not.toBeInTheDocument();
  });

  it("supports keyboard-reachable Confirm, Edit, Repeat, Reject, and explicit alternative picking with stage latency", async () => {
    interface FakeRecInst {
      lang: string;
      onresult: ((e: unknown) => void) | null;
      onerror: ((e: unknown) => void) | null;
      onend: (() => void) | null;
    }
    const instRef: { current: FakeRecInst | null } = { current: null };

    class MultiAltWebSpeech {
      lang = "en-IN";
      interimResults = true;
      continuous = true;
      maxAlternatives = 3;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        instRef.current = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", MultiAltWebSpeech);

    const executedTranscripts: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/commands/parse")) {
        const payload = JSON.parse(String(init?.body ?? "{}")) as { transcript: string };
        const txt = payload.transcript;
        if (txt.toLowerCase().includes("left lane") && txt.toLowerCase().includes("fireball")) {
          return new Response(
            JSON.stringify({
              original_transcript: txt,
              proposed_transcript: null,
              suggested_interpretation: null,
              actions: [
                {
                  action: "deploy",
                  card: "Fireball",
                  target_type: "lane",
                  target_side: "left",
                  target_phrase: "left lane",
                  confidence: 0.93,
                  notes: "complete",
                },
              ],
              corrections: [],
              asr_confidence: 0.9,
              confirmation_required: false,
              executable: true,
              status: "parsed",
              message: "Parsed 1 command.",
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            original_transcript: txt,
            proposed_transcript: null,
            suggested_interpretation: "Play Fireball",
            actions: [
              {
                action: "deploy",
                card: "Fireball",
                target_type: "unknown",
                target_side: "unknown",
                target_phrase: null,
                confidence: 0.55,
                notes: "missing lane",
              },
            ],
            corrections: [],
            asr_confidence: 0.72,
            confirmation_required: true,
            executable: false,
            status: "ambiguous",
            message: "Missing lane; pick alternative, edit, or repeat.",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { transcript: string };
        executedTranscripts.push(body.transcript);
        return new Response(
          JSON.stringify({
            execution_mode: "mock_arena",
            executed: true,
            blocked_by_safety_policy: false,
            decision: {
              valid: true,
              execution_mode: "mock_arena",
              stale_state: false,
              confirmation_required: false,
              overall_reason: "Validated Fireball at left lane",
              action_details: [],
              projected_elixir: 4,
            },
            records: [
              {
                action_id: 1,
                timestamp_utc: "2026-12-05T00:00:00Z",
                mode: "mock_arena",
                card: "Fireball",
                card_cost: 4,
                target_type: "lane",
                target_side: "left",
                status: "executed_mock",
                message: "Executed Fireball",
              },
            ],
            arena_state: {
              hand: ["Arrows", "Giant", "Minions", "Musketeer"],
              next_card: "Knight",
              deck_cycle: ["Valkyrie", "Archers", "Fireball"],
              elixir: 4,
              max_elixir: 10,
              enemy_left_princess_down: false,
              enemy_right_princess_down: true,
              updated_at_ms: Date.now(),
              action_history: [],
            },
            stage_latency_ms: { parse_ms: 1.4, validate_ms: 0.8, execute_ms: 0.5, total_ms: 2.7 },
            message: "Executed 1 action inside Mock Arena",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => expect(screen.getByText("8/10")).toBeInTheDocument());

    // Capture Web Speech utterance with an unclear top transcript and a valid alternative
    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    instRef.current?.onresult?.({
      resultIndex: 0,
      results: [
        {
          isFinal: true,
          length: 2,
          0: { transcript: "Modi Fireball", confidence: 0.72 },
          1: { transcript: "Play Fireball on the left lane", confidence: 0.68 },
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));

    // Top alternative is shown cleanly and NEVER auto-selected or auto-executed
    const altBtn = await screen.findByRole("button", {
      name: /Use alternative: Play Fireball on the left lane/i,
    });
    expect(altBtn).toBeInTheDocument();
    expect(executedTranscripts).toHaveLength(0);

    // Repeat clears suggestion without executing
    fireEvent.click(screen.getByRole("button", { name: /^Repeat$/i }));
    expect(screen.getByText(/Command cleared\. Press Speak to repeat your voice command\./i)).toBeInTheDocument();
    expect(executedTranscripts).toHaveLength(0);

    // Re-run and pick the explicit alternative -> requires user Confirm & Execute
    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));
    instRef.current?.onresult?.({
      resultIndex: 0,
      results: [
        {
          isFinal: true,
          length: 2,
          0: { transcript: "Modi Fireball", confidence: 0.72 },
          1: { transcript: "Play Fireball on the left lane", confidence: 0.68 },
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));

    const altBtn2 = await screen.findByRole("button", {
      name: /Use alternative: Play Fireball on the left lane/i,
    });
    fireEvent.click(altBtn2);

    // Now test Edit flow -> cancel -> then Confirm & Execute
    const editBtn = await screen.findByRole("button", { name: /^Edit$/i });
    fireEvent.click(editBtn);
    const editInput = screen.getByLabelText(/Edit Command/i);
    fireEvent.change(editInput, { target: { value: "Play Fireball on the left lane." } });
    fireEvent.click(screen.getByRole("button", { name: /Apply Edit/i }));

    const confirmBtn = await screen.findByRole("button", { name: /Confirm & Execute/i });
    expect(executedTranscripts).toHaveLength(0);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(executedTranscripts).toEqual(["Play Fireball on the left lane."]);
    });
    expect(screen.getByLabelText(/Confirmed command/i)).toHaveTextContent(
      /Play Fireball on the left lane\./i
    );
    expect(screen.getByLabelText(/Per-stage pipeline latency/i)).toHaveTextContent(/Validate & Arena: 1\.3 ms/i);
  });

  it("renders YOLO11s Vision panel, uploads screenshot, displays detections, and handles empty/error states", async () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-screenshot"),
      revokeObjectURL: vi.fn(),
    });

    let detectMode: "success" | "empty" | "error" = "success";
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready (CPUExecutionProvider, 155 classes, 640x640).",
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/vision/detect-cards")) {
        if (detectMode === "error") {
          return new Response(
            JSON.stringify({
              success: false,
              model: "YOLO11s",
              model_status: "model_missing",
              image_width: 720,
              image_height: 1600,
              conf_threshold: 0.25,
              iou_threshold: 0.45,
              detections: [],
              message: "YOLO11s ONNX model not found.",
            }),
            { status: 503 }
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            model: "YOLO11s",
            model_status: "ready",
            image_width: 720,
            image_height: 1600,
            preprocess_ms: 6.1,
            inference_ms: 42.3,
            postprocess_ms: 4.5,
            total_ms: 52.9,
            conf_threshold: 0.25,
            iou_threshold: 0.45,
            detections:
              detectMode === "empty"
                ? []
                : [
                    {
                      class_name: "mortar",
                      class_id: 98,
                      confidence: 0.6476,
                      bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                    },
                  ],
            message:
              detectMode === "empty"
                ? "No objects detected above confidence threshold (0.25)."
                : "Detected 1 object(s) at conf >= 0.25.",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Ready \(CPUExecutionProvider · 155 classes\)/i)).toBeInTheDocument();
    });

    const uploadInput = screen.getByLabelText(/Upload Clash Royale Screenshot/i);
    const file = new File([new Uint8Array(64)], "screen.png", { type: "image/png" });
    fireEvent.change(uploadInput, { target: { files: [file] } });

    const runBtn = screen.getByRole("button", { name: /Run Detection/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByText("42.3 ms")).toBeInTheDocument();
    });
    expect(screen.getByRole("list", { name: /Detected classes/i })).toHaveTextContent("mortar");
    expect(screen.getByText("64.8%")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /1 detected bounding boxes/i })).toBeInTheDocument();

    // Empty detection state
    detectMode = "empty";
    fireEvent.click(runBtn);
    await waitFor(() => {
      expect(screen.getByText(/No objects detected above confidence threshold/i)).toBeInTheDocument();
    });

    // Error state when model returns 503
    detectMode = "error";
    fireEvent.click(runBtn);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/YOLO11s ONNX model not found/i);
    });
  });

  it("fuses finalized voice transcript with YOLO detections, keeps confidences separate, blocks interim, and gates Mock Arena", async () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-fusion-screen"),
      revokeObjectURL: vi.fn(),
    });

    interface FakeFusionRec {
      onresult: ((e: unknown) => void) | null;
      onerror: ((e: unknown) => void) | null;
      onend: (() => void) | null;
    }
    const fusionRecRef: { current: FakeFusionRec | null } = { current: null };
    class FusionSpeechRec {
      lang = "en-IN";
      interimResults = true;
      continuous = true;
      maxAlternatives = 3;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        fusionRecRef.current = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", FusionSpeechRec);

    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/fusion/analyze")) {
        return new Response(
          JSON.stringify({
            success: true,
            original_transcript: "Play Giant at left bridge",
            is_final_transcript: true,
            speech_confidence: 0.9,
            detection_confidence: 0.6476,
            intent_kind: "deploy_command",
            parsed_command: null,
            vision_summary: {
              success: true,
              model: "YOLO11s",
              model_status: "ready",
              image_width: 720,
              image_height: 1600,
              preprocess_ms: 6.2,
              inference_ms: 74.0,
              postprocess_ms: 15.0,
              total_ms: 95.2,
              conf_threshold: 0.25,
              iou_threshold: 0.45,
              detections: [
                {
                  class_name: "mortar",
                  class_id: 98,
                  confidence: 0.6476,
                  bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                },
              ],
              message: "Detected 1 object(s).",
            },
            relevant_detections: [
              {
                class_name: "mortar",
                class_id: 98,
                detection_confidence: 0.6476,
                bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                spatial_region: "center (opponent upper arena)",
                horizontal_side: "center",
                match_kind: "summary",
              },
            ],
            context_match_status: "not_detected",
            ambiguity_status: "clear",
            command_validation_status: "valid_for_mock_confirmation",
            validation_explanation: "'Giant' was not detected in the screenshot (detected instead: mortar (64.8%)). Confirm if you still intend a Mock Arena action.",
            confirmation_required: true,
            executable_in_mock_arena: true,
            execution_mode: "mock_arena",
            stage_latency_ms: { vision_ms: 74.0, parse_ms: 0.9, fusion_ms: 0.4, total_ms: 75.3 },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/pipeline/execute")) {
        return createMockFetch({ arenaElixir: 3, pipelineExecuted: true })(input);
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);
    fireEvent.click(screen.getByText(/Static Screenshot Detection & Demo Presets/i));

    const uploadInput = await screen.findByLabelText(/Upload Clash Royale Screenshot/i);
    const file = new File([new Uint8Array(64)], "screen.png", { type: "image/png" });
    fireEvent.change(uploadInput, { target: { files: [file] } });

    // Start speaking in Vision panel: interim stays display-only and NEVER triggers /api/fusion/analyze
    const staticSection = uploadInput.closest("details")!;
    fireEvent.click(within(staticSection).getByRole("button", { name: /Speak \(en-US\)/i }));
    fusionRecRef.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "play giant" } }],
    });
    expect(await within(staticSection).findByText(/Interim \(not parsed\): “play giant”/i)).toBeInTheDocument();
    expect(calledUrls.filter((u) => u.endsWith("/api/fusion/analyze"))).toHaveLength(0);

    // Finalize speech -> fuses context automatically WITHOUT auto-executing Mock Arena
    fusionRecRef.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "Play Giant at left bridge", confidence: 0.9 } }],
    });
    fireEvent.click(within(staticSection).getByRole("button", { name: /Stop Speaking/i }));

    const fusionSection = await screen.findByRole("region", {
      name: /Voice and Vision Context Fusion Result/i,
    });
    expect(fusionSection).toHaveTextContent("90.0%");
    expect(fusionSection).toHaveTextContent("64.8%");
    expect(fusionSection).toHaveTextContent("not_detected");
    expect(fusionSection).toHaveTextContent("valid_for_mock_confirmation");
    expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(0);

    // Reject clears without executing
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/i }));
    expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(0);

    // Re-run via Analyze button -> Confirm executes inside Mock Arena ONLY
    fireEvent.change(screen.getByLabelText(/Finalized Voice \/ Text Command for Context Fusion/i), {
      target: { value: "Play Giant at left bridge" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Voice \+ Vision Context/i }));
    const confirmMockBtn = await screen.findByRole("button", {
      name: /Confirm & Execute in Mock Arena/i,
    });
    fireEvent.click(confirmMockBtn);

    await waitFor(() => {
      expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(1);
    });
    expect(screen.getAllByText(/Executed inside Mock Arena/i).length).toBeGreaterThanOrEqual(1);
  });

  it("reports HTTP 404 on /api/vision/status instead of remaining stuck in Checking model, and recovers on refresh", async () => {
    let visionStatusAvailable = false;

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        if (!visionStatusAvailable) {
          return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
        }
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready (CPUExecutionProvider, 155 classes, 640x640).",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByText(/Unavailable: HTTP 404 — \/api\/vision\/status route is missing/i)
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/Checking model\.\.\./i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/\.venv/i).length).toBeGreaterThanOrEqual(1);

    visionStatusAvailable = true;
    fireEvent.click(screen.getByRole("button", { name: /Dashboard settings/i }));
    fireEvent.click(screen.getByRole("button", { name: /Refresh backend health check/i }));

    await waitFor(() => {
      expect(screen.getByText(/Ready \(CPUExecutionProvider · 155 classes\)/i)).toBeInTheDocument();
    });
  });

  it("shows actionable .venv errors for HTTP 404 on detect-cards and fusion/analyze while keeping empty detections distinct", async () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-404-screen"),
      revokeObjectURL: vi.fn(),
    });

    let detectMode: "not_found" | "empty" | "mortar" = "not_found";

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready.",
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/vision/detect-cards")) {
        if (detectMode === "not_found") {
          return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
        }
        return new Response(
          JSON.stringify({
            success: true,
            model: "YOLO11s",
            model_status: "ready",
            image_width: 720,
            image_height: 1600,
            preprocess_ms: 8.0,
            inference_ms: 48.0,
            postprocess_ms: 4.0,
            total_ms: 60.0,
            conf_threshold: 0.25,
            iou_threshold: 0.45,
            detections:
              detectMode === "empty"
                ? []
                : [
                    {
                      class_name: "mortar",
                      class_id: 98,
                      confidence: 0.6476,
                      bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                    },
                  ],
            message:
              detectMode === "empty"
                ? "No objects detected above confidence threshold (0.25)."
                : "Detected 1 object(s) at conf >= 0.25.",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/fusion/analyze")) {
        return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Ready \(CPUExecutionProvider · 155 classes\)/i)).toBeInTheDocument();
    });

    const uploadInput = screen.getByLabelText(/Upload Clash Royale Screenshot/i);
    const file = new File([new Uint8Array(64)], "game_screen_02.png", { type: "image/png" });
    fireEvent.change(uploadInput, { target: { files: [file] } });

    const runBtn = screen.getByRole("button", { name: /Run Detection/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(/HTTP 404/i);
      expect(alert).toHaveTextContent(/\/api\/vision\/detect-cards route is missing/i);
      expect(alert).toHaveTextContent(/\.venv/i);
    });

    // Empty successful detection clears error banner and renders neutral status box
    detectMode = "empty";
    fireEvent.click(runBtn);
    await waitFor(() => {
      expect(screen.getByText(/No objects detected above confidence threshold/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Successful Mortar detection still renders properly
    detectMode = "mortar";
    fireEvent.click(runBtn);
    await waitFor(() => {
      expect(screen.getByRole("list", { name: /Detected classes/i })).toHaveTextContent("mortar");
    });
    expect(screen.getByText("64.8%")).toBeInTheDocument();

    // Fusion 404 shows actionable .venv route error
    fireEvent.change(screen.getByLabelText(/Finalized Voice \/ Text Command for Context Fusion/i), {
      target: { value: "Where is Mortar?" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Voice \+ Vision Context/i }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(/HTTP 404/i);
      expect(alert).toHaveTextContent(/\/api\/fusion\/analyze route is missing/i);
      expect(alert).toHaveTextContent(/\.venv/i);
    });
  });

  it("shows Checking model while vision status is loading and transitions to Ready on response", async () => {
    let resolveVision!: (res: Response) => void;
    const visionPromise = new Promise<Response>((resolve) => {
      resolveVision = resolve;
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        return visionPromise;
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Checking model...")).toBeInTheDocument();
    });

    resolveVision(
      new Response(
        JSON.stringify({
          available: true,
          model: "YOLO11s",
          model_path: "models/yolo/best.onnx",
          provider: "CPUExecutionProvider",
          num_classes: 155,
          input_size: [640, 640],
          message: "YOLO11s ONNX ready.",
        }),
        { status: 200 }
      )
    );

    await waitFor(() => {
      expect(screen.getByText(/Ready \(CPUExecutionProvider · 155 classes\)/i)).toBeInTheDocument();
    });
    expect(screen.queryByText("Checking model...")).not.toBeInTheDocument();
  });

  it("header status badge never shows green on /health alone and reflects loading, 404 missing, unavailable, and ready states", async () => {
    let visionStep: "loading" | "missing_404" | "unavailable" | "ready" = "loading";
    let resolveLoadingVision!: (res: Response) => void;
    const loadingPromise = new Promise<Response>((resolve) => {
      resolveLoadingVision = resolve;
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        if (visionStep === "loading") {
          return loadingPromise;
        }
        if (visionStep === "missing_404") {
          return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
        }
        if (visionStep === "unavailable") {
          return new Response(
            JSON.stringify({
              available: false,
              model: "YOLO11s",
              model_path: "models/yolo/best.onnx",
              provider: "unavailable",
              num_classes: null,
              input_size: [640, 640],
              message: "ONNX file missing.",
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready.",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    // 1. Model loading after /health OK: NOT green (status-checking)
    const pillLoading = await screen.findByText(/Backend OK · Loading Model\.\.\./i);
    expect(pillLoading.closest(".vx-health-pill")).toHaveClass("status-checking");
    expect(pillLoading.closest(".vx-health-pill")).not.toHaveClass("status-connected");

    // 2. Endpoint missing (404): NOT green (status-missing)
    visionStep = "missing_404";
    resolveLoadingVision(new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 }));
    const pillMissing = await screen.findByText(/Backend OK · Vision Route Missing \(404\)/i);
    expect(pillMissing.closest(".vx-health-pill")).toHaveClass("status-missing");
    expect(pillMissing.closest(".vx-health-pill")).not.toHaveClass("status-connected");

    // Open settings drawer to recheck transitions cleanly
    fireEvent.click(screen.getByRole("button", { name: /Dashboard settings/i }));
    const refreshBtn = screen.getByRole("button", { name: /Refresh backend health check/i });

    // 3. Model unavailable (available: false): NOT green (status-degraded)
    visionStep = "unavailable";
    fireEvent.click(refreshBtn);
    const pillDegraded = await screen.findByText(/Backend OK · Vision Unavailable/i);
    expect(pillDegraded.closest(".vx-health-pill")).toHaveClass("status-degraded");
    expect(pillDegraded.closest(".vx-health-pill")).not.toHaveClass("status-connected");

    // 4. Both /health and vision ready: GREEN (status-connected)
    visionStep = "ready";
    fireEvent.click(refreshBtn);
    const pillReady = await screen.findByText(/Connected · Vision Ready/i);
    expect(pillReady.closest(".vx-health-pill")).toHaveClass("status-connected");
  });

  it("shows a non-alarming notice with one-click fallbacks when en-IN on-device pack is unavailable", async () => {
    class OnDeviceMissingPackRec {
      static available = vi.fn(async ({ langs }: { langs: string[] }) =>
        langs.includes("en-IN") ? "unavailable" : "available"
      );
      lang = "en-US";
      interimResults = true;
      continuous = true;
      maxAlternatives = 3;
      processLocally = false;
      phrases: unknown[] = [];
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {}
      stop() {}
      abort() {}
    }

    vi.stubGlobal("SpeechRecognition", OnDeviceMissingPackRec);
    vi.stubGlobal("SpeechRecognitionPhrase", class { constructor(public phrase: string, public boost?: number) {} });
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    const localeSelect = await screen.findByLabelText(/Web Speech accent language/i);
    fireEvent.change(localeSelect, { target: { value: "en-IN" } });

    fireEvent.click(screen.getByRole("button", { name: /Start microphone recording/i }));

    const notice = await screen.findByText(/On-device speech pack for en-IN isn't available/i);
    expect(notice.closest("[role='status']")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Switch to Web Speech \(en-US\)/i }));
    await waitFor(() => {
      expect(localeSelect).toHaveValue("en-US");
    });
  });

  it("keeps typed command fallback visible, routes typed input to parser, and toggles sound mute", async () => {
    const calledUrls: string[] = [];
    const baseFetch = createMockFetch({ arenaElixir: 8 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.endsWith("/api/commands/parse")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { transcript?: string };
          return new Response(
            JSON.stringify({
              original_transcript: body.transcript ?? "",
              proposed_transcript: "play mortar at left bridge",
              suggested_interpretation: "play mortar at left bridge",
              actions: [
                {
                  action: "deploy",
                  card: "Mortar",
                  target_type: "bridge",
                  target_side: "left",
                  target_phrase: "left bridge",
                  confidence: 0.95,
                  notes: "Parsed.",
                },
              ],
              corrections: [
                {
                  original_phrase: "mortor",
                  proposed_phrase: "mortar",
                  reason: "Did you mean Mortar?",
                  ambiguous: false,
                },
              ],
              asr_confidence: null,
              confirmation_required: true,
              executable: false,
              status: "needs_confirmation",
              message: "Confirm suggestion before accepting command.",
            }),
            { status: 200 }
          );
        }
        return baseFetch(input);
      })
    );

    render(<App />);
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    const typedInput = await screen.findByLabelText(/Typed Command Fallback/i);
    fireEvent.change(typedInput, { target: { value: "Play mortor at left bridge" } });
    fireEvent.click(screen.getByRole("button", { name: /Submit Typed/i }));

    await waitFor(() => {
      expect(calledUrls.filter((u) => u.endsWith("/api/commands/parse"))).toHaveLength(1);
    });
    expect(await screen.findByText(/Did you mean Mortar\?/i)).toBeInTheDocument();

    const soundBtn = screen.getByRole("button", { name: /Mute sound feedback/i });
    expect(soundBtn).toHaveTextContent("Sound: On");
    fireEvent.click(soundBtn);
    expect(screen.getByRole("button", { name: /Unmute sound feedback/i })).toHaveTextContent("Sound: Muted");
  });

  it("displays 4 separate status cards, highlights matched detections, flags <0.45 as uncertain, and explains destroyed Mock Arena towers", async () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-stage4-screen"),
      revokeObjectURL: vi.fn(),
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/speech/engines") || url.endsWith("/api/arena/state")) {
        return createMockFetch({ arenaElixir: 8 })(input);
      }
      if (url.endsWith("/api/vision/status")) {
        return new Response(
          JSON.stringify({
            available: true,
            model: "YOLO11s",
            model_path: "models/yolo/best.onnx",
            provider: "CPUExecutionProvider",
            num_classes: 155,
            input_size: [640, 640],
            message: "YOLO11s ONNX ready.",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/fusion/analyze")) {
        return new Response(
          JSON.stringify({
            success: true,
            original_transcript: "Where is Mortar?",
            is_final_transcript: true,
            speech_confidence: null,
            detection_confidence: 0.6476,
            intent_kind: "locate_object",
            parsed_command: {
              original_transcript: "Where is Mortar?",
              proposed_transcript: null,
              suggested_interpretation: null,
              actions: [
                {
                  action: "unknown",
                  card: null,
                  target_type: "unknown",
                  target_side: "unknown",
                  target_phrase: null,
                  confidence: 0.0,
                  notes: "Read-only query.",
                },
              ],
              corrections: [],
              asr_confidence: null,
              confirmation_required: true,
              executable: false,
              status: "unrecognized",
              message: "Read-only query.",
            },
            vision_summary: {
              success: true,
              model: "YOLO11s",
              model_status: "ready",
              image_width: 720,
              image_height: 1600,
              preprocess_ms: 8.0,
              inference_ms: 42.0,
              postprocess_ms: 4.0,
              total_ms: 54.0,
              conf_threshold: 0.25,
              iou_threshold: 0.45,
              detections: [
                {
                  class_name: "mortar",
                  class_id: 98,
                  confidence: 0.6476,
                  bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                },
                {
                  class_name: "skeleton-barrel-evo",
                  class_id: 125,
                  confidence: 0.2533,
                  bbox: { x1: 130, y1: 1373, x2: 707, y2: 1589 },
                },
              ],
              message: "Detected 2 object(s) at conf >= 0.25.",
            },
            relevant_detections: [
              {
                class_name: "mortar",
                class_id: 98,
                detection_confidence: 0.6476,
                bbox: { x1: 6, y1: 0, x2: 719, y2: 536 },
                spatial_region: "center (opponent upper arena)",
                horizontal_side: "center",
                match_kind: "exact",
              },
            ],
            context_match_status: "matched",
            ambiguity_status: "clear",
            command_validation_status: "read_only_query",
            validation_explanation: "Visually grounded 'mortar' (64.8%).",
            confirmation_required: true,
            executable_in_mock_arena: false,
            execution_mode: "mock_arena",
            stage_latency_ms: { vision_ms: 42.0, parse_ms: 1.0, fusion_ms: 0.5, total_ms: 43.5 },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<App />);

    // Developer area hides Benchmark by default until toggled
    expect(screen.queryByRole("tab", { name: /^Benchmark$/i })).not.toBeInTheDocument();

    const uploadInput = await screen.findByLabelText(/Upload Clash Royale Screenshot/i);
    const file = new File([new Uint8Array(64)], "game_screen_02.png", { type: "image/png" });
    fireEvent.change(uploadInput, { target: { files: [file] } });

    fireEvent.change(screen.getByLabelText(/Finalized Voice \/ Text Command for Context Fusion/i), {
      target: { value: "Where is Mortar?" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Voice \+ Vision Context/i }));

    const fusionSection = await screen.findByRole("region", {
      name: /Voice and Vision Context Fusion Result/i,
    });
    expect(fusionSection).toHaveTextContent("Speech Recognition");
    expect(fusionSection).toHaveTextContent("Not measured");
    expect(fusionSection).toHaveTextContent("Object Detection");
    expect(fusionSection).toHaveTextContent("64.8%");
    expect(fusionSection).toHaveTextContent("Context Match");
    expect(fusionSection).toHaveTextContent("matched");
    expect(fusionSection).toHaveTextContent("Command Validation");
    expect(fusionSection).toHaveTextContent("read_only_query");

    // Matched highlight & <0.45 uncertain detection marker
    expect(screen.getAllByText(/^Matched$/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/25\.3% · uncertain/i)).toBeInTheDocument();

    // Switch to Mock Arena: zero bare '--' cells & destroyed tower explanation rendered
    fireEvent.click(screen.getByRole("tab", { name: /^Mock Arena$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Enemy Right Princess Tower destroyed/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/^--$/)).not.toBeInTheDocument();
  });

  it("Demo Mode preloads sample screenshot and command without auto-running detection or execution", async () => {
    const calledUrls: string[] = [];
    const baseFetch = createMockFetch({ arenaElixir: 8 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calledUrls.push(String(input));
        return baseFetch(input);
      })
    );

    render(<App />);
    const presetBtn = await screen.findByRole("button", { name: /Demo A: Locate Mortar/i });
    fireEvent.click(presetBtn);

    expect(screen.getByLabelText(/Or Load Reference Sample/i)).toHaveValue(
      "/samples/game_screen_02.png"
    );
    expect(screen.getByLabelText(/Finalized Voice \/ Text Command for Context Fusion/i)).toHaveValue(
      "Where is Mortar?"
    );

    // Must never auto-trigger detection, fusion, or Mock Arena execution
    expect(calledUrls.filter((u) => u.includes("/api/vision/detect-cards"))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.endsWith("/api/fusion/analyze"))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.endsWith("/api/pipeline/execute"))).toHaveLength(0);
  });

  it("scales YOLO and hand-slot overlay boxes proportionally for object-fit contain containers", () => {
    // 1280x800 inside 880x640 -> scale = min(880/1280, 640/800) = 0.6875 -> rendered 880x550, offsetY = 45
    const r1 = scaleBoxToDisplayed({ x1: 160, y1: 80, x2: 320, y2: 240 }, 1280, 800, 880, 640);
    expect(r1).toEqual({ left: 110, top: 100, width: 110, height: 110 });

    // Exact half scale 640x400 -> offset 0,0, scale 0.5
    const r2 = scaleBoxToDisplayed({ x1: 200, y1: 100, x2: 400, y2: 300 }, 1280, 800, 640, 400);
    expect(r2).toEqual({ left: 100, top: 50, width: 100, height: 100 });
  });

  it("renders Live Game distinct states (missing 404, connecting, live zero/dets, WS disconnected Reconnect, opponent checkbox, fullscreen, interim block, kill switch)", async () => {
    interface FakeLiveRec {
      lang: string;
      onresult: ((e: unknown) => void) | null;
      onerror: ((e: unknown) => void) | null;
      onend: (() => void) | null;
      stop: () => void;
    }
    const liveRecRef: { current: FakeLiveRec | null } = { current: null };
    class LiveGameSpeechRec {
      lang = "en-US";
      interimResults = true;
      continuous = true;
      maxAlternatives = 3;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        liveRecRef.current = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", LiveGameSpeechRec);

    interface MockWsHandle {
      onopen: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      onerror: (() => void) | null;
      onclose: (() => void) | null;
      close: () => void;
    }
    const lastWsRef: { current: MockWsHandle | null } = { current: null };

    class MockGameWebSocket implements MockWsHandle {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        lastWsRef.current = this;
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockGameWebSocket);

    const calledUrls: string[] = [];
    let gameStatusMode: "missing_404" | "stopped" | "running" = "missing_404";
    let controlEnabled = false;

    const makeGamePayload = (running: boolean, withFrame: boolean, withDetections: boolean) => ({
      running,
      target_url: "https://webroyale.dev/",
      control_enabled: controlEnabled,
      calibrated: true,
      browser_available: true,
      image_width: running ? 1280 : null,
      image_height: running ? 800 : null,
      frame_b64: withFrame ? "AQID" : null,
      detections: withDetections
        ? [
            {
              class_name: "giant",
              class_id: 48,
              confidence: 0.82,
              bbox: { x1: 120, y1: 220, x2: 280, y2: 390 },
            },
          ]
        : [],
      elixir_approximate: running ? 7.4 : null,
      elixir_is_approximate: true,
      hand_slots: [
        {
          slot: "slot_1",
          configured_card: "Arrows",
          suggested_card: "giant",
          suggestion_confidence: 0.82,
          active_card: "Arrows",
        },
        {
          slot: "slot_2",
          configured_card: "Giant",
          suggested_card: null,
          suggestion_confidence: null,
          active_card: "Giant",
        },
      ],
      region_boxes: {
        slot_1: { x: 200, y: 650, width: 70, height: 90 },
        slot_2: { x: 290, y: 650, width: 70, height: 90 },
      },
      whitelisted_regions: ["slot_1", "slot_2", "left_bridge"],
      capture_ms: 14.0,
      vision_ms: 42.0,
      total_ms: 58.5,
      click_log: [],
      message: running ? "Streaming live frame." : "Browser stopped.",
    });

    const baseFetch = createMockFetch({ healthOk: false, arenaElixir: 8 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.endsWith("/api/game/status")) {
          if (gameStatusMode === "missing_404") {
            return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
          }
          return new Response(
            JSON.stringify(makeGamePayload(gameStatusMode === "running", false, false)),
            { status: 200 }
          );
        }
        if (url.endsWith("/api/game/start")) {
          gameStatusMode = "running";
          return new Response(JSON.stringify(makeGamePayload(true, false, false)), { status: 200 });
        }
        if (url.endsWith("/api/game/control")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { enabled?: boolean };
          controlEnabled = Boolean(body.enabled);
          return new Response(JSON.stringify(makeGamePayload(true, true, true)), { status: 200 });
        }
        if (url.endsWith("/api/game/command")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            transcript?: string;
            confirmed?: boolean;
          };
          return new Response(
            JSON.stringify({
              status: body.confirmed ? "executed" : "awaiting_confirmation",
              executed: Boolean(body.confirmed),
              control_enabled: controlEnabled,
              confirmation_required: !body.confirmed,
              original_transcript: body.transcript ?? "",
              parsed_action: "deploy",
              card: "Giant",
              slot_used: "slot_2",
              target_region: "left_bridge",
              elixir_approximate: 7.4,
              elixir_cost: 5,
              parse_ms: 1.2,
              total_ms: 18.4,
              clicks_sent: [],
              suggested_slot_mapping: { slot_1: "giant" },
              message: body.confirmed
                ? "Executed 1 command: Giant (slot_2 -> left_bridge)."
                : "Ready for confirmation: Giant (slot_2) -> left_bridge.",
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/api/game/kill")) {
          controlEnabled = false;
          return new Response(JSON.stringify(makeGamePayload(true, true, true)), { status: 200 });
        }
        return baseFetch(input);
      })
    );

    render(<App />);

    // 1. Even with /health down, /api/game/status 404 shows Endpoint Missing (404), NOT Backend Unreachable
    expect(await screen.findByText(/Endpoint Missing \(404\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Backend Unreachable$/i)).not.toBeInTheDocument();

    // 2. Start Live Browser -> Stream Connecting... -> WS Zero Detections -> WS Detections -> WS Disconnected + Reconnect
    fireEvent.click(screen.getByRole("button", { name: /Start Live Browser/i }));
    expect(await screen.findByText(/Stream Connecting\.\.\./i)).toBeInTheDocument();

    await waitFor(() => expect(lastWsRef.current).not.toBeNull());
    lastWsRef.current?.onopen?.();
    lastWsRef.current?.onmessage?.({ data: JSON.stringify(makeGamePayload(true, true, false)) });
    expect(await screen.findByText(/Stream Live · Zero Detections/i)).toBeInTheDocument();

    lastWsRef.current?.onmessage?.({ data: JSON.stringify(makeGamePayload(true, true, true)) });
    expect(await screen.findByText(/Stream Live · 1 Detection\(s\)/i)).toBeInTheDocument();
    expect(screen.getByText(/~7\.4 \/ 10 \(approximate\)/i)).toBeInTheDocument();
    expect(screen.getByText(/YOLO suggests: giant \(82%\)/i)).toBeInTheDocument();

    // Closing WebSocket transitions cleanly to Stream Disconnected with Reconnect button (never Backend Unreachable)
    lastWsRef.current?.onclose?.();
    expect(await screen.findByText(/Stream Disconnected \(Polling Frame Fallback\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Reconnect$/i })).toBeInTheDocument();

    // 3. Opponent training bot confirmation checkbox gates Enable Real Control
    const enableControlBtn = screen.getByRole("button", { name: /Enable Real Control/i });
    expect(enableControlBtn).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm the opponent is the training bot/i));
    expect(enableControlBtn).not.toBeDisabled();
    fireEvent.click(enableControlBtn);
    expect(await screen.findByText(/Real Control: ON/i)).toBeInTheDocument();

    // 4. Fullscreen toggle keeps KILL SWITCH and transcript overlay visible
    const fsBtn = screen.getByRole("button", { name: /^Fullscreen$/i });
    fireEvent.click(fsBtn);
    expect(await screen.findByRole("button", { name: /Exit Fullscreen/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^KILL SWITCH$/i }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Transcript:/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Exit Fullscreen/i }));
    expect(await screen.findByRole("button", { name: /^Fullscreen$/i })).toBeInTheDocument();

    // 5. Interim voice transcript in Live Game never calls /api/game/command
    const liveSection = screen.getByRole("region", { name: /Live Game View/i });
    fireEvent.click(within(liveSection).getByRole("button", { name: /^Speak \(en-US\)$/i }));
    await waitFor(() => expect(liveRecRef.current).not.toBeNull());
    liveRecRef.current?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "play giant" } }],
    });
    expect(
      await within(liveSection).findByText(/Interim \(not parsed\): “play giant”/i)
    ).toBeInTheDocument();
    expect(calledUrls.filter((u) => u.endsWith("/api/game/command"))).toHaveLength(0);
    fireEvent.click(within(liveSection).getByRole("button", { name: /Stop Speaking/i }));

    // Preview + Confirm + Kill Switch
    const liveInput = screen.getByLabelText(/Finalized Command for Live Game/i);
    fireEvent.change(liveInput, { target: { value: "Play Giant at left bridge" } });
    fireEvent.click(screen.getByRole("button", { name: /Preview Action/i }));
    expect((await screen.findAllByText(/slot_2 → left_bridge/i)).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Execute Clicks/i }));
    expect(await screen.findByText(/Executed 1 command: Giant/i)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /^KILL SWITCH$/i })[0]);
    await waitFor(() => {
      expect(calledUrls.filter((u) => u.endsWith("/api/game/kill"))).toHaveLength(1);
    });
    expect(screen.getByText(/Real Control: OFF/i)).toBeInTheDocument();
  });
});
