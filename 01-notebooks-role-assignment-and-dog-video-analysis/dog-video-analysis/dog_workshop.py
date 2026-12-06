"""Workshop 2 methods, adapted to eight ordered frames per original dog video.
No emotion classifier or human-pose-to-dog substitution is used.
"""
import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
os.environ['OPENCV_FFMPEG_LOGLEVEL']='-8'
from pathlib import Path
import json,hashlib,shutil,concurrent.futures
import cv2,numpy as np,pandas as pd,torch
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image
from tqdm.auto import tqdm
ROOT=Path(__file__).resolve().parent
DATA_DIR=ROOT/'workshop2_data';OUTPUTS_DIR=DATA_DIR/'outputs';FRAMES_DIR=DATA_DIR/'frames';CHECKPOINTS_DIR=DATA_DIR/'checkpoints'
for p in (DATA_DIR,OUTPUTS_DIR,FRAMES_DIR,CHECKPOINTS_DIR):p.mkdir(parents=True,exist_ok=True)
# Isolate Ultralytics configuration so the dessert project's global runs/weights
# defaults are never used for new files in this project.
os.environ['YOLO_CONFIG_DIR']=str(DATA_DIR/'ultralytics_config')
os.environ['YOLO_AUTOINSTALL']='false'
DEVICE='cpu';torch.set_num_threads(4);cv2.setNumThreads(1)
PROMPTS={
 'lying_resting':'a photograph of a dog lying down resting',
 'sitting':'a photograph of a dog sitting upright',
 'standing':'a photograph of a dog standing on four legs',
 'walking_running':'a photograph of a dog walking or running',
 'sniffing_ground':'a photograph of a dog with its nose down sniffing the ground',
 'toy_play':'a photograph of a dog playing with a toy',
 'dog_interaction':'a photograph of dogs interacting with each other',
 'person_contact':'a photograph of a person petting or touching a dog',
 'person_attention':'a photograph of a dog looking up at a person or a treat',
 'eating_drinking':'a photograph of a dog eating or drinking from a bowl'}

def digest(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for block in iter(lambda:f.read(8*1024*1024),b''):h.update(block)
    return h.hexdigest()

def load_manifest(verify_hashes=False):
    manifest=pd.read_csv(ROOT/'metadata.csv',keep_default_na=False)
    assert len(manifest)==300 and manifest.id.is_unique and manifest.sha256.is_unique
    assert manifest.full_decode_verified.astype(str).str.lower().eq('true').all()
    assert all(Path(p).is_file() for p in manifest.local_path)
    if verify_hashes:
        for r in tqdm(manifest.itertuples(),total=300,desc='Verify video hashes'):assert digest(r.local_path)==r.sha256
    return manifest

def extract_frames(manifest):
    index_path=DATA_DIR/'frame_index.json';csv_path=DATA_DIR/'frames.csv'
    expected={'samples_per_video':8,'version':1,'videos':manifest[['id','sha256','pixel_aspect_ratio']].to_dict('records')}
    prior_index=json.loads(index_path.read_text(encoding='utf8')) if index_path.exists() else {}
    prior_videos={x['id']:x for x in prior_index.get('videos',[])} if prior_index.get('version')==1 else {}
    prior_frames=pd.read_csv(csv_path,keep_default_na=False) if csv_path.exists() else pd.DataFrame()
    if index_path.exists() and json.loads(index_path.read_text(encoding='utf8'))==expected and csv_path.exists():
        table=pd.read_csv(csv_path,keep_default_na=False)
        if len(table)==2400 and all(Path(p).exists() for p in table.local_path):return table
    def one(row):
        old=prior_videos.get(row.id)
        if old and old['sha256']==row.sha256 and old['pixel_aspect_ratio']==row.pixel_aspect_ratio and len(prior_frames):
            existing=prior_frames[prior_frames.video_id==row.id]
            if len(existing)==8 and all(Path(f.local_path).exists() and digest(f.local_path)==f.sha256 for f in existing.itertuples()):
                return existing.to_dict('records')
        cap=cv2.VideoCapture(row.local_path,cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2]);n=int(row.decoded_frames);fps=cap.get(5)
        targets={int((i+.5)/8*n):i for i in range(8)};out=[];count=0
        while cap.grab():
            if count in targets:
                ok,frame=cap.retrieve();assert ok
                # Preserve display geometry of half-SBS source clips before image models.
                h,w=frame.shape[:2];display_w=w*float(row.pixel_aspect_ratio)
                scale=640/max(display_w,h);frame=cv2.resize(frame,(round(display_w*scale),round(h*scale)))
                i=targets[count];path=FRAMES_DIR/f'{row.id}_{i:02d}.jpg';cv2.imwrite(str(path),frame,[cv2.IMWRITE_JPEG_QUALITY,94])
                out.append({'id':f'{row.id}_f{i:02d}','video_id':row.id,'sample_index':i,'time_seconds':count/fps,'local_path':str(path),'sha256':digest(path),'source':row.source})
            count+=1
        cap.release();assert len(out)==8,(row.id,len(out));return out
    rows=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for batch in tqdm(pool.map(one,manifest.itertuples()),total=300,desc='Eight ordered frames/video'):rows.extend(batch)
    table=pd.DataFrame(rows).sort_values(['video_id','sample_index']).reset_index(drop=True)
    table.to_csv(csv_path,index=False);index_path.write_text(json.dumps(expected,indent=2),encoding='utf8');return table

