import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
os.environ['OPENCV_FFMPEG_LOGLEVEL']='-8'
import json,time,hashlib,cv2,numpy as np,torch,threading,concurrent.futures
from pathlib import Path
from ultralytics import YOLO
from PIL import Image
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');P=ROOT/'provenance';REVIEW=ROOT/'review'
torch.set_num_threads(4)
model=YOLO(ROOT / 'workshop2_data' / 'checkpoints' / 'yolo26n.pt')
model_lock=threading.Lock()
cv2.setNumThreads(1)
sources=['mendeley_downloads.json','commons_downloads.json','freiburg_downloads.json','interpet_downloads.json','interpet_best_downloads.json','youtube_downloads.json']
cache=P/'quality_screening.json'
done=json.loads(cache.read_text(encoding='utf8')) if cache.exists() else {}

def hash_frame(fr):
    g=cv2.resize(cv2.cvtColor(fr,cv2.COLOR_BGR2GRAY),(32,32)).astype(np.float32)
    d=cv2.dct(g)[:8,:8];return ''.join('1' if x>np.median(d.ravel()[1:]) else '0' for x in d.ravel())

def screen(row):
    cap=cv2.VideoCapture(row['local_path'],cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2]);fps=cap.get(5);n=int(cap.get(7));w=int(cap.get(3));h=int(cap.get(4))
    stereo=row['source']=='Freiburg Stereo Ego-motion';frames=[];times=[]
    quick=row['source'].startswith('YouTube')
    targets={int((i+.5)/12*n) for i in range(12)};decoded=0
    if quick:
        # Screen candidates first; all finally selected files receive a separate
        # complete sequential-decode validation before delivery.
        for target in sorted(targets):
            cap.set(cv2.CAP_PROP_POS_FRAMES,target);ok,fr=cap.read()
            if ok:frames.append(fr);times.append(target/max(fps,1))
        decoded=n
    else:
        # Decode sequentially to avoid broken inter-frame references in transport streams.
        while True:
            ok=cap.grab()
            if not ok:break
            if decoded in targets:
                ok,fr=cap.retrieve()
                if not ok:break
                if stereo:fr=cv2.resize(fr[:,:w//2],(w,h))
                frames.append(fr);times.append(decoded/max(fps,1))
            decoded+=1
    cap.release()
    if not frames:raise ValueError('No decoded frames')
    with model_lock:
        predicts=model.predict(frames,imgsz=416,conf=.3,classes=[16],device='cpu',verbose=False,batch=12)
    areas=[];sharp=[];edge=[];length=[];hashes=[];confs=[]
    for fr,res in zip(frames,predicts):
        hashes.append(hash_frame(fr))
        boxes=res.boxes.xyxy.cpu().numpy() if res.boxes is not None else []
        if len(boxes)==0:areas.append(0);length.append(0);edge.append(1);sharp.append(0);confs.append(0);continue
        areas0=[max(0,b[2]-b[0])*max(0,b[3]-b[1]) for b in boxes];ix=int(np.argmax(areas0));b=boxes[ix];x1,y1,x2,y2=map(int,b)
        areas.append(areas0[ix]/(w*h));length.append(max(x2-x1,y2-y1));edge.append(int(x1<.01*w or y1<.01*h or x2>.99*w or y2>.99*h))
        roi=fr[max(0,y1):min(h,y2),max(0,x1):min(w,x2)]
        if roi.size:
            gray=cv2.cvtColor(roi,cv2.COLOR_BGR2GRAY);gray=cv2.resize(gray,(min(256,gray.shape[1]),min(256,gray.shape[0])))
            sharp.append(float(cv2.Laplacian(gray,cv2.CV_64F).var()))
        else:sharp.append(0)
        confs.append(float(res.boxes.conf[ix]))
    row=dict(row);row.pop('camera_options',None)
    presence=sum(a>0 for a in areas)/len(areas);area=float(np.median(areas));size=float(np.median(length));blur=float(np.median(sharp));cut=float(np.mean(edge))
    duration=decoded/max(1,fps);reason=[]
    if min(w,h)<720:reason.append('resolution_below_HD')
    if not 3<=duration<=120:reason.append('insufficient_or_excessive_duration')
    if len(frames)<11:reason.append('incomplete_samples')
    if presence<.75:reason.append('dog_not_continuously_visible')
    if area<.04 or size<240:reason.append('dog_too_small_for_body_language')
    if blur<30:reason.append('soft_or_blurred_dog_detail')
    if cut>.35:reason.append('dog_frequently_cut_off')
    row.update(width=w,height=h,fps=fps,duration=duration,decoded_frames=None if quick else decoded,full_decode_verified=not quick,expected_frames=n,frame_hashes=hashes,sample_times=times,dog_presence=presence,median_dog_area=area,median_dog_pixels=size,median_sharpness=blur,edge_cut_fraction=cut,
               technical_pass=not reason,rejection_reasons=reason,quality_score=presence*(min(area,.4)*3+min(blur,500)/500+min(size,800)/800)*(1-cut*.5),review_method='12 evenly spaced dog-detection/sharpness/framing samples; full sequential decode before delivery; visual review follows')
    # A representative frame is saved for visual inspection of every proposed item.
    best=int(np.argmax(np.array(areas)*(1-np.array(edge)*.5)))
    rgb=cv2.cvtColor(frames[best],cv2.COLOR_BGR2RGB);im=Image.fromarray(rgb);im.thumbnail((640,360));im.save(REVIEW/(row['id']+'_representative.jpg'))
    return row

idle=0
while idle<36:
    pending=[]
    for name in sources:
        p=P/name
        if not p.exists():continue
        try:rows=json.loads(p.read_text(encoding='utf8'))
        except json.JSONDecodeError:continue
        for row in rows:
            if row['id'] not in done and row.get('local_path') and Path(row['local_path']).is_file():pending.append(row)
    if not pending:idle+=1;time.sleep(5);continue
    idle=0
    def safe_screen(row):
        try:return screen(row)
        except Exception as e:return {**row,'technical_pass':False,'screening_error':str(e)}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for result in pool.map(safe_screen,pending):
            done[result['id']]=result
            cache.write_text(json.dumps(done,ensure_ascii=False,indent=2),encoding='utf8')
            if len(done)%20==0:
                passed=[r for r in done.values() if r.get('technical_pass')]
                print('Screened',len(done),'passed technical gates',len(passed),'by source',{s:sum(x['source']==s for x in passed) for s in {x['source'] for x in passed}},flush=True)
print('SCREENING FINISHED',len(done),sum(x.get('technical_pass',False) for x in done.values()),flush=True)
