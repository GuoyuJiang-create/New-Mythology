"""Render the synchronized scene and motion studies from a tracked library clip."""
import argparse
from pathlib import Path
import subprocess

import cv2
import numpy as np
import pandas as pd

from dog_part_effects import PawSparks, head_lines, leg_heat, tail_scan, waist_water


WIDTH, HEIGHT = 640, 360
Y, X = np.mgrid[:HEIGHT, :WIDTH].astype(np.float32)
PARTS = ("head", "tail", "legs", "waist", "paws")
LIMBS = ("front_left", "front_right", "back_left", "back_right")


def load_pose(source, dogs=None):
    observations = pd.read_hdf(source).droplevel("scorer", axis=1)
    track = observations["animal0"].copy()
    if dogs is not None:
        candidates = [observations[name] for name in observations.columns.unique("individuals")]
        for i, dog in enumerate(dogs):
            y, x = np.where(dog)
            if not len(x):
                track.iloc[i] = np.nan
                continue

            def agreement(candidate):
                points = candidate.iloc[i].to_numpy().reshape(-1, 3)
                px, py, confidence = points.T
                inside = (px >= x.min()) & (px <= x.max()) & (py >= y.min()) & (py <= y.max())
                return np.nansum(confidence * inside)

            best = max(candidates, key=agreement)
            track.iloc[i] = best.iloc[i] if agreement(best) > 0 else np.nan
    filtered = {}
    for name in track.columns.get_level_values("bodyparts").unique():
        field = track[name]
        coords = field[["x", "y"]].where(field["likelihood"] >= (.23 if dogs is not None else .33), axis=0)
        if dogs is None:
            coords = coords.interpolate(limit_direction="both")
        else:
            coords = coords.interpolate(limit=2, limit_direction="both", limit_area="inside")
        smoothed = coords.rolling(3, center=True, min_periods=1).median().where(coords.notna())
        filtered[name] = smoothed.to_numpy()
    return filtered


def tube(a, b, first_width, last_width):
    dx, dy = b - a
    t = np.clip(((X - a[0]) * dx + (Y - a[1]) * dy) / max(dx * dx + dy * dy, 1), 0, 1)
    radius = first_width + t * (last_width - first_width)
    return (X - a[0] - dx * t) ** 2 + (Y - a[1] - dy * t) ** 2 <= radius ** 2


def split_parts(dog, pose):
    neck = pose["neck_end"]
    nose = pose["nose"]
    middle = pose["back_middle"]
    waist = pose["belly_bottom"]
    root = pose["tail_base"]
    tip = pose["tail_end"]
    y, x = np.where(dog)
    if not len(x):
        return dict.fromkeys(PARTS, dog)
    extent = max(np.ptp(x), np.ptp(y))
    torso_length = np.linalg.norm(root - neck)
    back_length = max(28, torso_length if np.isfinite(torso_length) else extent * .53)
    body_axis = (root - neck) / max(np.linalg.norm(root - neck), 1)
    body_x = (X - neck[0]) * body_axis[0] + (Y - neck[1]) * body_axis[1]

    paws = np.zeros_like(dog)
    legs = np.zeros_like(dog)
    for limb in LIMBS:
        upper, knee, foot = (pose[f"{limb}_{joint}"] for joint in ("thai", "knee", "paw"))
        leg_width = back_length * (.136 if limb.startswith("front") else .11)
        # Start below the shoulder or hip so the limb panes exclude the torso.
        upper = upper + .25 * (knee - upper)
        legs |= tube(upper, knee, leg_width, leg_width * .66)
        legs |= tube(knee, foot, leg_width * .67, leg_width * .47)
        paws |= ((X - foot[0]) / max(5, leg_width * .78)) ** 2 + ((Y - foot[1]) / max(4, leg_width * .56)) ** 2 <= 1

    # The tail emerges beyond the rump and can be upright, level or hanging.
    tail_vector = tip - root
    tail_length = max(np.linalg.norm(tail_vector), 1)
    tail_projection = ((X - root[0]) * tail_vector[0] + (Y - root[1]) * tail_vector[1]) / tail_length
    tail = tube(root, tip, back_length * .17, back_length * .15)
    tail &= (tail_projection > back_length * .09) & (body_x > back_length * .81)

    eyes = [eye for name in ("left_eye", "right_eye") if np.isfinite(eye := pose[name]).all()]
    eyes_center = np.mean(eyes, axis=0) if eyes else nose
    muzzle = nose * .65 + eyes_center * .35 if np.isfinite(nose).all() else eyes_center
    forward = muzzle - neck
    forward /= max(np.linalg.norm(forward), 1)
    from_neck = (X - neck[0]) * forward[0] + (Y - neck[1]) * forward[1]
    head = tube(neck, muzzle, back_length * .32, back_length * .22)
    head &= from_neck > back_length * .035
    head &= ~legs & ~paws
    lumbar = tube(middle, waist, back_length * .22, back_length * .17)
    lumbar &= (body_x > back_length * .40) & (body_x < back_length * .87)
    masks = (head, tail, legs & ~paws & ~head, lumbar & ~legs, paws)
    return {name: mask & dog for name, mask in zip(PARTS, masks)}