def load_clip():
    from transformers import CLIPModel,CLIPProcessor
    path=CHECKPOINTS_DIR/'clip-vit-base-patch32'
    model=CLIPModel.from_pretrained(path,local_files_only=True).to(DEVICE).eval()
    processor=CLIPProcessor.from_pretrained(path,local_files_only=True)
    print('Loaded local CLIP ViT-B/32 on',DEVICE);return model,processor

def tensor_features(x):
    return x.pooler_output if hasattr(x,'pooler_output') else x

def compute_embeddings(frames,manifest,model,processor):
    index=frames[['id','sha256']].to_dict('records');p=OUTPUTS_DIR/'clip_frame_embeddings.npy';ip=OUTPUTS_DIR/'clip_embedding_index.json'
    if p.exists() and ip.exists() and json.loads(ip.read_text())==index:
        features=np.load(p);assert features.shape==(2400,512)
    else:
        features=np.empty((len(frames),512),dtype=np.float32);lookup={}
        if p.exists() and ip.exists():
            old_index=json.loads(ip.read_text());old_features=np.load(p)
            if len(old_index)==len(old_features):lookup={(x['id'],x['sha256']):old_features[i] for i,x in enumerate(old_index)}
        missing=[]
        for i,x in enumerate(index):
            key=(x['id'],x['sha256'])
            if key in lookup:features[i]=lookup[key]
            else:missing.append(i)
        for start in tqdm(range(0,len(missing),8),desc='CLIP new/changed frame embeddings'):
            indices=missing[start:start+8]
            images=[Image.open(x).convert('RGB') for x in frames.local_path.iloc[indices]]
            inputs=processor(images=images,return_tensors='pt')
            with torch.inference_mode():
                z=tensor_features(model.get_image_features(**inputs));z=z/z.norm(dim=-1,keepdim=True)
            features[indices]=z.cpu().float().numpy()
            for im in images:im.close()
        np.save(p,features);ip.write_text(json.dumps(index,indent=2))
    assert frames.video_id.tolist()==[x for x in manifest.id for _ in range(8)]
    mean=features.reshape(300,8,512).mean(axis=1);mean/=np.linalg.norm(mean,axis=1,keepdims=True)
    np.save(OUTPUTS_DIR/'clip_video_embeddings.npy',mean)
    return features,mean

