import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import concurrent.futures,json,hashlib,requests,cv2
from pathlib import Path
from PIL import Image,ImageDraw
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');DEST=ROOT/'candidates';PROV=ROOT/'provenance';REVIEW=ROOT/'review'
events=json.loads((PROV/'interpet_candidates.json').read_text(encoding='utf8'))
def one(row):
    row=dict(row);options=row['camera_options'];preferred=[x for x in options if 'C3531325188677' in x['path']]
    if not preferred:preferred=[x for x in options if 'C3531325189752' in x['path']]
    if not preferred:row.update(download_status='no_preferred_external_view');return row
    x=preferred[0];p=DEST/(row['id']+'_front.mp4')
    try:
        if not p.exists():
            with requests.get(x['url'],stream=True,timeout=(15,70)) as response:
                response.raise_for_status();tmp=p.with_suffix('.mp4.part')
                with tmp.open('wb') as f:
                    for b in response.iter_content(1024*512):f.write(b)
                tmp.replace(p)
        cap=cv2.VideoCapture(str(p));fps=cap.get(5);count=int(cap.get(7));w=int(cap.get(3));h=int(cap.get(4));ims=[]
        for k in range(12):
            cap.set(cv2.CAP_PROP_POS_FRAMES,int((k+.5)/12*count));ok,fr=cap.read()
            if ok:ims.append(cv2.cvtColor(fr,cv2.COLOR_BGR2RGB))
        cap.release();row.update(local_path=str(p),sha256=hashlib.sha256(p.read_bytes()).hexdigest(),download_url=x['url'],width=w,height=h,fps=fps,duration=count/max(fps,1),sampled_frames=len(ims),download_status='downloaded',dog_group=row['id'].split('_')[1],review_status='awaiting_review')
        board=Image.new('RGB',(960,610),'white');d=ImageDraw.Draw(board);d.text((5,3),row['id']+f" | {row['duration']:.1f}s",fill='black')
        for k,fr in enumerate(ims):
            im=Image.fromarray(fr);im.thumbnail((235,180));board.paste(im,((k%4)*240,25+(k//4)*190))
        board.save(REVIEW/(row['id']+'.jpg'))
        row.pop('camera_options',None)
    except Exception as e:row.update(download_status='error',error=str(e))
    return row
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for row in pool.map(one,events):
        results.append(row);(PROV/'interpet_downloads.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        if len(results)%20==0:print('InterPet candidates downloaded and sampled:',len(results),'/',len(events),flush=True)
print('DONE',len(results),sum(x.get('download_status')=='downloaded' for x in results),flush=True)
