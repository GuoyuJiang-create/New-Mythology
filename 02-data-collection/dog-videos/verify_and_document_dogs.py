import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import json,hashlib,csv,shutil
from pathlib import Path
import pandas as pd,numpy as np,nbformat
from PIL import Image
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');D=R/'workshop2_data';O=D/'outputs';P=R/'provenance'
def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
manifest=pd.read_csv(R/'metadata.csv',keep_default_na=False);frames=pd.read_csv(D/'frames.csv',keep_default_na=False)
items=json.loads((O/'items.json').read_text(encoding='utf8'));report=json.loads((R/'execution_report.json').read_text())
assert report.get('success') is True and report['error_outputs']==0
assert report['metadata_sha256']==digest(R/'metadata.csv') and report['companion_sha256']==digest(R/'dog_workshop.py')
assert len(manifest)==300==len(items)==len(list((R/'videos').glob('*.mp4')))
assert len(frames)==2400 and frames.id.is_unique and frames.groupby('video_id').size().eq(8).all()
assert set(frames.video_id)==set(manifest.id)=={x['id'] for x in items}
assert manifest.sha256.nunique()==300 and manifest[['width','height']].min(axis=1).ge(720).all()
for uid,group in frames.groupby('video_id'):
    assert group.sample_index.tolist()==list(range(8))
    assert np.diff(group.time_seconds).min()>0
    assert group.time_seconds.max()<manifest.set_index('id').loc[uid,'duration']+.05
for row in frames.itertuples():assert digest(row.local_path)==row.sha256
for row in manifest.itertuples():assert digest(row.local_path)==row.sha256
features=np.load(O/'clip_frame_embeddings.npy');pooled=np.load(O/'clip_video_embeddings.npy')
assert features.shape==(2400,512) and pooled.shape==(300,512)
assert np.isfinite(features).all() and np.isfinite(pooled).all()
expected=features.reshape(300,8,512).mean(axis=1);expected/=np.linalg.norm(expected,axis=1,keepdims=True)
assert np.allclose(expected,pooled,atol=1e-6)
assert frames.video_id.tolist()==[uid for uid in manifest.id for _ in range(8)]
idx=json.loads((O/'clip_embedding_index.json').read_text());assert idx==frames[['id','sha256']].to_dict('records')
detections=pd.read_csv(O/'detections.csv');frame_lookup=frames.set_index('id')
assert set(detections.frame_id)<=set(frames.id)
assert detections.confidence.between(0,1).all()
for x in detections.itertuples():
    f=frame_lookup.loc[x.frame_id];assert x.video_id==f.video_id and abs(x.time_seconds-f.time_seconds)<1e-5
byid={x['id']:x for x in items}
for x in items:
    assert len(x['related_ids'])==len(set(x['related_ids']))==5 and x['id'] not in x['related_ids']
    assert all(n in byid and byid[n]['source']!=x['source'] for n in x['cross_source_related_ids'])
    assert len(x['sampled_frames'])==8 and Path(x['local_path']).is_file()
assert sum(bool(x.get('reviewed_visible_cues')) for x in items)==8
audit=json.loads((P/'final_visual_audit.json').read_text());assert audit['final_metadata_sha256']==digest(R/'metadata.csv') and set(audit['reviewed_final_ids'])==set(manifest.id)
nb=nbformat.read(R/'Dog Video Analysis.ipynb',as_version=4)
code=[c for c in nb.cells if c.cell_type=='code'];assert [c.execution_count for c in code]==list(range(1,len(code)+1))
assert not [o for c in code for o in c.outputs if o.output_type=='error']
baseline=P/'dessert_protected_before_dog.json'
if not baseline.exists():baseline=Path('dessert_protected_before_dog.json')
protected=json.loads(baseline.read_text());assert all(digest(p)==h for p,h in protected.items())
# Archive stale sample files from replaced candidates; leave the final frames directory unambiguous.
active={Path(x).name for x in frames.local_path};archive=D/'excluded_frames';archive.mkdir(exist_ok=True)
for path in (D/'frames').glob('*.jpg'):
    if path.name not in active:
        target=archive/path.name
        assert path.resolve().parent==(D/'frames').resolve() and target.resolve().parent==archive.resolve()
        shutil.move(str(path),str(target))