def text_vectors(texts,model,processor):
    inputs=processor(text=texts,return_tensors='pt',padding=True)
    with torch.inference_mode():
        z=tensor_features(model.get_text_features(**inputs));z=z/z.norm(dim=-1,keepdim=True)
    return z.cpu().float().numpy()

def search_videos(query,manifest,embeddings,model,processor,top_k=5):
    vector=text_vectors([query],model,processor)[0]
    score=np.einsum('ij,j->i',embeddings,vector,optimize=False);order=np.argsort(score)[::-1][:top_k]
    result=manifest.iloc[order].copy();result['clip_similarity']=score[order];return result

def story_grid(rows,frames,name,indices=(0,3,7)):
    rows=rows.head(4);fig,axes=plt.subplots(len(rows),len(indices),figsize=(12,2.7*len(rows)),squeeze=False)
    for r,record in enumerate(rows.itertuples()):
        seq=frames[frames.video_id==record.id].sort_values('sample_index')
        for c,ix in enumerate(indices):
            f=seq.iloc[ix];axes[r,c].imshow(Image.open(f.local_path));axes[r,c].axis('off')
            axes[r,c].set_title(f'{record.id} | {f.time_seconds:.1f}s',fontsize=9)
    fig.tight_layout();path=OUTPUTS_DIR/(name+'.png');fig.savefig(path,dpi=130);plt.close(fig);return path

def nearest_videos(index,manifest,embeddings,top_k=5,cross_source=False):
    scores=np.einsum('ij,j->i',embeddings,embeddings[index],optimize=False)
    allowed=np.arange(len(manifest))!=index
    if cross_source:allowed &= manifest.source.to_numpy()!=manifest.iloc[index].source
    order=np.argsort(scores)[::-1];order=order[allowed[order]][:top_k]
    result=manifest.iloc[order].copy();result['clip_similarity']=scores[order];return result

def map_and_bias(manifest,embeddings):
    a=torch.from_numpy(embeddings);a=a-a.mean(dim=0)
    with torch.inference_mode():_,s,v=torch.linalg.svd(a,full_matrices=False);xy=(a@v[:2].T).numpy()
    out=manifest.copy();out['clip_x']=xy[:,0];out['clip_y']=xy[:,1];out.to_csv(OUTPUTS_DIR/'dog_clip_map.csv',index=False)
    fig,ax=plt.subplots(figsize=(10,7))
    for source,group in out.groupby('source'):ax.scatter(group.clip_x,group.clip_y,s=18,alpha=.65,label=f'{source} (n={len(group)})')
    ax.set(xlabel='Principal component 1',ylabel='Principal component 2',title='300 videos: PCA of mean CLIP frame features');ax.legend(fontsize=7);fig.tight_layout();fig.savefig(OUTPUTS_DIR/'dog_clip_map.png',dpi=150);plt.close(fig)
    similarities=np.einsum('ik,jk->ij',embeddings,embeddings,optimize=False);np.fill_diagonal(similarities,-np.inf)
    nearest=np.argmax(similarities,axis=1);same=manifest.source.to_numpy()[nearest]==manifest.source.to_numpy()
    audit=pd.DataFrame({'id':manifest.id,'source':manifest.source,'nearest_id':manifest.id.to_numpy()[nearest],'nearest_same_source':same})
    audit.to_csv(OUTPUTS_DIR/'source_bias_audit.csv',index=False)
    base=float(sum(n*(n-1) for n in manifest.source.value_counts())/(300*299))
    result={'pca_variance_retained':float((s[:2]**2).sum()/(s**2).sum()),'nearest_same_source_fraction':float(same.mean()),'random_pair_same_source_baseline':base}
    (OUTPUTS_DIR/'map_summary.json').write_text(json.dumps(result,indent=2));return out,result

