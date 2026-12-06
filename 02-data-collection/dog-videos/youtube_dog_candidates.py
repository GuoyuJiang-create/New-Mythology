import os
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
import yt_dlp,concurrent.futures,threading,json,random,hashlib,shutil
from pathlib import Path
import imageio_ffmpeg
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');P=ROOT/'provenance';DEST=ROOT/'candidates'
ffdir=ROOT/'tools';ffdir.mkdir(exist_ok=True)
ff=ffdir/'ffmpeg.exe'
if not ff.exists():shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(),ff)
events=json.loads((P/'pawgaze_candidates.json').read_text(encoding='utf8'));random.Random(47).shuffle(events)
result_path=P/'youtube_downloads.json';prior=json.loads(result_path.read_text(encoding='utf8')) if result_path.exists() else []
known={x['id'] for x in prior};events=[x for x in events if x['id'] not in known]
stop=threading.Event()
class Logger:
    def debug(self,msg):pass
    def warning(self,msg):pass
    def error(self,msg):
        if '429' in msg or 'confirm you' in msg.lower():stop.set()
def filter_video(info,*,incomplete=False):
    dur=info.get('duration')
    if dur is not None and not 4<=dur<=120:return 'Outside 4–120 second collection window'
def enough():
    q=P/'quality_screening.json'
    try:
        j=json.loads(q.read_text(encoding='utf8'));passed=[x for x in j.values() if x.get('technical_pass')]
        return len({(x['source'].split(' via ')[0],x['event_id']) for x in passed})>=365
    except Exception:return False
def one(event):
    if stop.is_set() or enough():return None
    row=dict(event);p=DEST/(row['id']+'.mp4')
    opts={'quiet':True,'no_warnings':True,'noprogress':True,'logger':Logger(),'socket_timeout':25,'retries':1,'fragment_retries':1,'noplaylist':True,
          'format':'bestvideo[ext=mp4][vcodec^=avc1][width>=720][height>=720][width<=1920][height<=1920]+bestaudio[ext=m4a]/best[ext=mp4][width>=720][height>=720][width<=1920][height<=1920]',
          'outtmpl':str(DEST/(row['id']+'.%(ext)s')),'merge_output_format':'mp4','ffmpeg_location':str(ffdir),'max_filesize':180_000_000,'match_filter':filter_video,'overwrites':False}
    try:
        with yt_dlp.YoutubeDL(opts) as dl:
            info=dl.extract_info(row['source_url'],download=True)
        if not info or not p.exists():row.update(download_status='skipped');return row
        row.update(title=info.get('title',''),author=info.get('uploader',''),channel_id=info.get('channel_id',''),duration=info.get('duration'),width=info.get('width'),height=info.get('height'),fps=info.get('fps'),
                   license=info.get('license') or 'No explicit reuse licence reported by source metadata',rights_note='Original creator retains copyright. Private noncommercial coursework collection; no permission for redistribution is inferred.',
                   description=info.get('description','')[:2000],local_path=str(p),sha256=hashlib.sha256(p.read_bytes()).hexdigest(),download_status='downloaded',review_status='awaiting_review',dog_group=info.get('channel_id','unknown'))
    except Exception as e:row.update(download_status='error',error=str(e)[:600])
    return row
results=prior
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    # Dispatch modest batches so collection stops once the quality-screened pool is sufficient.
    for start in range(0,len(events),12):
        if stop.is_set() or enough():break
        for row in pool.map(one,events[start:start+12]):
            if row:
                results.append(row)
                result_path.write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        downloaded=sum(x.get('download_status')=='downloaded' for x in results)
        print('Public dog source checks:',len(results),'downloaded candidates:',downloaded,flush=True)
        if downloaded>=550:break
print('DONE source checks',len(results),'downloaded',sum(x.get('download_status')=='downloaded' for x in results),'source access stop',stop.is_set(),flush=True)
