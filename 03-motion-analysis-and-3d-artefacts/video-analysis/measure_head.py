"""Measure head motion in video coordinates for the deterministic growth rule."""

import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd


def measure_head(mask_file, pose_file, fps=10):
    clip = np.load(mask_file)
    dogs, start = clip["dogs"], int(clip["start"])
    track = pd.read_hdf(pose_file).droplevel("scorer", axis=1)["animal0"]
    samples = []
    for index, dog in enumerate(dogs):
        y, x = np.where(dog)
        if not len(x):
            continue
        row = track.iloc[start + index]

        def point(name, confidence=.23):
            px, py, score = row[name]
            if (score >= confidence and x.min() - 7 <= px <= x.max() + 7
                    and y.min() - 7 <= py <= y.max() + 7):
                return np.array([px, py])
            return None

        nose = point("nose")
        neck = point("neck_end")
        rump = point("tail_base")
        eyes = [eye for name in ("left_eye", "right_eye") if (eye := point(name)) is not None]
        if nose is None or neck is None or not eyes:
            continue
        eye = np.mean(eyes, axis=0)
        torso = np.linalg.norm(rump - neck) if rump is not None else max(np.ptp(x), np.ptp(y)) * .47
        scale = max(23, torso)
        offset = (.61 * eye + .39 * nose - neck) / scale
        facing = (nose - eye) / scale
        samples.append([index / fps, *offset, *facing, float(np.linalg.norm(nose - neck) / scale)])
    duration = len(dogs) / fps
    return {
        "version": 1,
        "duration": round(duration, 4),
        "samples": [[round(float(number), 5) for number in row] for row in samples],
    }


def save_head(mask_file, pose_file, target):
    data = measure_head(mask_file, pose_file)
    target.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return len(data["samples"])


if __name__ == "__main__":
    print(save_head(*map(Path, sys.argv[1:4])))