def prompt_profiles(frames,manifest,frame_features,video_features,model,processor):
    labels=list(PROMPTS);vectors=text_vectors(list(PROMPTS.values()),model,processor)
    fs=np.einsum('ij,kj->ik',frame_features,vectors,optimize=False);vs=np.einsum('ij,kj->ik',video_features,vectors,optimize=False)
    frame_scores=frames[['id','video_id','sample_index','time_seconds']].copy()
    for i,label in enumerate(labels):frame_scores[label]=fs[:,i]
    frame_scores.to_csv(OUTPUTS_DIR/'clip_frame_prompt_scores.csv',index=False)
    profiles=manifest[['id','source','title']].copy()
    for i,label in enumerate(labels):profiles[label]=vs[:,i]
    order=np.argsort(vs,axis=1);profiles['highest_similarity_prompt']=[labels[i] for i in order[:,-1]]
    profiles['runner_up_prompt']=[labels[i] for i in order[:,-2]];profiles['similarity_margin']=vs[np.arange(300),order[:,-1]]-vs[np.arange(300),order[:,-2]]
    profiles['interpretation_status']=np.where(profiles.similarity_margin<.015,'ambiguous within chosen prompts','descriptive retrieval lead; requires contextual review')
    profiles.to_csv(OUTPUTS_DIR/'clip_prompt_profiles.csv',index=False)
    # Descriptive prompt rankings are not mutually exclusive activities or emotion prevalence.
    cross=pd.crosstab(profiles.source,profiles.highest_similarity_prompt,normalize='index').reindex(columns=labels,fill_value=0)
    fig,ax=plt.subplots(figsize=(13,5));im=ax.imshow(cross,cmap='Blues',vmin=0,vmax=1);ax.set_xticks(range(len(labels)),labels,rotation=45,ha='right');ax.set_yticks(range(len(cross)),cross.index,fontsize=8);ax.set_title('Within each source: highest-scoring visual prompt (not true behaviour prevalence)');fig.colorbar(im,ax=ax,label='Fraction of source videos');fig.tight_layout();fig.savefig(OUTPUTS_DIR/'prompt_source_audit.png',dpi=140);plt.close(fig)
    return profiles,frame_scores

def run_yolo(frames):
    from ultralytics import YOLO,settings
    settings.update({'weights_dir':str(CHECKPOINTS_DIR),'runs_dir':str(OUTPUTS_DIR/'runs'),'datasets_dir':str(DATA_DIR)})
    cache=OUTPUTS_DIR/'yolo_cache_index.json';expected=frames[['id','sha256']].to_dict('records')
    path=OUTPUTS_DIR/'detections.csv'
    if path.exists() and cache.exists() and json.loads(cache.read_text())==expected:return pd.read_csv(path,keep_default_na=False)
    model=YOLO(str(CHECKPOINTS_DIR/'yolo26n.pt'));rows=[];unchanged=set()
    if path.exists() and cache.exists():
        old_index={x['id']:x['sha256'] for x in json.loads(cache.read_text())}
        unchanged={x['id'] for x in expected if old_index.get(x['id'])==x['sha256']}
        prior=pd.read_csv(path,keep_default_na=False);rows=prior[prior.frame_id.isin(unchanged)].to_dict('records')
    pending=frames[~frames.id.isin(unchanged)]
    for start in tqdm(range(0,len(pending),12),desc='YOLO new/changed sampled frames'):
        batch=pending.iloc[start:start+12]
        results=model.predict(batch.local_path.tolist(),imgsz=640,conf=.25,device=DEVICE,verbose=False)
        for row,result in zip(batch.itertuples(),results):
            for box,conf,cls in zip(result.boxes.xyxy.cpu().numpy(),result.boxes.conf.cpu().numpy(),result.boxes.cls.cpu().numpy()):
                x1,y1,x2,y2=map(float,box);rows.append({'frame_id':row.id,'video_id':row.video_id,'time_seconds':row.time_seconds,'class_name':result.names[int(cls)],'confidence':float(conf),'x1':x1,'y1':y1,'x2':x2,'y2':y2})
    table=pd.DataFrame(rows,columns=['frame_id','video_id','time_seconds','class_name','confidence','x1','y1','x2','y2']);table.to_csv(path,index=False);cache.write_text(json.dumps(expected));return table

