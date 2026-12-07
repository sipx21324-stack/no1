#!/usr/bin/env python3
"""Watch one cafe-fridge camera and log only items that leave, with the time.

This script does not identify people, faces, or anything outside the fridge
rectangle. An event is written only when an object that was inside the fridge
zone leaves that zone.

Usage:
  python fridge_watch.py --demo
  python fridge_watch.py --source rtsp://USER:PASS@NVR/cafe-fridge --roi 120,40,640,700 --refs ./fridge-products

Reference images are optional. Name the file after the product, for example
cola.jpg. Without a match the label is "کالای ناشناس" and the time is still recorded.

Requires opencv for a live camera:
  pip install opencv-python-headless
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


def parse_roi(raw: str) -> tuple[int, int, int, int]:
    parts = [int(p) for p in raw.split(",")]
    if len(parts) != 4 or parts[2] <= 0 or parts[3] <= 0:
        raise argparse.ArgumentTypeError("roi must be x,y,width,height")
    return parts[0], parts[1], parts[2], parts[3]


def post_event(server: str, token: str, event: dict) -> None:
    data = json.dumps(event).encode()
    req = urllib.request.Request(
        server.rstrip("/") + "/api/fridge/events",
        data=data,
        headers={"Content-Type": "application/json", "X-Fridge-Token": token},
    )
    with urllib.request.urlopen(req, timeout=8) as res:
        res.read()


def emit(args, item_label: str, confidence: Optional[float], note: Optional[str]) -> None:
    event = {
        "occurredAt": datetime.now(timezone.utc).isoformat(),
        "cameraCode": args.camera,
        "itemLabel": item_label,
        "direction": "out",
        "confidence": confidence,
        "snapshotNote": note,
    }
    line = json.dumps(event, ensure_ascii=False)
    log_path = Path(args.log)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")
    print(line)
    if args.server and args.token:
        post_event(args.server, args.token, event)


def load_refs(folder: Path, cv2):
    refs = []
    if not folder or not folder.exists():
        return refs
    for path in sorted(folder.iterdir()):
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            continue
        image = cv2.imread(str(path))
        if image is None:
            continue
        hist = hsv_hist(cv2, image)
        refs.append((path.stem, hist))
    return refs


def hsv_hist(cv2, image):
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [32, 32], [0, 180, 0, 256])
    cv2.normalize(hist, hist)
    return hist


def label_crop(cv2, crop, refs) -> tuple[str, Optional[float]]:
    if crop is None or crop.size == 0 or not refs:
        return "کالای ناشناس", None
    hist = hsv_hist(cv2, crop)
    best_name = "کالای ناشناس"
    best = -1.0
    for name, ref in refs:
        score = float(cv2.compareHist(ref, hist, cv2.HISTCMP_CORREL))
        if score > best:
            best = score
            best_name = name
    if best < 0.45:
        return "کالای ناشناس", round(max(best, 0.0), 3)
    return best_name, round(best, 3)


def watch(args) -> int:
    try:
        import cv2
    except ImportError:
        print("opencv-python-headless is required for a live camera", file=sys.stderr)
        return 1

    roi = parse_roi(args.roi)
    refs = load_refs(Path(args.refs), cv2) if args.refs else []
    capture = cv2.VideoCapture(args.source)
    if not capture.isOpened():
        print(f"cannot open camera source: {args.source}", file=sys.stderr)
        return 1

    subtractor = cv2.createBackgroundSubtractorMOG2(history=300, varThreshold=24, detectShadows=False)
    inside = False
    calm = 0
    last_crop = None
    last_emit = 0.0
    x, y, w, h = roi

    while True:
        ok, frame = capture.read()
        if not ok:
            time.sleep(0.2)
            continue
        zone = frame[y : y + h, x : x + w]
        if zone.size == 0:
            print("roi is outside the frame", file=sys.stderr)
            return 1
        mask = subtractor.apply(zone)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, None)
        area = int(cv2.countNonZero(mask))
        active = area > args.min_area
        if active:
            contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if contours:
                contour = max(contours, key=cv2.contourArea)
                cx, cy, cw, ch = cv2.boundingRect(contour)
                last_crop = zone[cy : cy + ch, cx : cx + cw].copy()
            inside = True
            calm = 0
        elif inside:
            calm += 1
            if calm >= args.calm_frames and time.time() - last_emit >= args.cooldown:
                label, confidence = label_crop(cv2, last_crop, refs)
                note = None
                if last_crop is not None and args.crops:
                    crop_dir = Path(args.crops)
                    crop_dir.mkdir(parents=True, exist_ok=True)
                    note = str(crop_dir / f"{int(time.time())}.jpg")
                    cv2.imwrite(note, last_crop)
                emit(args, label, confidence, note)
                last_emit = time.time()
                inside = False
                last_crop = None
                calm = 0
    return 0


def demo(args) -> int:
    emit(args, "دمو-نوشابه", 0.99, "demo")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Detect items leaving the cafe fridge")
    parser.add_argument("--source", help="RTSP url or video file of the fridge camera")
    parser.add_argument("--roi", default="0,0,640,480", help="x,y,width,height inside the frame")
    parser.add_argument("--refs", help="folder of product photos named by the product")
    parser.add_argument("--camera", default="cafe-fridge")
    parser.add_argument("--server", default="")
    parser.add_argument("--token", default="")
    parser.add_argument("--log", default="agents/fridge-events.jsonl")
    parser.add_argument("--crops", default="", help="optional local folder for the leaving-item crop")
    parser.add_argument("--min-area", type=int, default=2500)
    parser.add_argument("--calm-frames", type=int, default=12)
    parser.add_argument("--cooldown", type=float, default=8)
    parser.add_argument("--demo", action="store_true", help="write one sample out-event and exit")
    args = parser.parse_args()
    if args.demo:
        return demo(args)
    if not args.source:
        parser.error("--source is required unless --demo")
    return watch(args)


if __name__ == "__main__":
    raise SystemExit(main())
