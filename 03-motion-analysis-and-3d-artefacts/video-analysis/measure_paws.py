"""Sample the visible paws and their projected motion in a torso coordinate frame."""

import json
from pathlib import Path
import sys

import cv2
import numpy as np
import pandas as pd


LIMBS = ("front_left", "front_right", "back_left", "back_right")
PATCH_WIDTH = 17
PATCH_HEIGHT = 13
V, U = np.meshgrid(np.linspace(-1, 1, PATCH_HEIGHT), np.linspace(-1, 1, PATCH_WIDTH), indexing="ij")


def measure_paws(mask_file, pose_file, fps=10):
    clip = np.load(mask_file)
    dogs, start = clip["dogs"], int(clip["start"])
    track = pd.read_hdf(pose_file).droplevel("scorer", axis=1)["animal0"]
    samples = {limb: [] for limb in LIMBS}
    for index, dog in enumerate(dogs):
        if not dog.any():
            continue
        row = track.iloc[start + index]
        translated = cv2.dilate(dog.astype(np.uint8), np.ones((9, 9), dtype=np.uint8))

        def point(names, confidence):
            for name in names:
                x, y, score = row[name]
                if (np.isfinite(x + y + score) and score >= confidence
                        and 0 <= x < dog.shape[1] and 0 <= y < dog.shape[0]
                        and translated[int(y), int(x)]):
                    return np.array([x, y])
            return None

        neck = point(("neck_end", "back_base"), .22)
        rump = point(("tail_base", "back_end"), .22)
        if neck is None or rump is None:
            continue
        axis = neck - rump
        length = np.linalg.norm(axis)
        if length < 19:
            continue
        forward = axis / length
        down = np.array([-forward[1], forward[0]])
        if down[1] < 0:
            down = -down
        center = (neck + rump) * .5

        for limb in LIMBS:
            paw = point((f"{limb}_paw",), .25)
            joint = point((f"{limb}_knee",), .20)
            if paw is None:
                continue
            relative = (paw - center) / length
            stride = float(np.sum(relative * forward))
            drop = float(np.sum(relative * down))
            if drop < .12 or drop > 1.48 or abs(stride) > 1.32:
                continue
            reach = paw - joint if joint is not None else down * length * .24
            if np.linalg.norm(reach) < 3:
                continue
            lean = float(np.arctan2(np.sum(reach * forward), np.sum(reach * down)))
            width = np.clip(np.linalg.norm(reach) * .30, length * .062, length * .127)
            height = width * .81
            anchor = paw + down * width * .12
            raster = anchor + U[:, :, None] * width * forward + V[:, :, None] * height * down
            x, y = np.rint(raster).astype(int).transpose(2, 0, 1)
            valid = (x >= 0) & (x < dog.shape[1]) & (y >= 0) & (y < dog.shape[0])
            patch = np.zeros_like(U, dtype=bool)
            patch[valid] = dog[y[valid], x[valid]]
            patch &= (U * U + V * V <= 1) & (V > -.84)
            if not .12 < patch.mean() < .77:
                continue
            samples[limb].append([
                index / fps, round(stride, 5), round(drop, 5), round(lean, 5),
                round(float(width / length), 5), round(float(paw[1] / dog.shape[0]), 5),
                "".join("1" if bit else "0" for bit in patch.flat),
            ])
    return {
        "version": 1, "duration": round(len(dogs) / fps, 4),
        "patchSize": [PATCH_WIDTH, PATCH_HEIGHT], "limbs": samples,
    }


def save_paws(mask_file, pose_file, target):
    profile = measure_paws(mask_file, pose_file)
    target.write_text(json.dumps(profile, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return sum(map(len, profile["limbs"].values()))


if __name__ == "__main__":
    print(save_paws(*map(Path, sys.argv[1:4])))