def summarize_yolo(manifest,frames,detections):
    counts=detections.groupby(['video_id','class_name']).size().unstack(fill_value=0).add_prefix('sampled_detections_')
    out=manifest.set_index('id').join(counts).reset_index();cols=list(counts.columns);out[cols]=out[cols].fillna(0).astype(int)
    dogs=detections[detections.class_name=='dog'];people=detections[detections.class_name=='person']
    coverage=dogs.groupby('video_id').frame_id.nunique().reindex(manifest.id,fill_value=0)
    both=set(dogs.frame_id)&set(people.frame_id)
    out['sampled_frames_with_dog']=coverage.to_numpy();out['sampled_dog_coverage']=coverage.to_numpy()/8
    out['sampled_frames_dog_and_person']=[sum(f in both for f in frames[frames.video_id==i].id) for i in out.id]
    out.to_csv(OUTPUTS_DIR/'manifest_enriched.csv',index=False)
    summary={'total_sampled_detections':len(detections),'videos_with_dog_detected':int((coverage>0).sum()),'dog_sample_frame_coverage':float(len(set(dogs.frame_id))/2400),'videos_with_person_and_dog_same_sample':int((out.sampled_frames_dog_and_person>0).sum()),'top_labels':detections.class_name.value_counts().head(10).to_dict()}
    (OUTPUTS_DIR/'yolo_summary.json').write_text(json.dumps(summary,indent=2));return out,summary

def pick_demo(frames,detections):
    # A clear large dog with a person supplies context for a concrete localisation test.
    boxes=detections[detections.class_name=='dog'].copy();boxes['area']=(boxes.x2-boxes.x1)*(boxes.y2-boxes.y1)
    people=set(detections[detections.class_name=='person'].frame_id)
    eligible=boxes[boxes.frame_id.isin(people)]
    if eligible.empty:eligible=boxes
    for row in eligible.sort_values('area',ascending=False).itertuples():
        frame=frames.set_index('id').loc[row.frame_id];im=Image.open(frame.local_path);w,h=im.size
        if row.x1>.03*w and row.y1>.03*h and row.x2<.97*w and row.y2<.97*h and (row.x2-row.x1)*(row.y2-row.y1)>.12*w*h:
            demo={'frame_id':row.frame_id,'video_id':row.video_id,'local_path':frame.local_path,'time_seconds':float(frame.time_seconds),'box':[row.x1,row.y1,row.x2,row.y2]};break
    else:raise ValueError('No clear demo dog')
    (OUTPUTS_DIR/'demo_selection.json').write_text(json.dumps(demo,indent=2));return demo

def detector_spot_checks(frames,detections):
    notes=pd.read_csv(ROOT/'detection_spot_checks.csv');lookup=frames.set_index('id')
    fig,axes=plt.subplots(1,len(notes),figsize=(12,6))
    for ax,row in zip(axes,notes.itertuples()):
        record=detections[(detections.frame_id==row.frame_id)&(detections.class_name==row.model_label)].sort_values('confidence',ascending=False).iloc[0]
        ax.imshow(Image.open(lookup.loc[row.frame_id].local_path));ax.add_patch(plt.Rectangle((record.x1,record.y1),record.x2-record.x1,record.y2-record.y1,fill=False,color='red',lw=2))
        ax.set_title(f'{row.frame_id}\nYOLO: {record.class_name} {record.confidence:.3f}\nVisible subject: {row.visually_observed_subject}',fontsize=9);ax.axis('off')
    fig.tight_layout();fig.savefig(OUTPUTS_DIR/'yolo_spot_checks.png',dpi=140);plt.close(fig)
    return notes

