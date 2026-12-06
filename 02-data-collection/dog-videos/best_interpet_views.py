import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
os.environ['OPENCV_FFMPEG_LOGLEVEL']='-8'
import concurrent.futures,requests,json,io,re,cv2,numpy as np,hashlib
from pathlib import Path
from PIL import Image,ImageDraw
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');P=ROOT/'provenance';DEST=ROOT/'candidates';REVIEW=ROOT/'review'
base='https://huggingface.co/datasets/ohicarip/interpet4d/resolve/main/'
events=json.loads((P/'interpet_candidates.json').read_text(encoding='utf8'))
def get(url):
    r=requests.get(url,timeout=(15,60));r.raise_for_status();return r.content
def one(event):
    row=dict(event);cid=row['id'];row['id']=cid+'_bestview';row['event_id']=cid;row['dog_group']=cid.split('_')[1]
    try:
        folder=base+'video/'+cid+'/'
        intri=get(folder+'intri.yml').decode().replace('\r','');extri=get(folder+'extri.yml').decode().replace('\r','');mapping=get(folder+'camera_mapping.yml').decode()
        a=np.load(io.BytesIO(get(base+'pet_npy/'+cid+'.npy')))
        fs_i=cv2.FileStorage(intri,cv2.FILE_STORAGE_READ|cv2.FILE_STORAGE_MEMORY);fs_e=cv2.FileStorage(extri,cv2.FILE_STORAGE_READ|cv2.FILE_STORAGE_MEMORY)
        camera_map={int(index):serial for serial,index in re.findall(r'"(\d+)":\s*(\d+)',mapping)}
        ranked=[]
        for k in camera_map:
            K=fs_i.getNode('K_'+str(k)).mat();R=fs_e.getNode('R_'+str(k)).mat();T=fs_e.getNode('T_'+str(k)).mat();dist=fs_i.getNode('dist_'+str(k)).mat()
            if K is None or R is None:continue
            areas=[];visible=[]
            for frame in a[np.linspace(0,len(a)-1,12).astype(int)]:
                pts=frame[frame[:,3]>.35,:3].astype('float64')
                if len(pts)<8:continue
                xy,_=cv2.projectPoints(pts,R,T,K,dist);xy=xy.reshape(-1,2)
                inside=(xy[:,0]>=30)&(xy[:,0]<1890)&(xy[:,1]>=30)&(xy[:,1]<1050)
                visible.append(float(np.mean(inside)))
                lo=np.percentile(xy,5,axis=0);hi=np.percentile(xy,95,axis=0);areas.append(float(np.prod(np.maximum(hi-lo,0))/(1920*1080)))
            options=[x for x in event['camera_options'] if camera_map[k] in Path(x['path']).name]
            if options and areas:
                score=float(np.median(areas))*float(np.mean(visible))**4
                ranked.append((score,k,options[0]))
        if not ranked:raise ValueError('No calibrated usable camera')
        ranked.sort(key=lambda x:x[0],reverse=True);score,k,x=ranked[0]
        if 'C3531325188677' in x['path']:
            row.update(download_status='same_as_primary',selected_camera=k,projection_score=score);return row
        p=DEST/(row['id']+'.mp4')
        if not p.exists():p.write_bytes(get(x['url']))
        cap=cv2.VideoCapture(str(p),cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2]);fps=cap.get(5);n=int(cap.get(7));w=int(cap.get(3));h=int(cap.get(4));samples=[]
        for t in [.15,.5,.85]:
            cap.set(cv2.CAP_PROP_POS_FRAMES,int(n*t));ok,fr=cap.read()
            if ok:samples.append(cv2.cvtColor(fr,cv2.COLOR_BGR2RGB))
        cap.release();row.update(local_path=str(p),download_url=x['url'],sha256=hashlib.sha256(p.read_bytes()).hexdigest(),width=w,height=h,fps=fps,duration=n/max(fps,1),download_status='downloaded',selected_camera=k,projection_score=score,review_status='awaiting_review')
        row.pop('camera_options',None)
        board=Image.new('RGB',(960,220),'white');d=ImageDraw.Draw(board);d.text((5,3),row['id']+f' calibrated view {k}',fill='black')
        for i,fr in enumerate(samples):
            im=Image.fromarray(fr);im.thumbnail((315,190));board.paste(im,(i*320,25))
        board.save(REVIEW/(row['id']+'.jpg'))
    except Exception as e:row.update(download_status='error',error=str(e))
    return row
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for row in pool.map(one,events):
        results.append(row);(P/'interpet_best_downloads.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        if len(results)%20==0:print('Calibrated view selection:',len(results),'/',len(events),flush=True)
print('DONE',len(results),'new angles',sum(x.get('download_status')=='downloaded' for x in results),flush=True)