def frame_details(image, dog, objects, studio, upload):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if upload:
        return gray, objects & ~dog
    if studio:
        blue, green, red = image.astype(np.int16).transpose(2, 0, 1)
        equipment = (red > green + 31) & (red > blue + 24)
        fixed_set = Y < 171
        return gray, ((objects | equipment | fixed_set) & ~dog)
    # The clip is indoors. The lower window rail separates the bright panes
    # from the floor. Keep the dark joinery above it and the segmented objects.
    rail = 154 - .16 * X
    green = (image[:, :, 1].astype(np.int16) - image[:, :, 2]) > 7
    windows = (Y < rail) & ((gray < 142) | green)
    return gray, (objects | windows) & ~dog


def crop_regions(masks, camera_offsets):
    regions = {}
    for part in PARTS:
        extents = []
        for frame, (dx, dy) in zip(masks, camera_offsets):
            y, x = np.where(frame[part])
            if len(x):
                extents.append([x.min() - dx, y.min() - dy, x.max() - dx, y.max() - dy])
        if not extents:
            continue
        bounds = np.asarray(extents)
        low = bounds[:, :2].min(axis=0)
        high = bounds[:, 2:].max(axis=0)
        width, height = high - low
        scale = min(296 / (width + 16), 108 / (height + 12), 2.3)
        regions[part] = ((low + high) * .5, scale)
    return regions


def crop_part(gray, mask, region, camera_offset):
    center, scale = region
    x, y = (center + camera_offset) * scale
    matrix = np.float32([[scale, 0, 160 - x], [0, scale, 60 - y]])
    tones = cv2.warpAffine(gray, matrix, (320, 120))
    visible = cv2.warpAffine(mask.astype(np.uint8), matrix, (320, 120), flags=cv2.INTER_NEAREST)
    return tones, visible.astype(bool)


