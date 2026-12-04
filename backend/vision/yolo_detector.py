"""ONNX Runtime YOLO11s card/object detector for Clash Royale screenshots."""

from __future__ import annotations

import ast
import logging
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import cv2
import numpy as np

from backend.config import settings
from backend.models.vision import (
    BoundingBox,
    CardDetection,
    CardDetectionResponse,
    YoloModelStatusResponse,
)

logger = logging.getLogger(__name__)

EXPECTED_YOLO_CLASSES = 155
YOLO_INPUT_SIZE = 640


class YoloVisionError(Exception):
    """Base error for YOLO11s vision model loading or inference."""


class YoloModelUnavailableError(YoloVisionError, FileNotFoundError):
    """Raised when the configured YOLO ONNX model file cannot be found."""


class YoloModelInvalidError(YoloVisionError, ValueError):
    """Raised when the ONNX model metadata, tensor contract, or payload is invalid."""


class InvalidVisionImageError(YoloVisionError, ValueError):
    """Raised when input image data cannot be decoded into valid pixels."""


@dataclass(frozen=True)
class LetterboxTransform:
    """Metadata needed to map letterboxed 640x640 boxes back to original pixel bounds."""

    orig_width: int
    orig_height: int
    scale_x: float
    scale_y: float
    pad_left: int
    pad_top: int


def parse_yolo_class_names(
    metadata_map: Dict[str, str],
    expected_count: int = EXPECTED_YOLO_CLASSES,
) -> Dict[int, str]:
    """Extract and validate embedded class-name metadata from ONNX custom_metadata_map."""
    raw_names = metadata_map.get("names")
    if not raw_names:
        raise YoloModelInvalidError(
            "YOLO ONNX metadata is missing the required 'names' dictionary."
        )

    try:
        parsed = ast.literal_eval(raw_names)
    except (ValueError, SyntaxError) as exc:
        raise YoloModelInvalidError(f"Malformed YOLO 'names' metadata: {exc}") from exc

    resolved: Dict[int, str] = {}
    if isinstance(parsed, dict):
        for raw_key, raw_val in parsed.items():
            try:
                idx = int(raw_key)
            except (TypeError, ValueError) as exc:
                raise YoloModelInvalidError(
                    f"Non-integer class index in metadata: {raw_key!r}"
                ) from exc
            if not isinstance(raw_val, str) or not raw_val.strip():
                raise YoloModelInvalidError(f"Empty or invalid class name at index {idx}.")
            resolved[idx] = raw_val.strip()
    elif isinstance(parsed, (list, tuple)):
        for idx, raw_val in enumerate(parsed):
            if not isinstance(raw_val, str) or not raw_val.strip():
                raise YoloModelInvalidError(f"Empty or invalid class name at index {idx}.")
            resolved[idx] = raw_val.strip()
    else:
        raise YoloModelInvalidError(
            f"Unsupported YOLO 'names' metadata container type: {type(parsed).__name__}."
        )

    if len(resolved) != expected_count or set(resolved.keys()) != set(range(expected_count)):
        raise YoloModelInvalidError(
            f"Expected {expected_count} contiguous YOLO classes (0..{expected_count - 1}), "
            f"found {len(resolved)}."
        )

    return resolved


def letterbox_bgr_to_yolo_tensor(
    image: Optional[np.ndarray],
    target_size: int = YOLO_INPUT_SIZE,
) -> Tuple[np.ndarray, LetterboxTransform]:
    """Validate an image array, convert BGR/BGRA/Gray to RGB, letterbox, and pack NCHW float32."""
    if image is None or not isinstance(image, np.ndarray) or image.size == 0:
        raise InvalidVisionImageError("Input image is empty or unreadable.")

    if image.ndim == 2:
        rgb = cv2.cvtColor(image, cv2.COLOR_GRAY2RGB)
    elif image.ndim == 3 and image.shape[2] == 3:
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    elif image.ndim == 3 and image.shape[2] == 4:
        rgb = cv2.cvtColor(image, cv2.COLOR_BGRA2RGB)
    else:
        raise InvalidVisionImageError(
            f"Unsupported image array shape {image.shape}; expected HxW, HxWx3, or HxWx4."
        )

    orig_h, orig_w = int(rgb.shape[0]), int(rgb.shape[1])
    if orig_h <= 0 or orig_w <= 0:
        raise InvalidVisionImageError("Image dimensions must be strictly positive.")

    scale = min(target_size / float(orig_w), target_size / float(orig_h))
    new_w = max(1, min(target_size, int(round(orig_w * scale))))
    new_h = max(1, min(target_size, int(round(orig_h * scale))))

    if (new_w, new_h) != (orig_w, orig_h):
        resized = cv2.resize(rgb, (new_w, new_h), interpolation=cv2.INTER_LINEAR)
    else:
        resized = rgb

    dw = target_size - new_w
    dh = target_size - new_h
    pad_left = dw // 2
    pad_top = dh // 2

    canvas = np.full((target_size, target_size, 3), 114, dtype=np.uint8)
    canvas[pad_top : pad_top + new_h, pad_left : pad_left + new_w] = resized

    tensor = np.ascontiguousarray(
        canvas.astype(np.float32).transpose(2, 0, 1)[np.newaxis, ...] / 255.0
    )

    transform = LetterboxTransform(
        orig_width=orig_w,
        orig_height=orig_h,
        scale_x=new_w / float(orig_w),
        scale_y=new_h / float(orig_h),
        pad_left=pad_left,
        pad_top=pad_top,
    )
    return tensor, transform


