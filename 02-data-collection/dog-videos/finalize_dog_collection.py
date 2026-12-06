import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
os.environ['OPENCV_FFMPEG_LOGLEVEL']='-8'
import json,hashlib,shutil,subprocess,concurrent.futures,collections,csv,cv2
from pathlib import Path
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');P=R/'provenance';V=R/'videos';V.mkdir(exist_ok=True)
q=json.loads((P/'quality_screening.json').read_text(encoding='utf8'))
reviews=json.loads((P/'visual_decisions.json').read_text(encoding='utf8'))
approved=[{**q[k],**v} for k,v in reviews.items() if v['visual_decision']=='pass']
approved.sort(key=lambda x:x.get('quality_score',0)+.25*bool(x.get('technical_pass')),reverse=True)
selected=[];excluded=[];events=set();hashes=set();groups=collections.Counter();sources=collections.Counter()
for x in approved:
    event=(x['source'],x.get('event_id',x['id']));group=(x['source'],x.get('dog_group') or x['id'])
    limit=14 if x['source'].startswith('YouTube') else 10 if x['source']=='InterPet4D' else 8
    reason=None
    if event in events:reason='same event, alternative camera'
    elif x.get('sha256') in hashes:reason='exact duplicate bytes'
    elif groups[group]>=limit:reason='individual/channel diversity cap'
    elif sources[x['source']]>=({'YouTube via Pawgaze research index':125,'Freiburg Stereo Ego-motion':100,'InterPet4D':55,'Mendeley Canine Emotions':60}.get(x['source'],5)):reason='source diversity cap'
    else:
        a=x.get('frame_hashes',[])
        for y in selected:
            b=y.get('frame_hashes',[])
            if len(a)==len(b)==12 and abs(x['duration']-y['duration'])<max(1,.1*y['duration']):
                distances=[(int(i,2)^int(j,2)).bit_count() for i,j in zip(a,b)]
                if sum(distances)/12<3 and max(distances)<7:
                    reason='near-identical temporal visual fingerprint';break
    if reason:excluded.append({'id':x['id'],'reason':reason});continue
    if len(selected)>=300:excluded.append({'id':x['id'],'reason':'reserve after quality-ranked 300'});continue
    events.add(event);hashes.add(x.get('sha256'));groups[group]+=1;sources[x['source']]+=1;selected.append(x)
assert len(selected)==300, f'Only {len(selected)} selected'
(P/'selection_exclusions.json').write_text(json.dumps(excluded,indent=2),encoding='utf8')
(P/'selected_candidates.json').write_text(json.dumps(selected,ensure_ascii=False,indent=2),encoding='utf8')
print('SELECTED',dict(sources),flush=True)
old_metadata=R/'metadata.json'
old_rows=json.loads(old_metadata.read_text(encoding='utf8')) if old_metadata.exists() else []
id_map={x['source_id']:x['id'] for x in old_rows}
next_id=max([int(x[4:]) for x in id_map.values()]+[-1])+1
for x in selected:
    if x['id'] not in id_map:
        id_map[x['id']]=f'dog_{next_id:04d}';next_id+=1