def sam_experiment(demo):
    from ultralytics import SAM
    model=SAM(str(CHECKPOINTS_DIR/'sam2.1_t.pt'));im=Image.open(demo['local_path']).convert('RGB');box=demo['box'];point=[(box[0]+box[2])/2,(box[1]+box[3])/2]
    masks_dir=OUTPUTS_DIR/'sam_masks';masks_dir.mkdir(exist_ok=True);summary={}
    fig,axes=plt.subplots(1,2,figsize=(12,5))
    for ax,(mode,kwargs) in zip(axes,[('point',{'points':[point],'labels':[1]}),('box',{'bboxes':[box]})]):
        result=model.predict(demo['local_path'],device=DEVICE,imgsz=640,verbose=False,**kwargs)[0]
        if result.masks is None:raise ValueError('SAM returned no mask')
        mask=result.masks.data[0].cpu().numpy()>0.5
        mask=np.array(Image.fromarray(mask).resize(im.size,resample=Image.Resampling.NEAREST))
        Image.fromarray((mask*255).astype(np.uint8)).save(masks_dir/f'{demo["frame_id"]}_{mode}.png')
        summary[mode+'_image_fraction']=float(mask.mean());ax.imshow(im);overlay=np.zeros((mask.shape[0],mask.shape[1],4));overlay[mask]=[.2,.5,1,.5];ax.imshow(overlay);ax.axis('off');ax.set_title(f'SAM {mode}: {mask.mean():.1%} of image')
        if mode=='point':ax.scatter(*point,c='red',s=25)
        else:ax.add_patch(plt.Rectangle((box[0],box[1]),box[2]-box[0],box[3]-box[1],fill=False,color='yellow'))
    fig.tight_layout();fig.savefig(OUTPUTS_DIR/'sam_comparison.png',dpi=140);plt.close(fig)
    summary.update(demo);(OUTPUTS_DIR/'sam_summary.json').write_text(json.dumps(summary,indent=2));return summary

def yoloe_experiment(demo):
    from ultralytics import YOLOE
    model=YOLOE(str(CHECKPOINTS_DIR/'yoloe-26s-seg.pt'));classes=['dog','person','dog leash','dog toy','food bowl']
    model.set_classes(classes)
    result=model.predict(demo['local_path'],conf=.15,imgsz=640,device=DEVICE,retina_masks=True,verbose=False)[0]
    Image.fromarray(result.plot()[...,::-1]).save(OUTPUTS_DIR/'yoloe_demo.png')
    rows=[]
    for box,confidence,c in zip(result.boxes.xyxy.cpu().numpy(),result.boxes.conf.cpu().numpy(),result.boxes.cls.cpu().numpy()):
        rows.append({'frame_id':demo['frame_id'],'video_id':demo['video_id'],'class_name':result.names[int(c)],'confidence':float(confidence),'x1':float(box[0]),'y1':float(box[1]),'x2':float(box[2]),'y2':float(box[3])})
    pd.DataFrame(rows,columns=['frame_id','video_id','class_name','confidence','x1','y1','x2','y2']).to_csv(OUTPUTS_DIR/'yoloe_detections.csv',index=False)
    outdir=OUTPUTS_DIR/'yoloe_masks';outdir.mkdir(exist_ok=True)
    if result.masks is not None:
        for i,mask in enumerate(result.masks.data.cpu().numpy()>.5):Image.fromarray((mask*255).astype(np.uint8)).save(outdir/f'{demo["frame_id"]}_{i:02d}.png')
    summary={'prompts':classes,'detections':rows,'frame_id':demo['frame_id']};(OUTPUTS_DIR/'yoloe_summary.json').write_text(json.dumps(summary,indent=2));return summary

