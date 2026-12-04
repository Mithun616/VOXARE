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
from backend.speech.service import SpeechTranscriptionService
from backend.speech.vosk_recognizer import VoskSpeechRecognizer, resolve_vosk_model_dir

__all__ = [
    "EmptyAudioError",
    "InvalidAudioError",
    "SpeechEngineUnavailableError",
    "SpeechError",
    "SpeechModelNotFoundError",
    "SpeechRecognizer",
    "SpeechTranscriptionService",
    "VoskSpeechRecognizer",
    "decode_and_validate_wav",
    "resolve_vosk_model_dir",
]