def _compute_iou(box: np.ndarray, others: np.ndarray) -> np.ndarray:
    """Compute vectorized IoU between one [x1, y1, x2, y2] box and an array of boxes."""
    xx1 = np.maximum(box[0], others[:, 0])
    yy1 = np.maximum(box[1], others[:, 1])
    xx2 = np.minimum(box[2], others[:, 2])
    yy2 = np.minimum(box[3], others[:, 3])

    inter_w = np.maximum(0.0, xx2 - xx1)
    inter_h = np.maximum(0.0, yy2 - yy1)
    intersection = inter_w * inter_h

    area_box = max(0.0, float((box[2] - box[0]) * (box[3] - box[1])))
    area_others = np.maximum(0.0, (others[:, 2] - others[:, 0]) * (others[:, 3] - others[:, 1]))
    union = np.maximum(1e-9, area_box + area_others - intersection)
    return np.asarray(intersection / union, dtype=np.float32)


def _class_aware_nms(
    boxes_xyxy: np.ndarray,
    confidences: np.ndarray,
    class_ids: np.ndarray,
    iou_threshold: float,
) -> List[int]:
    """Run deterministic class-aware greedy Non-Maximum Suppression."""
    selected: List[int] = []
    for cls_id in np.unique(class_ids):
        cls_indices = np.where(class_ids == cls_id)[0]
        order = cls_indices[np.argsort(-confidences[cls_indices])]
        while order.size > 0:
            current = int(order[0])
            selected.append(current)
            if order.size == 1:
                break
            rest = order[1:]
            ious = _compute_iou(boxes_xyxy[current], boxes_xyxy[rest])
            order = rest[ious <= iou_threshold]

    selected.sort(key=lambda idx: float(confidences[idx]), reverse=True)
    return selected


