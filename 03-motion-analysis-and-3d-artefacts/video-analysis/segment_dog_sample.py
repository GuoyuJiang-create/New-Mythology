"""Extract frame-aligned object silhouettes for the local sample."""
import argparse
from pathlib import Path

import cv2
import numpy as np
import torch
from ultralytics import SAM, YOLO


def extract(video, checkpoints, target, start, end, existing_detector=None, report=None):
    torch.set_num_threads(min(6, torch.get_num_threads()))
    detector = existing_detector or YOLO(checkpoints / "yolo26n.pt")
    segmenter = SAM(checkpoints / "sam2.1_t.pt")
    capture = cv2.VideoCapture(str(video))
    capture.set(cv2.CAP_PROP_POS_FRAMES, start)
    images, dogs, surroundings = [], [], []
    previous = None
    missing = 0
    if end is None:
        end = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    for frame in range(start, end):
        ok, image = capture.read()
        if not ok:
            raise ValueError(f"Missing source frame {frame}")
        image = cv2.resize(image, (640, 360))
        detections = detector(image, imgsz=640, conf=.17, max_det=12, verbose=False)[0]
        boxes = detections.boxes.xyxy.cpu().numpy()
        classes = detections.boxes.cls.cpu().numpy()
        dog = np.zeros(image.shape[:2], bool)
        context = np.zeros_like(dog)
        if len(boxes):
            result = segmenter(image, bboxes=boxes, imgsz=512, verbose=False)[0]
            candidates = []
            for cls, mask in zip(classes, result.masks.data.cpu().numpy()):
                mask = cv2.resize(mask.astype(np.uint8), (640, 360), interpolation=cv2.INTER_NEAREST).astype(bool)
                if cls == 16:
                    candidates.append(mask)
                else:
                    context |= mask
            if candidates:
                def score(mask):
                    area = mask.sum()
                    if previous is None:
                        return area
                    overlap = (previous & mask).sum() / max((previous | mask).sum(), 1)
                    return area * (1 + overlap * 5)

                dog = max(candidates, key=score)
                for mask in candidates:
                    if mask is not dog:
                        context |= mask
        if dog.any():
            previous, missing = dog, 0
        else:
            missing += 1
            if missing >= 4:
                previous = None
        images.append(image)
        dogs.append(dog)
        surroundings.append(context & ~dog)
        if report and frame % 5 == 0:
            report((frame - start + 1) / max(end - start, 1))
    capture.release()
    if not any(mask.any() for mask in dogs):
        return False
    np.savez_compressed(target, images=images, dogs=dogs, surroundings=surroundings, start=start)
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("checkpoints", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--start", type=int, default=52)
    parser.add_argument("--end", type=int, default=101)
    args = parser.parse_args()
    extract(args.video, args.checkpoints, args.target, args.start, args.end)
