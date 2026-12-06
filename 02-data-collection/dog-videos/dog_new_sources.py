import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import io,json,zipfile,requests,hashlib,concurrent.futures,cv2
from pathlib import Path
from PIL import Image,ImageDraw
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');DEST=ROOT/'candidates';PROV=ROOT/'provenance'
class HTTPRange(io.RawIOBase):
    def __init__(self,url):
        self.url=url;self.pos=0;self.s=requests.Session();r=self.s.head(url,timeout=30,allow_redirects=True);r.raise_for_status();self.length=int(r.headers['Content-Length']);self.url=r.url
    def seekable(self):return True
    def readable(self):return True
    def tell(self):return self.pos
    def seek(self,offset,whence=0):
        self.pos=offset if whence==0 else self.pos+offset if whence==1 else self.length+offset
        return self.pos
    def read(self,n=-1):
        if n<0:n=self.length-self.pos
        n=min(n,self.length-self.pos)
        if n<=0:return b''
        r=self.s.get(self.url,headers={'Range':f'bytes={self.pos}-{self.pos+n-1}'},timeout=90)
        r.raise_for_status()
        if r.status_code!=206:raise RuntimeError('Range download not supported')
        self.pos+=len(r.content);return r.content

def frames(p):
    cap=cv2.VideoCapture(str(p));fps=cap.get(5);count=cap.get(7);info={'width':int(cap.get(3)),'height':int(cap.get(4)),'fps':fps,'duration':count/max(1,fps)};images=[]
    for t in [.15,.5,.85]:
        cap.set(cv2.CAP_PROP_POS_FRAMES,int(count*t));ok,fr=cap.read()
        if ok:images.append(cv2.cvtColor(fr,cv2.COLOR_BGR2RGB))
    cap.release();return info,images

def sheet(rows,name):
    board=Image.new('RGB',(960,230*len(rows)),'white');d=ImageDraw.Draw(board)
    for i,(row,ims) in enumerate(rows):
        d.text((5,i*230+3),row['id']+f" {row.get('width')}x{row.get('height')} {row.get('duration',0):.1f}s",fill='black')
        for k,fr in enumerate(ims):
            im=Image.fromarray(fr);im.thumbnail((315,200));board.paste(im,(320*k,i*230+25))
    (ROOT/'review').mkdir(exist_ok=True);board.save(ROOT/'review'/name)

def freiburg_sample():
    url='http://lmb.informatik.uni-freiburg.de/resources/datasets/StereoEgomotion/data/Dogs.zip'
    archive=zipfile.ZipFile(HTTPRange(url));files=[x for x in archive.infolist() if x.filename.lower().endswith(('.avi','.mp4','.mov','.m2ts'))]
    (PROV/'freiburg_candidates.json').write_text(json.dumps([{'path':x.filename,'bytes':x.file_size,'compressed_bytes':x.compress_size} for x in files],indent=2))
    print('Freiburg video entries',len(files),flush=True);rows=[]
    for i,x in enumerate(files[::max(1,len(files)//3)][:3]):
        p=DEST/('freiburg_'+Path(x.filename).name)
        if not p.exists():p.write_bytes(archive.read(x))
        info,ims=frames(p);row={'id':'freiburg_'+Path(x.filename).stem,'local_path':str(p),**info};rows.append((row,ims));print(row,flush=True)
    sheet(rows,'freiburg_samples.jpg')

def seattle_sample():
    meta=json.loads((PROV/'seattle_metadata.json').read_text());ids={a['image_id'] for a in meta['annotations'] if a['category_id']==9}
    vids=[x for x in meta['images'] if x['id'] in ids and x['file_name'].lower().endswith(('.avi','.mp4','.mov'))]
    (PROV/'seattle_candidates.json').write_text(json.dumps(vids,indent=2))
    rows=[]
    for i,x in enumerate(vids[:5]):
        url='https://storage.googleapis.com/public-datasets-lila/seattleish-camera-traps/'+x['file_name'];p=DEST/f'seattle_sample_{i:03d}.avi'
        if not p.exists():r=requests.get(url,timeout=60);r.raise_for_status();p.write_bytes(r.content)
        info,ims=frames(p);row={'id':f'seattle_{i:03d}','local_path':str(p),**info};rows.append((row,ims));print(row,flush=True)
    sheet(rows,'seattle_samples.jpg')

if __name__=='__main__':
    for fn in [freiburg_sample,seattle_sample]:
        try:fn()
        except Exception as e:print(fn.__name__,type(e).__name__,str(e),flush=True)
