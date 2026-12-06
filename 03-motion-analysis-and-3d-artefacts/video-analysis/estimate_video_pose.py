"""Use the existing SuperAnimal model on the same dog silhouette as the renderer."""

from pathlib import Path
import sys

import deeplabcut
from deeplabcut.pose_estimation_pytorch.apis.utils import get_inference_runners
from deeplabcut.pose_estimation_pytorch.config.pose import PoseConfig
import numpy as np
import pandas as pd
import torch


def estimate(source, target):
    torch.set_num_threads(4)
    clip = np.load(source)
    config = PoseConfig.build_for_superanimal_inference(
        "superanimal_quadruped", model_name="rtmpose_s",
        detector_name="fasterrcnn_mobilenet_v3_large_fpn", max_individuals=1, device="cpu",
    )
    snapshot = Path(deeplabcut.__file__).parent / "modelzoo/checkpoints/superanimal_quadruped_rtmpose_s.pt"
    names = config["metadata"]["bodyparts"]
    runner, _ = get_inference_runners(config, snapshot, max_individuals=1, num_bodyparts=len(names),
                                      num_unique_bodyparts=0, batch_size=8, device="cpu")
    def images_with_boxes():
        for image, dog in zip(clip["images"], clip["dogs"]):
            y, x = np.where(dog)
            boxes = [[x.min(), y.min(), x.max() + 1, y.max() + 1]] if len(x) else []
            yield image[:, :, ::-1].copy(), {
                "bboxes": np.asarray(boxes, dtype=np.float32).reshape(-1, 4),
                "bbox_scores": np.ones(len(boxes), dtype=np.float32),
            }

    predictions = runner.inference(images_with_boxes())
    columns = pd.MultiIndex.from_product(
        [["SuperAnimal"], ["animal0"], names, ["x", "y", "likelihood"]],
        names=["scorer", "individuals", "bodyparts", "coords"],
    )
    values = [item["bodyparts"].reshape(-1) for item in predictions]
    pd.DataFrame(values, columns=columns).to_hdf(target, key="df_with_missing")


if __name__ == "__main__":
    estimate(*map(Path, sys.argv[1:3]))