selected.sort(key=lambda x:id_map[x['id']])
cachepath=P/'final_validation.json';cache=json.loads(cachepath.read_text(encoding='utf8')) if cachepath.exists() else {}
def one(pair):
    i,x=pair;uid=id_map[x['id']];dest=V/(uid+'.mp4');src=Path(x['local_path']);stereo=x['source']=='Freiburg Stereo Ego-motion'
    if not dest.exists():
        if stereo or src.suffix.lower() in {'.webm','.ogv','.ogg'}:
            command=[str(R/'tools/ffmpeg.exe'),'-hide_banner','-loglevel','error','-y','-i',str(src)]
            if stereo:command+=['-vf','bwdif=mode=send_frame:parity=auto:deint=all,crop=iw/2:ih:0:0,setsar=2']
            command+=['-map','0:v:0','-map','0:a?','-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-threads','2',str(dest)]
            subprocess.run(command,check=True,capture_output=True)
        else:shutil.copy2(src,dest)
    if uid in cache and cache[uid].get('source_id')==x['id']:return cache[uid]
    cap=cv2.VideoCapture(str(dest),cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2]);w,h,fps,n=int(cap.get(3)),int(cap.get(4)),cap.get(5),int(cap.get(7));decoded=0
    while cap.grab():decoded+=1
    cap.release();assert decoded>0,(uid,decoded,n)
    if decoded<n-2:
        # Some original InterPet containers overstate nb_frames. An independent
        # error-failing FFmpeg pass must agree on actual decoded frames.
        check=subprocess.run([str(R/'tools/ffmpeg.exe'),'-hide_banner','-loglevel','error','-xerror','-i',str(dest),'-map','0:v:0','-f','null','-','-progress','pipe:1','-nostats'],capture_output=True,text=True,check=True)
        counts=[int(line.split('=')[1]) for line in check.stdout.splitlines() if line.startswith('frame=')]
        assert counts and counts[-1]==decoded,(uid,decoded,counts)
    source_hash=hashlib.sha256(src.read_bytes()).hexdigest();out_hash=hashlib.sha256(dest.read_bytes()).hexdigest()
    return {'id':uid,'source_id':x['id'],'event_id':x.get('event_id',x['id']),'title':x.get('title',x['id']),'source':x['source'],'source_url':x['source_url'],'author':x.get('author',''),'license':x.get('license','Source terms; no unrestricted reuse inferred'),'license_url':x.get('license_url',''),'rights_note':x.get('rights_note','See original source licence and attribution; original files retained'),'filename':dest.name,'local_path':str(dest),'original_path':str(src),'source_sha256':source_hash,'sha256':out_hash,'width':w,'height':h,'pixel_aspect_ratio':2 if stereo else 1,'fps':fps,'duration':decoded/fps,'decoded_frames':decoded,'expected_frames':n,'full_decode_verified':True,'transform':'Left stereo eye; deinterlaced; pixel aspect 2:1' if stereo else 'Container conversion to H264 MP4' if src.suffix.lower() in {'.webm','.ogv','.ogg'} else 'Original bytes copied unchanged','dog_group':x.get('dog_group','unknown'),'dog_presence_sampled':x.get('dog_presence',0),'median_dog_area':x.get('median_dog_area',0),'median_sharpness':x.get('median_sharpness',0),'technical_pass':x.get('technical_pass',False),'visual_review':'Sampled visual review passed; no ground-truth intention label','detector_exceptions':'; '.join(x.get('rejection_reasons',[]))}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for row in pool.map(one,enumerate(selected)):
        cache[row['id']]=row;cachepath.write_text(json.dumps(cache,ensure_ascii=False,indent=2),encoding='utf8')
        if len(cache)%20==0:print('Converted and fully decoded',len(cache),flush=True)
rows=[cache[id_map[x['id']]] for x in selected]
for x in rows:x['container_frame_count_note']='Container overstates frame count; independent error-failing FFmpeg decode agrees with OpenCV actual count' if x['decoded_frames']<x['expected_frames']-2 else ''
keep={x['filename'] for x in rows};archive=R/'excluded_final';archive.mkdir(exist_ok=True)
for path in V.glob('*.mp4'):
    if path.name not in keep:
        target=archive/path.name
        assert path.resolve().parent==V.resolve() and target.resolve().parent==archive.resolve()
        shutil.move(str(path),str(target))
cachepath.write_text(json.dumps({x['id']:x for x in rows},ensure_ascii=False,indent=2),encoding='utf8')
assert len({x['sha256'] for x in rows})==300
with (R/'metadata.csv').open('w',newline='',encoding='utf-8-sig') as f:
    writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
(R/'metadata.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8')
print('FINAL 300 videos; full sequential decode verified',flush=True)
