import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import concurrent.futures,threading,json,zipfile,hashlib,cv2,sys
from pathlib import Path
from PIL import Image,ImageDraw
sys.path.insert(0,str(Path(__file__).parent))
from dog_new_sources import HTTPRange
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');DEST=ROOT/'candidates';PROV=ROOT/'provenance';REVIEW=ROOT/'review'
URL='http://lmb.informatik.uni-freiburg.de/resources/datasets/StereoEgomotion/data/Dogs.zip'
local=threading.local()
z=zipfile.ZipFile(HTTPRange(URL));files=[x for x in z.namelist() if x.lower().endswith('.m2ts')];z.close()
def worker(name):
    row={'id':'freiburg_'+Path(name).stem,'event_id':Path(name).stem,'source':'Freiburg Stereo Ego-motion','source_url':'https://lmb.informatik.uni-freiburg.de/resources/datasets/StereoEgomotion/','download_url':URL,'archive_member':name,'title':Path(name).stem,'author':'Naveen Shankar Nagaraja; Thomas Brox / University of Freiburg','license':'Research use only; noncommercial','license_url':'https://lmb.informatik.uni-freiburg.de/resources/datasets/StereoEgomotion/','dog_group':Path(name).stem.split('_')[0],'review_status':'awaiting_review'}
    p=DEST/('freiburg_'+Path(name).name)
    try:
        if not p.exists():
            if not hasattr(local,'archive'):local.archive=zipfile.ZipFile(HTTPRange(URL))
            content=local.archive.read(name);tmp=p.with_suffix('.m2ts.part');tmp.write_bytes(content);tmp.replace(p)
        cap=cv2.VideoCapture(str(p));fps=cap.get(5);count=int(cap.get(7));w=int(cap.get(3));h=int(cap.get(4));duration=count/max(fps,1)
        ims=[]
        for i in range(12):
            cap.set(cv2.CAP_PROP_POS_FRAMES,int((i+.5)/12*count));ok,fr=cap.read()
            if ok:
                # The source is half-side-by-side stereo. Review a single eye;
                # keep the untouched stereo original as the counted source file.
                fr=fr[:,:w//2];fr=cv2.resize(fr,(640,360))
                ims.append(cv2.cvtColor(fr,cv2.COLOR_BGR2RGB))
        cap.release();row.update(local_path=str(p),sha256=hashlib.sha256(p.read_bytes()).hexdigest(),width=w,height=h,duration=duration,fps=fps,sampled_frames=len(ims),stereo='half-side-by-side; original retained',download_status='downloaded')
        board=Image.new('RGB',(960,610),'white');dr=ImageDraw.Draw(board);dr.text((5,3),row['id']+f' | {duration:.1f}s | single-eye review',fill='black')
        for k,fr in enumerate(ims):
            im=Image.fromarray(fr);im.thumbnail((235,180));board.paste(im,((k%4)*240,25+(k//4)*190))
        board.save(REVIEW/(row['id']+'.jpg'))
    except Exception as e:row.update(download_status='error',error=str(e))
    return row
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for row in pool.map(worker,files):
        results.append(row);(PROV/'freiburg_downloads.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        if len(results)%10==0:print('Freiburg candidates downloaded and sampled:',len(results),'/',len(files),flush=True)
print('DONE',len(results),sum(x['download_status']=='downloaded' for x in results),flush=True)
