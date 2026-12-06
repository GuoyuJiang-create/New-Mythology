"""Measure projected flexion and extension of each identified dog leg."""

import json
from pathlib import Path
import sys

import cv2
import numpy as np
import pandas as pd


LIMBS = ("front_left", "front_right", "back_left", "back_right")


def measure_legs(mask_file, pose_file, fps=10):
    clip = np.load(mask_file)
    dogs, start = clip["dogs"], int(clip["start"])
    track = pd.read_hdf(pose_file).droplevel("scorer", axis=1)["animal0"]
    samples = {limb: [] for limb in LIMBS}

    for index, dog in enumerate(dogs):
        y, x = np.where(dog)
        if not len(x):
            continue
        row = track.iloc[start + index]
        body = dog.astype(np.uint8)
        nearby = cv2.dilate(body, np.ones((9, 9), dtype=np.uint8))
        thickness = cv2.distanceTransform(body, cv2.DIST_L2, 5)

        def point(name, threshold):
            px, py, score = row[name]
            if (score < threshold or not np.isfinite(px + py + score)
                    or not (0 <= px < dog.shape[1] and 0 <= py < dog.shape[0])):
                return None
            if not nearby[min(int(py), dog.shape[0] - 1), min(int(px), dog.shape[1] - 1)]:
                return None
            return np.array([px, py])

        neck = point("neck_end", .23)
        if neck is None:
            neck = point("back_base", .26)
        rump = point("tail_base", .23)
        if rump is None:
            rump = point("back_end", .26)
        if neck is None or rump is None:
            continue
        axis = neck - rump
        torso = np.linalg.norm(axis)
        if torso < 17:
            continue
        forward = axis / torso
        down = np.array([-forward[1], forward[0]])
        if down[1] < 0:
            down = -down

        for limb in LIMBS:
            upper = point(f"{limb}_thai", .23)
            knee = point(f"{limb}_knee", .22)
            foot = point(f"{limb}_paw", .24)
            if upper is None or knee is None or foot is None:
                continue
            thigh, shin = knee - upper, foot - knee
            a, b = np.linalg.norm(thigh), np.linalg.norm(shin)
            if min(a, b) < .033 * torso or not .19 < (a + b) / torso < 1.65:
                continue
            points = knee + np.linspace(.28, .78, 10)[:, None] * shin
            px, py = np.rint(points).astype(int).T
            px = np.clip(px, 0, dog.shape[1] - 1)
            py = np.clip(py, 0, dog.shape[0] - 1)
            if np.mean(nearby[py, px]) < .75:
                continue
            opening = np.linalg.norm(foot - upper) / (a + b)
            step = (foot - upper) / torso
            hinge = (thigh[0] * shin[1] - thigh[1] * shin[0]) / (a * b)
            # Correct the hinge sign when the dog faces the other way.
            if forward[0] < 0:
                hinge = -hinge
            radius = np.median(thickness[py, px]) / torso
            samples[limb].append([index / fps, np.sum(step * forward), np.sum(step * down),
                                  opening, hinge, (a + b) / torso, radius])
    return {
        "version": 1,
        "duration": round(len(dogs) / fps, 4),
        "limbs": {name: [[round(float(value), 5) for value in row] for row in rows]
                  for name, rows in samples.items()},
    }


def save_legs(mask_file, pose_file, target):
    profile = measure_legs(mask_file, pose_file)
    target.write_text(json.dumps(profile, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return sum(map(len, profile["limbs"].values()))


if __name__ == "__main__":
    print(save_legs(*map(Path, sys.argv[1:4])))