def decode_yolo_output(
    raw_output: np.ndarray,
    transform: LetterboxTransform,
    class_names: Dict[int, str],
    conf_threshold: float = 0.25,
    iou_threshold: float = 0.45,
) -> List[CardDetection]:
    """Decode raw [1, 4+C, anchors] YOLO output into thresholded, NMS-filtered detections."""
    num_classes = len(class_names)
    expected_rows = 4 + num_classes

    if raw_output.ndim != 3 or raw_output.shape[0] != 1 or raw_output.shape[1] != expected_rows:
        raise YoloModelInvalidError(
            f"Unexpected YOLO output shape {tuple(raw_output.shape)}; "
            f"expected (1, {expected_rows}, anchors)."
        )

    predictions = raw_output[0].T  # (anchors, 4 + num_classes)
    if predictions.shape[0] == 0:
        return []

    class_scores = predictions[:, 4:]
    class_ids = np.argmax(class_scores, axis=1)
    confidences = class_scores[np.arange(predictions.shape[0]), class_ids]

    keep_mask = confidences >= conf_threshold
    if not np.any(keep_mask):
        return []

    filtered_boxes = predictions[keep_mask, :4]
    filtered_confs = confidences[keep_mask]
    filtered_cls = class_ids[keep_mask]

    cx = filtered_boxes[:, 0]
    cy = filtered_boxes[:, 1]
    bw = filtered_boxes[:, 2]
    bh = filtered_boxes[:, 3]

    x1_lb = cx - bw / 2.0
    y1_lb = cy - bh / 2.0
    x2_lb = cx + bw / 2.0
    y2_lb = cy + bh / 2.0

    # Undo letterbox padding and resize scaling cleanly back to original screenshot pixels.
    x1 = np.clip((x1_lb - transform.pad_left) / transform.scale_x, 0.0, float(transform.orig_width))
    y1 = np.clip((y1_lb - transform.pad_top) / transform.scale_y, 0.0, float(transform.orig_height))
    x2 = np.clip((x2_lb - transform.pad_left) / transform.scale_x, 0.0, float(transform.orig_width))
    y2 = np.clip((y2_lb - transform.pad_top) / transform.scale_y, 0.0, float(transform.orig_height))

    boxes_xyxy = np.stack([x1, y1, x2, y2], axis=1)
    valid_mask = (boxes_xyxy[:, 2] > boxes_xyxy[:, 0]) & (boxes_xyxy[:, 3] > boxes_xyxy[:, 1])
    if not np.any(valid_mask):
        return []

    boxes_xyxy = boxes_xyxy[valid_mask]
    filtered_confs = filtered_confs[valid_mask]
    filtered_cls = filtered_cls[valid_mask]

    keep_indices = _class_aware_nms(
        boxes_xyxy=boxes_xyxy,
        confidences=filtered_confs,
        class_ids=filtered_cls,
        iou_threshold=iou_threshold,
    )

    detections: List[CardDetection] = []
    for idx in keep_indices:
        cls_id = int(filtered_cls[idx])
        conf_val = min(1.0, max(0.0, float(filtered_confs[idx])))
        bx1, by1, bx2, by2 = boxes_xyxy[idx]
        detections.append(
            CardDetection(
                class_name=class_names[cls_id],
                class_id=cls_id,
                confidence=round(conf_val, 4),
                bbox=BoundingBox(
                    x1=int(round(float(bx1))),
                    y1=int(round(float(by1))),
                    x2=int(round(float(bx2))),
                    y2=int(round(float(by2))),
                ),
            )
        )
    return detections


