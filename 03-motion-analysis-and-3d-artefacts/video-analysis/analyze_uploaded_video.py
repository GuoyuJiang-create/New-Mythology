"""Build a synchronized preview atlas from a locally uploaded dog video."""

import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


HERE = Path(__file__).resolve().parent
FPS = 10
PREVIEW_SECONDS = 8


def update(state, **details):
    print(json.dumps(dict(state=state, **details), ensure_ascii=True), flush=True)


def normalize(ffmpeg, source, output, start=None):
    seek = [] if start is None else ["-ss", f"{start:.2f}"]
    duration = [] if start is None else ["-t", str(PREVIEW_SECONDS)]
    subprocess.run(
        [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
         "-protocol_whitelist", "file,pipe", *seek, "-i", str(source), *duration,
         "-map", "0:V:0", "-an", "-sn", "-dn",
         "-vf", f"fps={FPS},scale=640:360:force_original_aspect_ratio=decrease:"
                "force_divisible_by=2,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1",
         "-threads", "3", "-c:v", "libx264", "-preset", "ultrafast",
         "-pix_fmt", "yuv420p", str(output)],
        check=True,
    )


def choose_excerpt(proxy, detector):
    import cv2

    stream = cv2.VideoCapture(str(proxy))
    frame = 0
    total = max(1, int(stream.get(cv2.CAP_PROP_FRAME_COUNT)))
    try:
        while stream.grab():
            if frame % 3 == 0:
                ok, image = stream.retrieve()
                if ok:
                    dogs = detector(image, imgsz=640, classes=[16], conf=.17, verbose=False)[0].boxes
                    if len(dogs):
                        start = max(0, frame / FPS - .3)
                        return min(start, max(0, total / FPS - PREVIEW_SECONDS))
            if frame % 30 == 0:
                update("scanning", progress=15 + round(10 * frame / total))
            frame += 1
        return None
    finally:
        stream.release()


def analyze(source, output, config):
    import torch
    from ultralytics import YOLO
    from render_dog_sample import render
    from segment_dog_sample import extract
    from measure_head import save_head
    from measure_tail import save_tail
    from measure_legs import save_legs
    from measure_waist import save_waist
    from measure_paws import save_paws

    torch.set_num_threads(5)
    ffmpeg = config["ffmpeg"]
    checkpoints = Path(config["checkpoints"])
    with TemporaryDirectory(dir=output.parent, prefix=".analysis-") as temp:
        temp = Path(temp)
        raw, clip = temp / "proxy.mp4", temp / "clip.mp4"
        masks, atlas = temp / "masks.npz", temp / "atlas.mp4"
        update("decoding", progress=5)
        normalize(ffmpeg, source, raw)
        update("scanning", progress=15)
        detector = YOLO(checkpoints / "yolo26n.pt")
        start = choose_excerpt(raw, detector)
        if start is None:
            update("no-dog", progress=100)
            return
        normalize(ffmpeg, raw, clip, start)
        update("segmenting", progress=25)
        if not extract(clip, checkpoints, masks, 0, None, detector,
                       lambda ratio: update("segmenting", progress=25 + round(ratio * 40))):
            update("no-dog", progress=100)
            return
        update("posing", progress=67)
        environment = dict(os.environ, PYTHONPATH=config["posePackages"])
        pose = temp / "pose.h5"
        subprocess.run([config["posePython"], str(HERE / "estimate_video_pose.py"), str(masks), str(pose)],
                       env=environment, check=True, stdout=sys.stderr)
        update("rendering", progress=88)
        head_track = temp / "head-track.json"
        tail_track = temp / "tail-track.json"
        leg_track = temp / "leg-track.json"
        waist_track = temp / "waist-track.json"
        paw_track = temp / "paw-track.json"
        head_samples = save_head(masks, pose, head_track)
        tail_samples = save_tail(masks, pose, tail_track)
        leg_samples = save_legs(masks, pose, leg_track)
        waist_samples = save_waist(masks, pose, waist_track)
        paw_samples = save_paws(masks, pose, paw_track)
        counts = render(masks, pose, Path(ffmpeg), atlas, upload=True)
        head_track.replace(output.with_suffix(".head.json"))
        tail_track.replace(output.with_suffix(".tail.json"))
        leg_track.replace(output.with_suffix(".legs.json"))
        waist_track.replace(output.with_suffix(".waist.json"))
        paw_track.replace(output.with_suffix(".paws.json"))
        atlas.replace(output)
        update("ready", progress=100, available=[name for name, count in counts.items() if count],
               start=start, previewSeconds=PREVIEW_SECONDS, headSamples=head_samples,
               tailSamples=tail_samples, legSamples=leg_samples, waistSamples=waist_samples,
               pawSamples=paw_samples)


if __name__ == "__main__":
    source, output, config_path = map(Path, sys.argv[1:4])
    config = json.loads(config_path.read_text(encoding="utf-8-sig"))
    os.environ["YOLO_CONFIG_DIR"] = str(HERE)
    analyze(source, output, config)