class Dots:
    def __init__(self, width, height, step):
        rng = np.random.default_rng(134)
        y, x = np.mgrid[step // 2:height:step, step // 2:width:step]
        self.x = np.clip(x.flatten() + rng.integers(-1, 2, x.size), 0, width - 1)
        self.y = np.clip(y.flatten() + rng.integers(-1, 2, y.size), 0, height - 1)
        self.cutoff = rng.random(x.size)
        self.centers = list(zip(self.x * 16, self.y * 16))
        self.phase = self.x * .037 + self.y * .022

    def draw(self, canvas, gray, mask, frame, tint=(.79, .91, 1), strength=1):
        light = gray[self.y, self.x] / 255
        wave = .93 + .07 * np.sin(self.phase - frame * .26)
        contrast = .14 + .86 * light ** 1.28
        keep = mask[self.y, self.x] & (self.cutoff < .40 + contrast * .58)
        radii = np.rint((.54 + contrast * .99) * wave * 16).astype(int)
        values = np.rint(243 * contrast * wave * strength)
        palette = np.rint(values[:, None] * tint).astype(int)
        for index in np.flatnonzero(keep):
            cv2.circle(canvas, self.centers[index], radii[index], tuple(map(int, palette[index])),
                       -1, cv2.LINE_AA, shift=4)


def render(masks_source, pose_source, ffmpeg, video_target, still=None, studio=False, upload=False):
    clips = np.load(masks_source)
    images, dogs, objects = (clips[key] for key in ("images", "dogs", "surroundings"))
    poses = load_pose(pose_source, dogs if upload else None)
    start = int(clips["start"])
    part_masks = [split_parts(dog, {name: data[i + start] for name, data in poses.items()})
                  for i, dog in enumerate(dogs)]
    # Follow the torso only partway to keep the parts legible while still
    # showing the run across the screen. All five panes share that camera.
    centers = (poses["neck_end"][start:start + len(dogs)] + poses["tail_base"][start:start + len(dogs)]) * .5
    if upload:
        for i, dog in enumerate(dogs):
            y, x = np.where(dog)
            centers[i] = (np.mean(x), np.mean(y)) if len(x) else (np.nan, np.nan)
    centers = (pd.DataFrame(centers).interpolate(limit_direction="both")
               .rolling(5, center=True, min_periods=1).mean().fillna(0).to_numpy())
    camera_offsets = (centers - np.median(centers, axis=0)) * .52
    regions = crop_regions(part_masks, camera_offsets)
    scene_dots = Dots(WIDTH, HEIGHT, 3)
    context_dots = Dots(WIDTH, HEIGHT, 4)
    effects = (head_lines, tail_scan, leg_heat, waist_water, PawSparks(Dots(320, 120, 2)).draw)
    panel_history = {name: [] for name in PARTS}
    encode = [str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo",
              "-pix_fmt", "bgr24", "-s", "640x720", "-framerate", "10", "-i", "pipe:0",
              "-an", "-c:v", "libx264", "-crf", "15", "-pix_fmt", "yuv420p",
              "-movflags", "+faststart", str(video_target)]
    with subprocess.Popen(encode, stdin=subprocess.PIPE) as process:
        for i, (image, dog, surroundings) in enumerate(zip(images, dogs, objects)):
            gray, context = frame_details(image, dog, surroundings, studio, upload)
            scene = np.full((HEIGHT, WIDTH, 3), 8, np.uint8)
            context_tones = cv2.addWeighted(gray, .7, np.full_like(gray, 105), .3, 0)
            context_dots.draw(scene, context_tones, context, i, (.99, .95, .89), .49 if upload else .40 if studio else .83)
            if upload and dog.any():
                # A display-level lift keeps dark fur visible without erasing
                # internal contrast or altering the actual dog silhouette.
                median = float(np.median(gray[dog]))
                lift = max(20, 126 - median * .8)
                dog_tones = cv2.convertScaleAbs(gray, alpha=1.07, beta=lift)
            else:
                dog_tones = cv2.convertScaleAbs(gray, alpha=1.07, beta=20)
            scene_dots.draw(scene, dog_tones, dog, i)
            atlas = np.full((720, 640, 3), 8, np.uint8)
            atlas[:360] = scene
            for index, part in enumerate(PARTS):
                panel = np.full((120, 320, 3), 8, np.uint8)
                if part in regions:
                    tones, mask = crop_part(dog_tones, part_masks[i][part], regions[part], camera_offsets[i])
                    history = panel_history[part]
                    echoes = []
                    for (past_mask, past_offset), strength in zip(reversed(history), (.50, .32, .19, .09)):
                        # Apply the current camera to each previous position so
                        # the trail follows the actual part, not camera motion.
                        shift = (past_offset - camera_offsets[i]) * regions[part][1]
                        move = np.float32([[1, 0, shift[0]], [0, 1, shift[1]]])
                        shifted = cv2.warpAffine(past_mask.astype(np.uint8), move, (320, 120),
                                                 flags=cv2.INTER_NEAREST).astype(bool)
                        echoes.append((shifted, strength))
                    panel = effects[index](tones, mask, i, echoes)
                    history.append((mask, camera_offsets[i]))
                    del history[:-4]
                y, x = 360 + (index // 2) * 120, (index % 2) * 320
                atlas[y:y + 120, x:x + 320] = panel
            if still and i == len(images) // 2:
                cv2.imwrite(str(still), atlas)
            process.stdin.write(atlas.tobytes())
        process.stdin.close()
        if process.wait():
            raise RuntimeError("FFmpeg could not encode the point video.")
    return {name: sum(int(frame[name].any()) for frame in part_masks) for name in PARTS}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("masks", type=Path)
    parser.add_argument("poses", type=Path)
    parser.add_argument("ffmpeg", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--still", type=Path)
    parser.add_argument("--studio", action="store_true", help="Use the fixed indoor studio floor exclusion.")
    args = parser.parse_args()
    render(args.masks, args.poses, args.ffmpeg, args.target, args.still, args.studio)
