import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import concurrent.futures,json,hashlib
from pathlib import Path
import requests,cv2
from PIL import Image,ImageDraw
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');DEST=ROOT/'candidates';DEST.mkdir(exist_ok=True)
files=json.loads((ROOT / 'provenance' / 'mendeley_files.json').read_text())
def one(x):
    d=x['content_details'];p=DEST/('mendeley_'+x['filename'])
    row={'id':'mendeley_'+x['id'],'source':'Mendeley Canine Emotions','event_id':x['filename'],'title':x['filename'],'author':'Sankirthan Rao; Keerthan Sanil','license':'CC BY-NC-ND 4.0','license_url':'https://creativecommons.org/licenses/by-nc-nd/4.0/','source_url':'https://data.mendeley.com/datasets/5g5hg9hrkv/1/files/'+x['id'],'download_url':d['download_url'],'local_path':str(p),'review_status':'candidate_not_reviewed'}
    try:
        if not p.exists():
            r=requests.get(d['download_url'],timeout=(15,45));r.raise_for_status();p.write_bytes(r.content)
        assert hashlib.sha256(p.read_bytes()).hexdigest()==d['sha256_hash']
        cap=cv2.VideoCapture(str(p));row.update(width=int(cap.get(3)),height=int(cap.get(4)),fps=cap.get(5));row['duration']=cap.get(7)/max(row['fps'],1);row['sha256']=d['sha256_hash']
        frames=[]
        for t in [.15,.5,.85]:
            cap.set(cv2.CAP_PROP_POS_MSEC,row['duration']*1000*t);ok,im=cap.read()
            if ok:frames.append(cv2.cvtColor(im,cv2.COLOR_BGR2RGB))
        cap.release();row['technical_eligible']=min(row['width'],row['height'])>=720 and len(frames)==3
        row['download_status']='downloaded'
        return row,frames
    except Exception as e:row['download_status']='error';row['error']=str(e);return row,[]
results=[];chunk=[];sheet=0
review=ROOT/'review';review.mkdir(exist_ok=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for row,frames in pool.map(one,files):
        results.append(row);chunk.append((row,frames))
        (ROOT/'provenance/mendeley_downloads.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        if len(chunk)==8 or len(results)==len(files):
            board=Image.new('RGB',(960,220*len(chunk)),'white');draw=ImageDraw.Draw(board)
            for i,(r,frs) in enumerate(chunk):
                draw.text((5,i*220+3),f"{r['title']} | {r.get('width')}x{r.get('height')} | {r.get('duration',0):.1f}s",fill='black')
                for k,fr in enumerate(frs):
                    im=Image.fromarray(fr);im.thumbnail((315,190));board.paste(im,(320*k,i*220+25))
            board.save(review/f'mendeley_{sheet:02d}.jpg');sheet+=1;chunk=[]
            print('Mendeley downloaded/review sheets:',len(results),flush=True)
print('DONE',sum(r['download_status']=='downloaded' for r in results),'HD',sum(r.get('technical_eligible',False) for r in results),flush=True)
