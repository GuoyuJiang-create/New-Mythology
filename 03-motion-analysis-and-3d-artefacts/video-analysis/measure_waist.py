"""Measure the lumbar curve and waist silhouette in torso coordinates."""

import json
from pathlib import Path
import sys

import cv2
import numpy as np
import pandas as pd


def waist_chord(dog, center, axis, normal, scale):
    samples = np.linspace(-.60, .28, 97)
    widths = []
    offsets = []
    for shift in (-.055, 0, .055):
        points = center + scale * (samples[:, None] * normal + shift * axis)
        x, y = np.rint(points).astype(int).T
        valid = (x >= 0) & (x < dog.shape[1]) & (y >= 0) & (y < dog.shape[0])
        occupied = np.zeros(len(samples), dtype=bool)
        occupied[valid] = dog[y[valid], x[valid]]
        changes = np.flatnonzero(np.diff(np.r_[False, occupied, False]))
        spans = [(samples[a], samples[b - 1]) for a, b in changes.reshape(-1, 2)
                 if samples[a] <= .04 and samples[b - 1] >= -.04]
        if not spans:
            continue
        low, high = max(spans, key=lambda span: span[1] - span[0])
        if .15 <= high - low <= .86:
            widths.append(high - low)
            offsets.append((high + low) / 2)
    if len(widths) < 2:
        return None
    return float(np.median(widths)), float(np.median(offsets))


def measure_waist(mask_file, pose_file, fps=10):
    clip = np.load(mask_file)
    dogs, start = clip["dogs"], int(clip["start"])
    track = pd.read_hdf(pose_file).droplevel("scorer", axis=1)["animal0"]
    samples = []
    for index, dog in enumerate(dogs):
        if not dog.any():
            continue
        nearby = cv2.dilate(dog.astype(np.uint8), np.ones((11, 11), dtype=np.uint8))
        row = track.iloc[start + index]

        def point(*names):
            for name in names:
                x, y, confidence = row[name]
                if (confidence >= .23 and np.isfinite(x + y + confidence) and
                        0 <= x < dog.shape[1] and 0 <= y < dog.shape[0] and nearby[int(y), int(x)]):
                    return np.array([x, y])
            return None

        shoulder = point("back_base", "neck_end")
        hips = point("back_end", "tail_base")
        lumbar = point("back_middle")
        if shoulder is None or hips is None or lumbar is None:
            continue
        length = np.linalg.norm(hips - shoulder)
        if length < 20:
            continue
        axis = (hips - shoulder) / length
        normal = np.array([axis[1], -axis[0]])
        if normal[1] > 0:
            normal = -normal
        fraction = float(np.sum((lumbar - shoulder) * axis) / length)
        if not .22 <= fraction <= .86:
            continue
        arch = float(np.sum((lumbar - shoulder) * normal) / length)
        if abs(arch) > .42:
            continue
        center = shoulder + length * (.5 * fraction + .33) * axis
        measured = waist_chord(dog, center, axis, normal, length)
        if measured is None:
            continue
        girth, offset = measured
        first, second = lumbar - shoulder, hips - lumbar
        lean = np.arctan2(np.sum(second * normal), np.sum(second * axis))
        lean -= np.arctan2(np.sum(first * normal), np.sum(first * axis))
        samples.append([index / fps, arch, float(lean), girth, offset, fraction])
    return {
        "version": 1,
        "duration": round(len(dogs) / fps, 4),
        "samples": [[round(float(value), 5) for value in row] for row in samples],
    }


def save_waist(mask_file, pose_file, target):
    profile = measure_waist(mask_file, pose_file)
    target.write_text(json.dumps(profile, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return len(profile["samples"])


if __name__ == "__main__":
    print(save_waist(*map(Path, sys.argv[1:4])))