assert len(list((D/'frames').glob('*.jpg')))==2400
checks={'final_videos':300,'frames':2400,'all_file_hashes_verified':True,'all_frame_video_timestamps_join_correctly':True,'CLIP_pooling_alignment_verified':True,'interface_items':300,'case_notes_in_interface':8,'notebook_cells':len(nb.cells),'executed_code_cells':len(code),'error_outputs':0,'final_execution_bound_to_data_and_code':True,'dessert_protected_files_unchanged':len(protected),'source_metadata_sha256':digest(R/'metadata.csv'),'companion_sha256':digest(R/'dog_workshop.py'),'notebook_sha256':digest(R/'Dog Video Analysis.ipynb')}
(R/'final_quality_report.json').write_text(json.dumps(checks,indent=2),encoding='utf8')
summary=json.loads((O/'map_summary.json').read_text());y=json.loads((O/'yolo_summary.json').read_text());sam=json.loads((O/'sam_summary.json').read_text());profiles=pd.read_csv(O/'clip_prompt_profiles.csv')
source_counts=manifest.source.value_counts().to_dict();minutes=manifest.duration.sum()/60
(R/'research_notes.md').write_text(f'''# Dog behaviour: findings from Workshop 2

The useful result is a searchable archive of observable cues, rather than a validated emotion classifier. Posture and surrounding people/objects supply leads for interpretation. The same cue can support competing explanations; the exported data therefore separates visual-model scores, reviewed visible cues, tentative hypotheses and alternatives.

## Dataset and design

There are 300 distinct source video files, totalling {minutes:.1f} minutes. All final files are available offline, unique by SHA256, and completely decoded. Known duplicate camera views are counted once. Related takes/repeated dogs are still correlated, so the unit is a source video file, not an independent animal or independent emotional episode. The final eight evenly spaced samples from each video were visually reviewed in contact sheets; that is not full manual viewing of every second. Multiple weak/montage/advert/repeated items were replaced, with exclusions retained.

Source counts: {json.dumps(source_counts,ensure_ascii=False)}. Sources were programmatically queried/downloaded and then curated; the recordings themselves were made by their original authors. Per-item attribution, rights, source links, hashes and transformations remain in metadata.csv.

The tutor's core sequence is preserved: local collection → manifest → CLIP → YOLO → SAM → YOLOE → CSV/JSON. Eight frames represent each source video (2,400 analysis frames), while original videos remain the dataset. CLIP frame features are averaged and normalised per video. The human dance pose checkpoint is not repurposed as a canine skeleton detector.

## Retrieval: useful leads and an inspected failure

Three concrete queries concern lying/resting posture, attention toward a person/treat, and nose-to-ground posture. The displayed top-three rest examples visibly lie low. Person-attention results include plausible food/social contexts, but an edited puppy/toy example does not consistently show the precise upward-looking cue. For the sniffing query, dog_0246 and dog_0182 show nose-to-ground posture in inspected samples, whereas dog_0323 stands with its head raised. The latter is an informative retrieval failure. Three sampled frames per displayed result were checked; these illustrative checks are not a dataset-wide accuracy estimate. Two sniffing leads share a source/dog group, further limiting their independence.

## The strongest quantitative finding: source association

The nearest neighbour shares the video's source in {summary['nearest_same_source_fraction']:.1%} of cases, compared with a {summary['random_pair_same_source_baseline']:.1%} random-pair baseline based on source sizes. The PCA figure also separates studio and outdoor acquisition styles. The two plotted components retain {summary['pca_variance_retained']:.1%} of feature variance, so the map is additionally lossy. This supports strong source association, not a proof that background alone causes it. Repeated dogs, breed appearance, framing, captions and recording conditions may contribute. Cross-source neighbours were exported as a counter-check. The map must not be named an emotion map.

## Descriptive prompts and time

Ten overlapping posture/context prompts provide retrieval leads, not mutually exclusive action classes. {int((profiles.similarity_margin<.015).sum())}/300 videos have a top-two similarity margin below the chosen 0.015 display threshold. The threshold is not calibrated or validated. A video can contain several behaviours, and mean frame features lose their order. A temporal illustration from an original research recording shows changing visual prompt scores; camera movement and changing posture can both contribute. Creator footage may be edited across occasions, so cuts must not be interpreted as spontaneous emotional transitions. Brief gestures and sound are not captured by this design.

## Detection and localisation

YOLO produced {y['total_sampled_detections']:,} sampled-frame detections. A dog was detected in at least one sample from {y['videos_with_dog_detected']}/300 videos; dog detections cover {y['dog_sample_frame_coverage']:.1%} of the 2,400 sampled frames. {y['videos_with_person_and_dog_same_sample']} videos have at least one sampled dog/person co-occurrence. These are coverage/context figures, not detector accuracy or counts of unique animals. Spot checks show two confident dog-to-cat confusions (white dog close-ups) and one genuine contextual cat on a piano. Therefore the {y['top_labels'].get('cat',0)} cat detections cannot simply be interpreted as 119 real cats, nor can all be dismissed as errors. Selected checks do not estimate an overall error rate.

On frame {sam['frame_id']}, SAM point/box masks cover {sam['point_image_fraction']:.1%}/{sam['box_image_fraction']:.1%} of the image. Both select most of the dog, with visible leakage onto the nearby person's footwear/trouser region. Larger area is not automatically a better mask. YOLOE separately localises dog/person on the same frame with concrete object prompts. SAM/YOLOE are one-frame demonstrations; no dataset-wide segmentation accuracy is claimed.

## Possible intentions, with alternatives

Eight case notes distinguish what is visibly present from what it might mean: side-lying/contact; attention to a hand; possible scent investigation; low/rest-like posture with raised head; a posture change; close dog–dog interaction; repeated rises toward a person; and ball manipulation. Alternatives include trained cues, food expectation, camera/handler movement, high arousal or another situational response. These are AI-assisted visual interpretations of sampled frames, not expert ground truth or validated internal-state labels. They are exported into the corresponding eight items alongside their alternatives; other items are not assigned invented intention labels.

The interpretive framework follows [Dogs Trust's body-language guidance](https://www.dogstrust.org.uk/dog-advice/understanding-your-dog/body-language): whole-body cues, context and individual differences matter. A single cue such as tail movement does not have one fixed interpretation. This project does not diagnose or direct handling of a real dog.

## What is ready for the next workshop

items.json contains 300 source videos, provenance, timestamped samples, retrieval leads, related IDs, cross-source neighbours and the eight reviewed case hypotheses/alternatives. The source scripts, data tables, figures, masks and model manifest accompany the executed notebook. A later interface can show evidence, a possible interpretation, alternatives and uncertainty together. Any future evaluation should begin with independently annotated observable behaviours, multiple reviewers and splits by individual dog/source, before making claims about internal states.
''',encoding='utf8')
(R/'验收说明.md').write_text(f'''# 第二份作业：狗狗行为视频

分析笔记本为 **Dog Video Analysis.ipynb**。

## 怎么打开

双击同文件夹的 **Open_Dog_Notebook.bat**，会在单独端口打开这份 Jupyter。也可以先打开 **Dog Video Analysis.html** 阅读已保存的结果，不需要运行代码。

## 这份做了什么

- 300 条离线视频，约 **{minutes:.1f} 分钟**；没有把抽帧图片当作 2,400 条视频。
- 每条取 8 个按时间排列的画面，使用老师的 CLIP、YOLO、SAM、YOLOE 流程。
- 做了文字找视频、相似视频、二维分布图、来源偏差检查、画面里的狗/人和物品统计，以及分割对比。
- 写了 8 个「看到了什么 → 可能想表达什么 → 还有什么解释」的案例，并接入下一次课可用的 JSON。

## 最值得看的发现

**相似画面不等于相似心情。** 最相似的视频中，约 {summary['nearest_same_source_fraction']:.1%} 来自同一来源，随机配对基准约 {summary['random_pair_same_source_baseline']:.1%}。拍摄环境、重复的狗狗和画面风格都会影响结果。

检索有找到符合描述的画面，也有失败例子：搜「鼻子贴近地面嗅闻」时，有一条结果在检查的画面里其实是抬头站着的。所以我们把这些结果当成值得继续看的线索，不把模型分数当成狗真实的想法。

## 怎样验收

1. 先看 notebook 的第 1 部分：数据来源、300 条视频和 2,400 帧。
2. 看第 2 部分：三组搜索结果、来源地图和时间变化示例。
3. 看 YOLO 的猫/狗误检对照，再看 SAM 和 YOLOE。
4. 最后看 8 个案例和结论。所有「可能的意图」旁边都保留替代解释。

可以选择 **Restart Kernel and Run All Cells** 从头运行；模型和特征已经保存在本地，会复用经过索引检查的缓存。第一次那份甜点 notebook、清单和主要输出的 {len(protected)} 个受保护文件，哈希均确认没有改变。

## 文件在哪里

- `videos/`：最终 300 条视频；编号有空缺是因为质量替换保留了原 ID。
- `metadata.csv`：每条视频的来源、授权信息、时长、哈希和路径。
- `workshop2_data/outputs/`：分析表格、图片、分割掩码和 `items.json`。
- `research_notes.md`：完整英文分析说明。
- `final_quality_report.json`：最终校验记录；`execution_report.json`：从新内核运行的结果。
- `candidates/`、`excluded_final/` 和 `workshop2_data/excluded_frames/`：候选/淘汰存档，不计入最终 300 条。

素材的使用条件随来源不同，已逐条记录。交 GitHub 时先交 notebook、代码、元数据及允许分享的输出；原始创作者视频不默认具备公开再分发许可。
''',encoding='utf8')
launcher='@echo off\r\ncd /d "%~dp0"\r\nset "MKL_THREADING_LAYER=SEQUENTIAL"\r\nset "YOLO_CONFIG_DIR=%~dp0workshop2_data\\ultralytics_config"\r\npython -m notebook "Dog Video Analysis.ipynb" --notebook-dir="%~dp0." --port=8890 --port-retries=20\r\npause\r\n'
(R/'Open_Dog_Notebook.bat').write_bytes(launcher.encode('ascii'))
from nbconvert import HTMLExporter
exporter=HTMLExporter(template_name='lab');body,_=exporter.from_notebook_node(nb)
(R/'Dog Video Analysis.html').write_text(body,encoding='utf8')
print(json.dumps(checks,indent=2))
