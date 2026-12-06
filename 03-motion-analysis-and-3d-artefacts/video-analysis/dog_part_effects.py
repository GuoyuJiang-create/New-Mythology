"""Low-saturation renderers for the five isolated motion studies."""

import cv2
import numpy as np


PY, PX = np.mgrid[:120, :320].astype(np.float32)
SILVER = (.99, .98, .94)
IVORY = (.88, .95, 1.)
GOLD = (.68, .85, 1.)


def blur(field, sigma):
    return cv2.GaussianBlur(field.astype(np.float32), (0, 0), sigma)


def ink(light, tint):
    return np.clip(8 + light[:, :, None] * np.asarray(tint) * 247, 0, 255).astype(np.uint8)


def crest(phase, sharpness):
    return np.maximum(0, np.cos(phase)) ** sharpness


def distances(mask):
    mask = mask.astype(np.uint8)
    return (cv2.distanceTransform(mask, cv2.DIST_L2, 5),
            cv2.distanceTransform(1 - mask, cv2.DIST_L2, 5))


def head_lines(tones, mask, frame, echoes):
    depth, outside = distances(mask)
    shade = blur(tones / 255, 1.2)
    contour = crest(depth * 1.05 + shade * 4.8, 8) * (.27 + .40 * shade) * mask
    engraving = crest(PX * .48 - PY * .78 + shade * 4.1, 13) * shade * mask * .36
    edge = np.exp(-((depth - 1.05) / .7) ** 2) * mask
    light = contour + engraving + edge * .68
    light += np.exp(-outside * .7) * (~mask) * .12
    for ghost, strength in echoes[:2]:
        rim = ghost & ~cv2.erode(ghost.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        light += rim * (~mask) * strength * .42
    return ink(light, IVORY)


def tail_scan(tones, mask, frame, echoes):
    y, x = np.where(mask)
    if not len(x):
        return ink(np.zeros_like(PX), SILVER)
    scan = (frame % 22) / 21
    axis = PX + PY * .55
    visible_axis = axis[mask]
    beam_at = visible_axis.min() + scan * np.ptp(visible_axis)
    phase = axis - beam_at
    beam = np.exp(-(phase / 2.3) ** 2)
    fine = crest(PY * 1.42 + PX * .075, 10)
    texture = tones / 255
    light = mask * (fine * (.43 + texture * .26) + .09 + .60 * beam)
    light += blur(light, 2.0) * .52
    light += beam * blur(mask, 5) * .56
    for ghost, strength in echoes:
        light += ghost * fine * (~mask) * strength * .68
    return ink(light, SILVER)


def leg_heat(tones, mask, frame, echoes):
    depth, _ = distances(mask)
    history = sum(blur(ghost, 4.4) * strength for ghost, strength in echoes)
    temperature = blur(mask, 3.7) * .37 + np.minimum(depth / 9, 1) * .58
    temperature *= .66 + .34 * (tones / 255)
    temperature += history * .84
    contour = crest(temperature * 29 + .25 * np.sin(frame * .3), 13)
    light = blur(temperature, 3.3) * .48 + np.clip(temperature, 0, 1) ** 1.35 * .97
    light += contour * np.minimum(temperature * 3, .34)
    return ink(light, GOLD)


def waist_water(tones, mask, frame, echoes):
    if not mask.any():
        return ink(np.zeros_like(PX), SILVER)
    depth, outside = distances(mask)
    signed = outside - depth
    ripple_phase = signed * .94 - frame * .82 + np.sin(PY * .17 + frame * .15) * 1.05
    ripple = crest(ripple_phase, 9)
    reach = np.exp(-np.maximum(outside - 1, 0) / 10)
    reflected = (.34 + .56 * (tones / 255)) * mask
    light = ripple * reach * (.32 + reflected * .36) + reflected * .22
    light += blur(ripple * reach, 1.6) * .17
    light += np.exp(-((signed - .6) / 1.6) ** 2) * .22
    return ink(light, SILVER)


class PawSparks:
    def __init__(self, dots):
        self.dots = dots
        rng = np.random.default_rng(241)
        self.grains = rng.random(PX.shape)

    def draw(self, tones, mask, frame, echoes):
        halo = blur(mask, 3.1)
        wake = sum(blur(ghost, 3.2 + i) * strength for i, (ghost, strength) in enumerate(echoes))
        light = halo * .30 + wake * .29
        light += (wake > .025) * (self.grains > .93) * np.minimum(wake * 2.5, .47)
        canvas = ink(light, IVORY)
        self.dots.draw(canvas, tones, mask, frame, IVORY, 1.18)
        return canvas
