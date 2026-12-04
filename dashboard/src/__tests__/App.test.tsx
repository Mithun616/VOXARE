import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

function createMockFetch(options?: {
  healthOk?: boolean;
  arenaElixir?: number;
  pipelineExecuted?: boolean;
  blockedBySafety?: boolean;
}) {
  const {
    healthOk = true,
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
    expect(screen.getByRole("complementary", { name: /voice assistant and controls/i })).toBeInTheDocument();
    expect(screen.getByText(/Speak • Plan • Play/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Mock Arena Elixir/i)).toBeInTheDocument();
    });
    expect(screen.getByText("8/10")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Mock Arena \(Execute\)/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    // Arena towers, bridges, lanes, and waveform present
    expect(screen.getByText(/Opp\. Left Princess/i)).toBeInTheDocument();
    expect(screen.getByText(/Opp\. Right Princess/i)).toBeInTheDocument();
    expect(screen.getByText(/Left Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/Right Bridge/i)).toBeInTheDocument();
    expect(screen.getByText(/Left Lane/i)).toBeInTheDocument();
    expect(screen.getByText(/Right Lane/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Microphone audio waveform/i })).toBeInTheDocument();
  });

  it("opens dashboard settings drawer and toggles between Tactical Arena and Reference Frame", async () => {
    vi.stubGlobal("fetch", createMockFetch({ arenaElixir: 8 }));
    render(<App />);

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

    await waitFor(() => {
      expect(screen.getByText(/Mock Arena Elixir/i)).toBeInTheDocument();
    });

    const advisoryTab = screen.getByRole("tab", { name: /Advisory Only \(Read-Only\)/i });
    fireEvent.click(advisoryTab);

    expect(advisoryTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Sample Elixir/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reset Arena/i })).not.toBeInTheDocument();
  });

  it("displays disconnected health state safely when backend is unreachable", async () => {
    vi.stubGlobal("fetch", createMockFetch({ healthOk: false }));
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Disconnected/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Sample Elixir/i)).toBeInTheDocument();
  });

  it("resets Mock Arena when clicking Reset Arena", async () => {
    const mockFetch = createMockFetch({ arenaElixir: 8 });
    vi.stubGlobal("fetch", mockFetch);
    render(<App />);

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
    const micBtn = await screen.findByRole("button", { name: /Start microphone recording/i });
    fireEvent.click(micBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });
});
