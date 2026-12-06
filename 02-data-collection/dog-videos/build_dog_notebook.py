import nbformat as nbf,json,shutil
from pathlib import Path
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis')
cells=[]
def md(s):cells.append(nbf.v4.new_markdown_cell(s.strip()))
def code(s):cells.append(nbf.v4.new_code_cell(s.strip()))
md('''# Workshop 2 — Dog behaviour: from videos to a searchable archive

**Research question:** How can visible posture, attention and interaction provide clues about what a dog might be communicating?

This is the second dataset in the same coursework as my dessert archive. It follows the tutor's Workshop 2 sequence: local dataset → manifest → CLIP → YOLO → SAM → YOLOE → CSV/JSON for Workshop 3. The adaptation is to sample **eight ordered frames from each of 300 distinct source video files**, rather than treating frames as 2,400 independent videos. Related takes and repeated dogs remain correlated observations; 300 files do not mean 300 independent animals or behavioural events.

I investigate observable cues and possible interpretations, not mind reading. There are no verified emotion or intention labels. Source titles, research-index questions and original dataset emotion names are not treated as ground truth. A similar-looking posture can have several meanings depending on the individual dog, preceding events and surrounding people or animals.''')
code('''# Must run before NumPy/PyTorch imports; prevents the OpenMP conflict encountered earlier.
import os
os.environ['MKL_THREADING_LAYER'] = 'SEQUENTIAL'
os.environ['OPENCV_FFMPEG_LOGLEVEL'] = '-8'
''')
md('''## How to run

Keep this notebook beside `dog_workshop.py`, `metadata.csv`, `videos/` and `workshop2_data/`. Restart the kernel, then run from top to bottom. Installation, downloads and recollection are not part of a normal rerun. Local checkpoints and hash-indexed CLIP/YOLO caches are reused; changed files invalidate their caches. Frame extraction and model code are in the readable companion [dog_workshop.py](dog_workshop.py).

This project has its own folders and model copies. It does not write to the dessert project. Full original videos are available offline; publication and redistribution rights vary by source and remain attached to each item.''')
md('## 0. Environment and setup')
code('''INSTALL_PACKAGES = False
if INSTALL_PACKAGES:
    %pip install "torch>=2.6" "pandas>=2.2" "numpy>=1.26" "pillow>=10" "matplotlib>=3.8" "opencv-python>=4.10" "transformers>=4.56,<6" "ultralytics>=8.4,<9" "tqdm>=4.66" "nbformat>=5" "nbclient>=0.10"
else:
    print('Using installed packages and locally cached model checkpoints.')''')
code('''from pathlib import Path
import json, gc
import numpy as np
import pandas as pd
import torch
from IPython.display import display, Markdown, Image as NotebookImage
import dog_workshop as work
ROOT = work.ROOT
DATA_DIR = work.DATA_DIR
OUTPUTS_DIR = work.OUTPUTS_DIR
DEVICE = work.DEVICE
print('Working directory:', ROOT)
print('Data directory:', DATA_DIR)
print('Model device:', DEVICE)
def show_saved(name):
    display(NotebookImage(filename=str(OUTPUTS_DIR / name)))''')
