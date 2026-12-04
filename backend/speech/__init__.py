"""Offline speech recognition module (Milestone 2)."""

from backend.speech.base import (
    EmptyAudioError,
    InvalidAudioError,
    SpeechEngineUnavailableError,
    SpeechError,
    SpeechModelNotFoundError,
    SpeechRecognizer,
    decode_and_validate_wav,
)
from backend.speech.benchmark import (
    SpeechBenchmarkService,
    compute_wer,
    get_hardware_info,
    normalize_for_scoring,
    save_benchmark_sample,
)
from backend.speech.faster_whisper_recognizer import (
    FasterWhisperRecognizer,
    detect_cuda_support,
    resolve_local_whisper_model,
)
from backend.speech.service import SpeechTranscriptionService
from backend.speech.vosk_recognizer import VoskSpeechRecognizer, resolve_vosk_model_dir

__all__ = [
    "EmptyAudioError",
    "FasterWhisperRecognizer",
    "InvalidAudioError",
    "SpeechBenchmarkService",
    "SpeechEngineUnavailableError",
    "SpeechError",
    "SpeechModelNotFoundError",
    "SpeechRecognizer",
    "SpeechTranscriptionService",
    "VoskSpeechRecognizer",
    "compute_wer",
    "decode_and_validate_wav",
    "detect_cuda_support",
    "get_hardware_info",
    "normalize_for_scoring",
    "resolve_local_whisper_model",
    "resolve_vosk_model_dir",
    "save_benchmark_sample",
]
