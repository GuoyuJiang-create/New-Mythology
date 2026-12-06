import json,shutil,hashlib,csv,importlib.metadata
from pathlib import Path
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');W=Path(__file__).resolve().parent
P=R/'provenance';O=R/'workshop2_data/outputs'
meta=json.loads((R/'metadata.json').read_text(encoding='utf8'))
from collections import Counter
counts=Counter(x['source'] for x in meta)
for name in ['collect_dog_candidates.py','commons_dog_videos.py','download_mendeley_dogs.py','dog_new_sources.py','bulk_freiburg_dogs.py','bulk_interpet_dogs.py','best_interpet_views.py','youtube_dog_candidates.py','screen_dog_videos.py','make_dog_overviews.py','make_final_dog_storyboards.py','finalize_dog_collection.py','build_dog_notebook.py','execute_dog_notebook.py','write_dog_case_notes.py','write_dog_audit_notes.py','verify_and_document_dogs.py','package_dog_homework.py']:
    shutil.copy2(W/name,R/'scripts'/name)
packages=['torch','numpy','pandas','pillow','matplotlib','opencv-python','transformers','ultralytics','tqdm','nbformat','nbclient','ipykernel','notebook','nbconvert','requests','imageio-ffmpeg']
versions={}
for name in packages:
    try:versions[name]=importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:pass
(R/'requirements.txt').write_text('\n'.join(f'{k}=={v}' for k,v in versions.items())+'\n')
status={'final_original_videos':300,'offline_files_verified':300,'sampled_analysis_frames':2400,'total_duration_minutes':sum(x['duration'] for x in meta)/60,'sources':dict(counts),'exact_duplicate_hashes':0,'visual_review_scope':'Sampled frames, not every second manually watched','container_count_exceptions':sum(bool(x['container_frame_count_note']) for x in meta),'intent_labels':'No verified intention/emotion labels','notebook':'Dog Video Analysis.ipynb','analysis_outputs':'workshop2_data/outputs','execution_report':'execution_report.json'}
(R/'collection_status.json').write_text(json.dumps(status,indent=2),encoding='utf8')
sources='\n'.join(f'- {source}: **{n} videos**' for source,n in counts.items())
(R/'README.md').write_text(f'''# Workshop 2: Dog behaviour video archive

## Open this first

Open **Dog Video Analysis.ipynb** in Jupyter. Use **Restart Kernel and Run All Cells**. Start with the environment cell before importing NumPy/PyTorch. The notebook follows the tutor and dessert structure; `dog_workshop.py` contains its readable companion functions. Original collection scripts are in `scripts/`. The dessert project is not modified.

## Collection

There are **300 distinct source video files**, all stored offline in `videos/` and indexed by `metadata.csv` / `metadata.json`. Total duration: **{status['total_duration_minutes']:.1f} minutes**. Individual clips are not split to inflate the count. Known alternate camera views of the same event count once. Related takes and repeated dogs remain correlated; this is not a claim of 300 independent animals/events. Full sequential decoding and SHA256 verification precede analysis. Some original containers overstate their frame counts; those received an independent error-failing FFmpeg decode and are documented in the metadata.

{sources}

`candidates/` holds additional original downloads and rejected/reserve candidates; these are **not** the final dataset. `provenance/` records source metadata, sampled visual review, automated screening, selection exclusions and full decode validation. Review was based on sampled frames rather than full manual viewing of every clip.

Video IDs remain stable during quality replacements, so numbering has gaps. The final `videos/` folder and final metadata contain exactly 300 items. `excluded_final/` retains replaced copies outside the final dataset. Final eight-frame contact sheets are in `review/final_storyboards/`; illustrative retrieval and detector checks are in `retrieval_spot_checks.csv` and `detection_spot_checks.csv`.

Freiburg packed stereo was converted into one deinterlaced eye with pixel aspect ratio 2:1. The analysis corrects display geometry before image models. Mendeley original bytes are unchanged; original copies remain available for all sources. Source-provided emotion categories and YouTube titles are not ground-truth behavioural annotations.

## Analysis

- Eight ordered frames per original video: **2,400 sampled frames**.
- CLIP frame features and mean video features; three text retrieval experiments; video neighbours including cross-source comparisons; PCA map and source association audit.
- Descriptive posture/context prompt scores and a temporal example. Scores are not probabilities, and overlapping prompts are not true behaviour classes.
- YOLO across all sampled frames, with dog/person coverage and contextual object summaries.
- SAM point-versus-box comparison and YOLOE concrete object prompts on one documented frame.
- The tutor's optional human pose model is not used as a dog skeleton model.
- Interface export: `workshop2_data/outputs/items.json`, containing 300 videos and timestamped frames.
- Case notes: `manual_case_notes.csv`; report: `research_notes.md`; run result: `execution_report.json`.

## Research interpretation

The question concerns possible communication inferred from visible cues and context. The output is an organised archive for interpretation, not a validated dog emotion/intent predictor. Cues and possible interpretations are separated, with alternative explanations and uncertainty. Sampling can miss brief gestures and discards audio. Repeated dogs, source backgrounds, camera motion, breed appearance, staged training, captions and selection bias remain limitations.

## Rights and hand-in

Per-item source URLs, authors, licence information and transformations are preserved. Research-index licences do not override rights in the underlying creator videos. Some source videos have no explicit reusable licence. This private coursework download does not grant public redistribution rights. Upload the notebook, code, metadata and permitted outputs to the course GitHub group; do not publish raw creator videos without the appropriate rights. Mendeley is CC BY-NC-ND, InterPet is CC BY-NC, Wikimedia varies by file, and Freiburg is research-use material. Review those source terms before any distribution.

## Re-running and portability

The normal notebook uses local checkpoints and cached features. Recollection is a separate operation; do not rerun network collection scripts just to view the work. Collection scripts stop on authentication/rate-limit challenges. `requirements.txt` records the installed environment. The companion module resolves the project folder beside itself; existing video/frame paths in CSV files are absolute for this computer. If moving the whole project, regenerate/rebase those path columns before running. SHA-indexed caches prevent embeddings from silently attaching to a different video order.
''',encoding='utf8')
print(json.dumps(status,indent=2))
