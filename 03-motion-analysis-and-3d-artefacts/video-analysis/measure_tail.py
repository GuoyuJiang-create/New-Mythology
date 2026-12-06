"""Measure the tail tip relative to the tail root and the torso axis."""

import json
from pathlib import Path
import sys

import cv2
import numpy as np
import pandas as pd


def contour_tip(dog, pixels, root, unit, torso, previous):
    """Use a visible, thin protrusion behind the hips when the landmark slips."""
    offsets = pixels - root
    distance = np.linalg.norm(offsets, axis=1) / torso
    along = (offsets[:, 0] * unit[0] + offsets[:, 1] * unit[1]) / torso
    rise = offsets[:, 1] / torso
    eligible = ((along > .19) | ((along > -.12) & (rise > .23)))
    eligible &= (distance > .25) & (distance < 1.12) & (rise > -.60)
    candidates = np.flatnonzero(eligible)
    if not len(candidates):
        return None
    direction = offsets[candidates] / np.maximum(1, distance[candidates, None] * torso)
    continuity = np.sum(direction * previous, axis=1) if previous is not None else 0
    scores = distance[candidates] + .32 * along[candidates] + .12 * continuity
    # A real protrusion stays connected to the root. Reject bright background
    # gaps or an isolated foreground pixel before accepting a contour tip.
    thick = cv2.distanceTransform(dog.astype(np.uint8), cv2.DIST_L2, 5)
    for idx in candidates[np.argsort(scores)[-36:][::-1]]:
        curve = root + np.linspace(.15, .96, 16)[:, None] * offsets[idx]
        x, y = np.rint(curve).astype(int).T
        x = np.clip(x, 0, dog.shape[1] - 1)
        y = np.clip(-y, 0, dog.shape[0] - 1)
        if np.mean(dog[y, x]) >= .68 and np.median(thick[y, x][-8:]) < torso * .14:
            return pixels[idx]
    return None


def measure_tail(mask_file, pose_file, fps=10):
    clip = np.load(mask_file)
    dogs, start = clip["dogs"], int(clip["start"])
    track = pd.read_hdf(pose_file).droplevel("scorer", axis=1)["animal0"]
    samples = []
    previous = None
    for index, dog in enumerate(dogs):
        y, x = np.where(dog)
        if not len(x):
            continue
        pixels = np.column_stack([x, -y])
        row = track.iloc[start + index]

        def point(name, threshold):
            px, py, score = row[name]
            if (score >= threshold and x.min() - 9 <= px <= x.max() + 9
                    and y.min() - 9 <= py <= y.max() + 9):
                return np.array([px, -py])
            return None

        root = point("tail_base", .22)
        if root is None:
            root = point("back_end", .27)
        neck = point("neck_end", .20)
        if neck is None:
            neck = point("back_base", .27)
        if root is None or neck is None:
            continue
        axis = root - neck
        torso = np.linalg.norm(axis)
        if torso < 15:
            continue
        unit = axis / torso
        tip = point("tail_end", .23)
        if tip is not None:
            offset = tip - root
            if (np.min(np.linalg.norm(pixels - tip, axis=1)) > 6 or
                    np.sum(offset * unit) < -.24 * torso or np.linalg.norm(offset) > 1.30 * torso):
                tip = None
        if tip is None:
            continuity = previous if samples and index / fps - samples[-1][0] < .45 else None
            tip = contour_tip(dog, pixels, root, unit, torso, continuity)
        if tip is None:
            continue
        tail = tip - root
        length = np.linalg.norm(tail)
        if length < 4:
            continue
        previous = tail / length
        along = np.sum(tail * unit) / torso
        across = (unit[0] * tail[1] - unit[1] * tail[0]) / torso
        samples.append([index / fps, along, across])
    return {
        "version": 1,
        "duration": round(len(dogs) / fps, 4),
        "samples": [[round(float(number), 5) for number in row] for row in samples],
    }


def save_tail(mask_file, pose_file, target):
    data = measure_tail(mask_file, pose_file)
    target.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return len(data["samples"])


if __name__ == "__main__":
    print(save_tail(*map(Path, sys.argv[1:4])))