def temporal_example(frames,frame_scores,profiles):
    labels=list(PROMPTS);scores=frame_scores[labels].to_numpy().reshape(300,8,10)
    # Choose the largest observed change in prompt ranking, not a claimed emotion transition.
    changes=scores.std(axis=1).mean(axis=1)
    # Creator videos may contain edits across different occasions. Choose the
    # temporal illustration from an original research capture instead.
    eligible=profiles.source.isin(['Freiburg Stereo Ego-motion','InterPet4D','Mendeley Canine Emotions']).to_numpy()
    changes[~eligible]=-1
    idx=int(changes.argmax());uid=profiles.iloc[idx].id
    seq=frame_scores[frame_scores.video_id==uid];top=np.argsort(scores[idx].mean(axis=0))[-3:]
    fig,ax=plt.subplots(figsize=(10,4))
    for i in top:ax.plot(seq.time_seconds,seq[labels[i]],marker='o',label=labels[i])
    ax.set(xlabel='Time in original video (seconds)',ylabel='CLIP cosine similarity',title=f'{uid}: changing visual prompt scores across eight samples');ax.legend();fig.tight_layout();fig.savefig(OUTPUTS_DIR/'temporal_prompt_example.png',dpi=140);plt.close(fig)
    return uid

def export_interface(manifest,frames,embeddings,profiles,enriched):
    table=enriched.merge(profiles[['id','highest_similarity_prompt','runner_up_prompt','similarity_margin','interpretation_status']],on='id',validate='one_to_one')
    case_path=ROOT/'manual_case_notes.csv'
    if case_path.exists():
        notes=pd.read_csv(case_path,keep_default_na=False).rename(columns={'video_id':'id','visible_cues':'reviewed_visible_cues','possible_interpretation_unverified':'possible_intent_hypothesis','alternative_and_limit':'alternative_interpretation'})
        columns=['reviewed_visible_cues','possible_intent_hypothesis','alternative_interpretation','review_basis']
        table=table.merge(notes[['id']+columns],on='id',how='left',validate='one_to_one')
        table[columns]=table[columns].fillna('')
        table['hypothesis_review_status']=np.where(table.reviewed_visible_cues.ne(''),'AI-assisted qualitative interpretation; unvalidated','Not reviewed for intention')
    similarities=np.einsum('ik,jk->ij',embeddings,embeddings,optimize=False);items=[]
    for i,row in enumerate(table.to_dict('records')):
        order=np.argsort(similarities[i])[::-1];order=order[order!=i]
        row['related_ids']=manifest.id.iloc[order[:5]].tolist();cross=[j for j in order if manifest.iloc[j].source!=row['source']];row['cross_source_related_ids']=manifest.id.iloc[cross[:5]].tolist()
        row['video_path_relative']='videos/'+row['filename'];row['sampled_frames']=frames[frames.video_id==row['id']][['id','time_seconds','local_path']].to_dict('records')
        row['possible_intent']='Not established; review visible cues, sequence and context';items.append(row)
    table.to_csv(OUTPUTS_DIR/'manifest_enriched.csv',index=False)
    (OUTPUTS_DIR/'items.json').write_text(json.dumps(items,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf8')
    model_manifest={'clip':'openai/clip-vit-base-patch32','yolo':'yolo26n.pt','sam':'sam2.1_t.pt','yoloe':'yoloe-26s-seg.pt','sampling':'8 evenly spaced frames per each of 300 original videos','clip_pooling':'L2-normalised mean of 8 normalised frame embeddings','scope':{'CLIP_and_YOLO':'all 300 videos, 2400 sampled frames','SAM_and_YOLOE':'one documented demonstration frame only','pose':'human pose model deliberately not applied to dogs'},'no_ground_truth_intention_labels':True,'decision_threshold_note':'.015 similarity margin is a display heuristic, not a calibrated probability or validated decision threshold'}
    (OUTPUTS_DIR/'model_manifest.json').write_text(json.dumps(model_manifest,indent=2));return items
