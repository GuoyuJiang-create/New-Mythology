# Video collection and analysis scripts

The project catalogue records the source URLs and selection history. The collection scripts live here, and the analysis functions are in [dog_workshop.py](../../01-notebooks-role-assignment-and-dog-video-analysis/dog-video-analysis/dog_workshop.py).

The scripts resolve their working directory relative to the project. Install the [collection dependencies](collection_requirements.txt) for recollection and place the original provenance and source indexes in the dataset layout described in the repository README. The Mendeley collector also uses its source index at provenance/mendeley_files.json.

The executed archive was validated against its recorded dataset hashes. To reproduce the study with a local copy or an updated environment, run the notebook from a fresh kernel and regenerate the execution report. The collection scripts are unnecessary for inspecting an existing dataset.