md('''## 1. Load the scraped/local video collection

The collection scripts queried public source metadata, downloaded candidates and recorded source URLs and licences. The selected collection combines research datasets and publicly accessible creator videos: Freiburg, InterPet4D, Mendeley, Wikimedia Commons and YouTube URLs indexed by Pawgaze. These are existing recordings selected into a new collection, not videos recorded by me. The Pawgaze index supplies discovery links; it does not confer a licence to the underlying YouTube videos.

Selection prioritised HD files, useful visible dog detail and varied settings. Automated screening used 12 samples per candidate; sampled visual review checked posture/head cues. Some large close-ups trigger the detector's edge-cut rule or miss the dog category. These were reviewed individually, with their exceptions retained rather than silently relabelled as technical passes. The final 300 were deduplicated by original event and file hash, with temporal visual fingerprints and group/channel caps. Every final video was decoded sequentially to the end. This is sampled visual review plus complete file validation, not a claim that every second was manually watched.

Freiburg stereo files use one eye only; the left view was deinterlaced with its display aspect preserved. Original source files remain in `candidates/`. Mendeley originals were copied unchanged. See `provenance/` for selection decisions and exclusions.''')
code('''manifest = work.load_manifest(verify_hashes=True)
display(manifest.groupby('source').agg(videos=('id','size'), minutes=('duration',lambda x: round(x.sum()/60,2))))
print('Distinct original videos:', len(manifest))
print('Distinct final hashes:', manifest.sha256.nunique())
print('Total duration, minutes:', round(manifest.duration.sum()/60,2))
print('Fully decoded:', manifest.full_decode_verified.sum())
display(manifest[['id','source','duration','width','height','pixel_aspect_ratio','source_url']].head())''')
code('''# STUDENT CHOICE: eight ordered samples balance coverage and CPU runtime.
# This is a fixed sampling design; short events between samples may be missed.
frames = work.extract_frames(manifest)
assert len(frames) == 300 * 8
display(frames[['id','video_id','sample_index','time_seconds']].head(8))
work.story_grid(manifest.head(3), frames, 'dataset_examples')
show_saved('dataset_examples.png')''')
md('''## 2. CLIP — text retrieval, video similarity and a PCA map

Use the same `openai/clip-vit-base-patch32` checkpoint as the tutor and dessert notebook. Each frame becomes a normalised 512-value feature vector. Average the eight vectors and normalise again to represent one original video. This preserves the dataset's unit of analysis but loses order; it is an image-based approximation of video content, not a trained action recogniser.

Cosine similarity is a ranking score. It is not an emotion probability, calibrated confidence, or proof that a phrase is true.''')
code('''clip_model, clip_processor = work.load_clip()
frame_embeddings, video_embeddings = work.compute_embeddings(frames, manifest, clip_model, clip_processor)
print('Frame feature matrix:', frame_embeddings.shape)
print('Video feature matrix:', video_embeddings.shape)
assert np.isfinite(video_embeddings).all()
assert np.allclose(np.linalg.norm(video_embeddings,axis=1),1,atol=1e-5)''')
code('''# STUDENT CHOICE 4: use descriptions that can be checked against visible cues.
TEXT_QUERIES = {
    'resting': 'a dog lying down resting',
    'person_attention': 'a dog looking up at a person or a treat',
    'sniffing': 'a dog with its nose down sniffing the ground',
}
retrieval_rows = []
for name, query in TEXT_QUERIES.items():
    results = work.search_videos(query, manifest, video_embeddings, clip_model, clip_processor, top_k=5)
    retrieval_rows.extend(results[['id','source','clip_similarity']].assign(query=query).to_dict('records'))
    print(query)
    display(results[['id','source','clip_similarity','source_url']])
    work.story_grid(results.head(3), frames, 'search_'+name)
    show_saved('search_'+name+'.png')
pd.DataFrame(retrieval_rows).to_csv(OUTPUTS_DIR/'text_search_results.csv',index=False)''')
code('''retrieval_checks = pd.read_csv(ROOT/'retrieval_spot_checks.csv',keep_default_na=False)
display(retrieval_checks)
print('These are illustrative visual checks, not benchmark accuracy or verified intention labels.')''')
md('''### What the inspected retrieval examples show

The top three rest results visibly show low/lying posture. Person-attention results include food/people but also an edited puppy-and-toy scene, so the precise cue is not consistently supported. For the nose-to-ground query, two inspected results show that posture, while `dog_0323` has its head raised in the inspected samples. This is a useful retrieval failure: a high relative similarity is not confirmation of the requested action. Two high-ranked sniffing leads also share a source/dog group, so they are not independent behavioural examples.''')
md('''### Interpretation: retrieval leads, not inferred feelings

The beginning, middle and end samples let me check whether the retrieved visual cue appears consistently. Looking toward a hand could reflect attention to food, a learned cue or social contact. Lying down may reflect rest, fatigue, avoidance, or a response to a cue. A nose near the ground supports a sniffing hypothesis, but sampled stills cannot confirm continuous sniffing or its motivation. Manual case notes below record what is visible and at least one alternative explanation.''')
code('''# STUDENT CHOICE 5: choose one original video; it is excluded from its own neighbours.
SELECTED_VIDEO_INDEX = 10
selected = manifest.iloc[[SELECTED_VIDEO_INDEX]]
print('Selected video:', selected.iloc[0].id)
work.story_grid(selected,frames,'similarity_selected')
show_saved('similarity_selected.png')
neighbours = work.nearest_videos(SELECTED_VIDEO_INDEX,manifest,video_embeddings)
cross_source = work.nearest_videos(SELECTED_VIDEO_INDEX,manifest,video_embeddings,cross_source=True)
display(neighbours[['id','source','clip_similarity']])
print('Cross-source comparison:')
display(cross_source[['id','source','clip_similarity']])
work.story_grid(cross_source.head(3),frames,'similarity_cross_source')
show_saved('similarity_cross_source.png')''')
code('''mapped, map_summary = work.map_and_bias(manifest, video_embeddings)
show_saved('dog_clip_map.png')
display(pd.Series(map_summary).to_frame('value'))''')
md('''### Interpretation: what may be driving similarity?

PCA reduces 512 dimensions to two and discards information. Distances in this map are approximate; apparent groups are not established behaviour or emotion categories. Colours identify source, so shared backgrounds, breed appearances and camera styles can be inspected as confounds.

The same-source nearest-neighbour rate is compared with the random-pair rate implied by source sizes. An excess is evidence of source association in the representation, not proof of a specific causal bias. Cross-source neighbours provide a useful counter-check. Multiple clips from the same dog are not independent animals; source/channel and dog-group fields are retained for any later held-out evaluation.''')
code('''display(Markdown(
    f"In this collection, **{map_summary['nearest_same_source_fraction']:.1%}** of nearest neighbours share a source, "
    f"compared with a **{map_summary['random_pair_same_source_baseline']:.1%}** random-pair baseline. "
    f"The two plotted components retain only **{map_summary['pca_variance_retained']:.1%}** of the feature variance. "
    "The strong separation of studio/Freiburg recording styles means this should be described as a visual archive map, not an emotion map. "
    "Background, repeated animals and acquisition style are plausible contributors; this comparison does not isolate their individual effects."
))''')
code('''profiles, frame_scores = work.prompt_profiles(frames,manifest,frame_embeddings,video_embeddings,clip_model,clip_processor)
display(profiles.highest_similarity_prompt.value_counts().to_frame('highest-scoring prompt, not verified behaviour'))
print('Small-margin videos (<0.015):',int((profiles.similarity_margin<.015).sum()))
show_saved('prompt_source_audit.png')
temporal_video_id = work.temporal_example(frames,frame_scores,profiles)
show_saved('temporal_prompt_example.png')
work.story_grid(manifest[manifest.id==temporal_video_id],frames,'temporal_example_frames',indices=(0,2,5,7))
show_saved('temporal_example_frames.png')''')
md('''### From cues to possible intention

The prompt bank describes posture and context. Its entries overlap: a dog can sit while looking at a person. The highest-scoring prompt is therefore a retrieval lead, not a mutually exclusive class. A small margin is displayed as ambiguous; **0.015 is a chosen display heuristic, not a validated threshold**. Prompt wording can change the ranking. The source heatmap describes this selected sample, not real-world behaviour prevalence.

The time plot shows changing *image–text similarity* over eight samples. It does not measure an emotion transition or tail-wag frequency. Creator videos may contain edits across different occasions, so the temporal illustration is selected from an original research recording instead. Even in an uncut clip, camera movement can change the scores. Resting, contact and attention are useful searchable observations, but inferring 'happy', 'guilty' or 'aggressive' from these outputs alone would exceed the evidence. The Dogs Trust guidance stresses whole-body cues, context and individual differences; for example, a wagging tail does not have one fixed meaning.''')
md('''## 3. YOLO — audit a closed vocabulary

Run the tutor's YOLO26 detector across all **2,400 sampled frames from 300 videos**. Detect dogs, people and contextual objects. Counts refer to detections in sampled frames: the same dog may be detected eight times or several dogs may be present. They are not numbers of unique animals. Person–dog co-occurrence supplies context; it does not establish friendliness, consent or the direction of communication.''')
code('''# Release CLIP before the segmentation models to keep CPU memory use modest.
del clip_model, clip_processor
gc.collect()
detections = work.run_yolo(frames)
manifest_enriched, yolo_summary = work.summarize_yolo(manifest,frames,detections)
display(pd.Series(yolo_summary['top_labels']).to_frame('sampled detections'))
display(pd.Series({k:v for k,v in yolo_summary.items() if k!='top_labels'}).to_frame('value'))
display(detections.head(10))''')
code('''detector_checks = work.detector_spot_checks(frames,detections)
show_saved('yolo_spot_checks.png')
display(detector_checks)
print('Detection coverage is not classification accuracy; this selected check does not estimate a dataset-wide error rate.')''')
code('''# Select a clear, fully framed dog with person context for all localisation demos.
demo = work.pick_demo(frames,detections)
print('Demo video / frame / timestamp:',demo['video_id'],demo['frame_id'],demo['time_seconds'])
from ultralytics import YOLO
from PIL import Image
yolo_demo_model = YOLO(str(work.CHECKPOINTS_DIR/'yolo26n.pt'))
yolo_demo_result = yolo_demo_model.predict(demo['local_path'],conf=.25,imgsz=640,device=DEVICE,verbose=False)[0]
Image.fromarray(yolo_demo_result.plot()[...,::-1]).save(OUTPUTS_DIR/'yolo_demo.png')
show_saved('yolo_demo.png')
del yolo_demo_model, yolo_demo_result
gc.collect()''')
md('''### Detector limitations

YOLO's COCO vocabulary includes dogs and people, but not the dog's private intention. Detection gaps may result from close-up framing, occlusion, unusual posture or multiple animals. The collection's visual reviews and the analysis detector serve different purposes: a missed dog in a sampled frame does not mean the original video contains no dog. No detector accuracy is claimed without independent annotations.''')
md('''## 4. SAM 2.1 — point and box segmentation

Use the same demonstration frame for a controlled comparison. A positive point at the detected dog's box centre provides a weak spatial prompt. The detected box is a stronger spatial prompt; it is model-assisted and can itself be wrong. SAM returns a region, not the meaning of that region or the dog's feelings. Compare the overlays against the actual silhouette, especially fur edges and overlap with people.''')
code('''sam_summary = work.sam_experiment(demo)
show_saved('sam_comparison.png')
display(pd.Series({k:v for k,v in sam_summary.items() if k.endswith('_fraction')}).to_frame('fraction of image pixels'))''')
md('''### SAM observation on `dog_0001_f02`

Both prompts select most of the standing dog's silhouette. The point mask covers about 28.7% of the image and the box mask about 29.4%. Small patches also leak onto the adjacent person's shoe/trouser region. The similar areas do not establish equal accuracy, and the larger box mask is not automatically better. No ground-truth segmentation or mask accuracy is claimed.''')
md('''## 5. YOLOE — project-specific object prompts

Use concrete nouns: **dog, person, dog leash, dog toy, food bowl**. These help localise visual context. Abstract prompts such as 'guilt' or 'love' would not provide grounded intention labels. Run this experiment on the same frame as SAM, so differences can be examined without changing the input.''')
code('''yoloe_summary = work.yoloe_experiment(demo)
show_saved('yoloe_demo.png')
display(pd.read_csv(OUTPUTS_DIR/'yoloe_detections.csv'))
print('Prompts:',yoloe_summary['prompts'])''')
md('''### YOLOE observation on the same frame

YOLOE localises dog and person separately in the inspected example. The concrete prompts describe objects and nearby context; neither the boxes nor the masks explain why the dog is standing there. Missing toy/leash/bowl predictions on this frame do not establish absence across the dataset. Comparing the outputs suggests useful ways to isolate a dog for later study, while the SAM leakage demonstrates why masks still require inspection.''')
md('''## 6. Optional video movement section — scope and adaptation

The tutor's optional dance example uses a human pose model trained on COCO human joints. Its nose, shoulders, elbows and other human keypoints cannot simply be interpreted as a dog's skeleton. I therefore do not run it on dogs or fabricate canine keypoints. This project preserves the video medium through ordered samples and temporal CLIP comparisons, while keeping the tutor's core four models. Canine pose tracking would be a later extension requiring an appropriate animal model and validation.

Eight samples can miss brief lip licking, tail movements and rapid changes. They also lose sound. Full playback and additional, denser observation are needed before discussing these cues in a specific clip.''')
md('''## 7. Export for the next workshop

Export 300 video items, their provenance, frame timestamps, CLIP retrieval leads, YOLO context, related-video IDs and cross-source related IDs. SAM and YOLOE masks cover **one documented frame**, not the entire dataset. `possible_intent` deliberately remains unestablished rather than turning a visual prompt into a mind-state label.''')
code('''items = work.export_interface(manifest,frames,video_embeddings,profiles,manifest_enriched)
assert len(items)==300
assert {x['id'] for x in items}==set(manifest.id)
assert all(x['id'] not in x['related_ids'] for x in items)
assert all(len(x['sampled_frames'])==8 for x in items)
print('Interface bundle:')
for path in sorted(OUTPUTS_DIR.iterdir()):print(' -',path.name)
print('Main interface file:',OUTPUTS_DIR/'items.json')''')
md('''## 8. Case notes, findings and limits

Read observable evidence before possible interpretations. These notes describe sampled visual inspection, not an animal behaviour diagnosis. No train/test accuracy, emotion prevalence or causal relation is claimed from this convenience sample.''')
code('''case_path = ROOT/'manual_case_notes.csv'
if case_path.exists():
    notes = pd.read_csv(case_path,keep_default_na=False)
    display(notes[['video_id','visible_cues','possible_interpretation_unverified','alternative_and_limit']])
else:
    print('No manual case notes supplied yet; model scores alone do not establish intention.')
display(Markdown(
    f"The archive contains **{len(manifest)} original videos** and **{len(frames)} sampled frames**. "
    f"YOLO detected a dog in at least one sample from **{yolo_summary['videos_with_dog_detected']}/300** videos. "
    f"Nearest neighbours share their source in **{map_summary['nearest_same_source_fraction']:.1%}** of cases, "
    f"versus a **{map_summary['random_pair_same_source_baseline']:.1%}** random-pair baseline. "
    "These results support a searchable archive of visible cues, while showing why appearance and recording context must be separated from claims about intention."
))''')
md('''### Answer to the research question

The methods can help locate videos containing rest-like posture, person-directed attention, nose-to-ground positions and social contact, and expose contextual objects. They organise evidence for a later interpretation. They do **not** establish what a dog truly wants or feels. A responsible next interface would show the original sequence, observable cues, possible interpretations, alternatives and uncertainty together.

This collection is selected for visible detail rather than representative sampling. Repeated dogs, creator styles, breed morphology, camera motion, captions, staged training and source imbalance can affect the representation. Source-provided emotional labels were intentionally not used for evaluation. Human review of brief samples cannot remove all ambiguity. Future validation would need independent, time-aligned behaviour annotations, a defined ethogram, multiple reviewers and splits by dog/source; it should evaluate observable behaviours before internal-state hypotheses.

### References and source attribution

- Tutor: *Workshop 2 — From Dataset to Searchable Archive*, provided course notebook; structure and methods adapted here.
- [CLIP](https://github.com/openai/CLIP), [checkpoint](https://huggingface.co/openai/clip-vit-base-patch32)
- [YOLO26](https://docs.ultralytics.com/models/yolo26/), [SAM 2](https://docs.ultralytics.com/models/sam-2/), [YOLOE](https://docs.ultralytics.com/models/yoloe/), [human pose task](https://docs.ultralytics.com/tasks/pose/)
- [Dogs Trust: understanding body language](https://www.dogstrust.org.uk/dog-advice/understanding-your-dog/body-language) — whole body, individual and context inform the interpretive limits.
- [Freiburg Stereo Ego-motion](https://lmb.informatik.uni-freiburg.de/resources/datasets/StereoEgomotion/)
- [InterPet4D](https://huggingface.co/datasets/ohicarip/interpet4d)
- [Mendeley canine recordings](https://data.mendeley.com/datasets/5g5hg9hrkv/1)
- [Pawgaze discovery index](https://huggingface.co/datasets/pawgaze/pawgaze)
- Wikimedia and original creator URLs, authors and per-item rights are in `metadata.csv`. Dataset/index terms do not override the rights in underlying media. Do not upload the raw collection publicly without appropriate rights.''')
nb=nbf.v4.new_notebook(cells=cells,metadata={'kernelspec':{'display_name':'Python 3 (ipykernel)','language':'python','name':'python3'},'language_info':{'name':'python','version':'3.13'}})
nbf.write(nb,R/'Dog Video Analysis.ipynb')
companion=Path(__file__).resolve().parent/'dog_workshop.py'
if not companion.exists():companion=R/'dog_workshop.py'
if companion.resolve()!=(R/'dog_workshop.py').resolve():shutil.copy2(companion,R/'dog_workshop.py')
print('Notebook ready',len(cells),'cells')