class YoloCardDetector:
    """Thread-safe lazy-loaded ONNX Runtime detector for YOLO11s Clash Royale object detection."""

    def __init__(
        self,
        model_path: Optional[Path] = None,
        expected_classes: int = EXPECTED_YOLO_CLASSES,
        input_size: int = YOLO_INPUT_SIZE,
        providers: Sequence[str] = ("CPUExecutionProvider",),
        session: Any = None,
    ) -> None:
        self._model_path = Path(model_path) if model_path is not None else settings.yolo_model_path
        self._expected_classes = expected_classes
        self._input_size = input_size
        self._providers = list(providers)
        self._lock = threading.Lock()
        self._session: Any = session
        self._input_name: Optional[str] = None
        self._output_name: Optional[str] = None
        self._class_names: Optional[Dict[int, str]] = None
        self._active_provider: str = (
            self._providers[0] if self._providers else "CPUExecutionProvider"
        )

        if self._session is not None:
            self._bind_session_metadata(self._session)

    @property
    def model_path(self) -> Path:
        return self._model_path

    def _bind_session_metadata(self, session: Any) -> None:
        inputs = session.get_inputs()
        outputs = session.get_outputs()
        if not inputs or not outputs:
            raise YoloModelInvalidError("YOLO ONNX session has missing input or output bindings.")

        meta = session.get_modelmeta()
        metadata_map = getattr(meta, "custom_metadata_map", {}) or {}
        self._class_names = parse_yolo_class_names(
            metadata_map,
            expected_count=self._expected_classes,
        )
        self._input_name = str(inputs[0].name)
        self._output_name = str(outputs[0].name)
        providers_getter = getattr(session, "get_providers", None)
        if callable(providers_getter):
            active = providers_getter()
            if active:
                self._active_provider = str(active[0])

    def _ensure_loaded(self) -> None:
        if self._session is not None and self._class_names is not None:
            return

        with self._lock:
            if self._session is not None and self._class_names is not None:
                return

            if not self._model_path.is_file() or self._model_path.stat().st_size == 0:
                raise YoloModelUnavailableError(
                    f"YOLO11s ONNX model not found or empty at '{self._model_path}'."
                )

            try:
                import onnxruntime as ort
            except ImportError as exc:
                raise YoloModelUnavailableError(
                    "onnxruntime is not installed in the Python environment."
                ) from exc

            try:
                sess = ort.InferenceSession(str(self._model_path), providers=self._providers)
            except Exception as exc:
                raise YoloModelInvalidError(
                    f"Failed to load YOLO ONNX model from '{self._model_path}': {type(exc).__name__}"
                ) from exc

            self._bind_session_metadata(sess)
            self._session = sess
            logger.info(
                "Loaded YOLO11s ONNX model from %s (provider=%s, classes=%d)",
                self._model_path,
                self._active_provider,
                len(self._class_names or {}),
            )

    def get_status(self) -> YoloModelStatusResponse:
        """Report YOLO11s ONNX model availability without hiding missing/invalid states."""
        rel_path = self._display_model_path()
        try:
            self._ensure_loaded()
        except YoloModelUnavailableError as exc:
            return YoloModelStatusResponse(
                available=False,
                model="YOLO11s",
                model_path=rel_path,
                provider=self._active_provider,
                num_classes=None,
                input_size=(self._input_size, self._input_size),
                message=str(exc),
            )
        except YoloModelInvalidError as exc:
            return YoloModelStatusResponse(
                available=False,
                model="YOLO11s",
                model_path=rel_path,
                provider=self._active_provider,
                num_classes=None,
                input_size=(self._input_size, self._input_size),
                message=str(exc),
            )

        return YoloModelStatusResponse(
            available=True,
            model="YOLO11s",
            model_path=rel_path,
            provider=self._active_provider,
            num_classes=len(self._class_names or {}),
            input_size=(self._input_size, self._input_size),
            message=(
                f"YOLO11s ONNX ready ({self._active_provider}, "
                f"{len(self._class_names or {})} classes, {self._input_size}x{self._input_size})."
            ),
        )

    def _display_model_path(self) -> str:
        try:
            return str(self._model_path.relative_to(settings.project_root)).replace("\\", "/")
        except ValueError:
            return self._model_path.name

    def detect_bgr(
        self,
        image: Optional[np.ndarray],
        conf_threshold: Optional[float] = None,
        iou_threshold: Optional[float] = None,
    ) -> CardDetectionResponse:
        """Run YOLO11s ONNX preprocessing, inference, and NMS on an OpenCV image array."""
        conf = (
            float(conf_threshold)
            if conf_threshold is not None
            else settings.yolo_default_conf_threshold
        )
        iou = (
            float(iou_threshold)
            if iou_threshold is not None
            else settings.yolo_default_iou_threshold
        )
        if not (0.0 <= conf <= 1.0):
            raise ValueError("conf_threshold must be between 0.0 and 1.0.")
        if not (0.0 <= iou <= 1.0):
            raise ValueError("iou_threshold must be between 0.0 and 1.0.")

        self._ensure_loaded()
        assert self._session is not None
        assert self._class_names is not None
        assert self._input_name is not None
        assert self._output_name is not None

        t0 = time.perf_counter()
        tensor, transform = letterbox_bgr_to_yolo_tensor(image, target_size=self._input_size)
        t1 = time.perf_counter()

        outputs = self._session.run([self._output_name], {self._input_name: tensor})
        t2 = time.perf_counter()

        if not outputs:
            raise YoloModelInvalidError("ONNX session returned no output tensors.")
        raw_output = np.asarray(outputs[0])

        detections = decode_yolo_output(
            raw_output=raw_output,
            transform=transform,
            class_names=self._class_names,
            conf_threshold=conf,
            iou_threshold=iou,
        )
        t3 = time.perf_counter()

        preprocess_ms = round((t1 - t0) * 1000.0, 2)
        inference_ms = round((t2 - t1) * 1000.0, 2)
        postprocess_ms = round((t3 - t2) * 1000.0, 2)
        total_ms = round((t3 - t0) * 1000.0, 2)

        return CardDetectionResponse(
            success=True,
            model="YOLO11s",
            model_status="ready",
            image_width=transform.orig_width,
            image_height=transform.orig_height,
            preprocess_ms=preprocess_ms,
            inference_ms=inference_ms,
            postprocess_ms=postprocess_ms,
            total_ms=total_ms,
            conf_threshold=conf,
            iou_threshold=iou,
            detections=detections,
            message=(
                f"Detected {len(detections)} object(s) at conf >= {conf:.2f}."
                if detections
                else f"No objects detected above confidence threshold ({conf:.2f})."
            ),
        )
