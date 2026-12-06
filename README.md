# New Mythology

New Mythology imagines dogs as officials in a celestial court. A birth chart assigns an office. Measurements of the dog's movements generate forms that can reshape the objects associated with that office.

## 01 · Celestial Role Assignment Handbook and Dog Video Analysis

- [Celestial Role Assignment Handbook](01-notebooks-role-assignment-and-dog-video-analysis/Celestial%20Role%20Assignment%20Handbook.ipynb) documents the rules used to assign a rank, ministry and office from three birth pillars. The notebook contains its calibration data and worked examples.
- [Dog Video Analysis](01-notebooks-role-assignment-and-dog-video-analysis/dog-video-analysis/Dog%20Video%20Analysis.ipynb) documents frame sampling, archive search and visual analysis. [The Python companion](01-notebooks-role-assignment-and-dog-video-analysis/dog-video-analysis/dog_workshop.py) contains the implementation.

## 02 · Data collection and indexing

- [Dog video collection and screening](02-data-collection/dog-videos/) includes the acquisition, validation, selection and indexing scripts.
- [Celestial artefact references](02-data-collection/office-images/) contains the image-indexing and tracing scripts.

## 03 · Motion analysis, 3D forms and interaction

- [Birth chart and appointment interface](03-motion-analysis-and-3d-artefacts/interface/appointment/) contains the calendar conversion, appointment engine and display routines used by the interactive project.
- [Movement measurements from uploaded video](03-motion-analysis-and-3d-artefacts/video-analysis/) follows the detection, segmentation and pose-estimation workflow, then measures the five body parts.
- [Growth rules and reshaping](03-motion-analysis-and-3d-artefacts/interface/motion/) contains the shared time axis, five procedural form rules and contact-driven crown deformation.
- [Jiaomu Jiao artefact modelling](03-motion-analysis-and-3d-artefacts/artefact-modelling/jiaomu-jiao/) contains the Blender generator and reference notes.
- [Interface entry point](03-motion-analysis-and-3d-artefacts/interface/index.html) shows how the steps connect. The linked visual assets and test footage are part of the separate dataset package.

## Running the work locally

The appointment notebook runs in Jupyter with Matplotlib. To rerun the dog analysis, install its [dependencies](01-notebooks-role-assignment-and-dog-video-analysis/dog-video-analysis/requirements.txt), place metadata.csv, videos/ and workshop2_data/ beside the notebook, and rebase any dataset paths to the local copy.

The interface runs locally with node 03-motion-analysis-and-3d-artefacts/interface/start-preview.cjs and is served at http://127.0.0.1:8768/. It requires the media and 3D assets at the paths referenced by the interface. New uploads additionally require a local [video-analysis runtime configuration](03-motion-analysis-and-3d-artefacts/video-analysis/video-analysis-runtime.example.json), Python, the relevant model checkpoints and FFmpeg.
