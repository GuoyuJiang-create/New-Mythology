import concurrent.futures, csv, html, json, re, time
from pathlib import Path
from urllib.parse import quote
import requests

ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis')
ROOT.mkdir(exist_ok=True)
(ROOT/'provenance').mkdir(exist_ok=True)
S=requests.Session()
S.headers['User-Agent']='CanineBehaviourCoursework/1.0 (noncommercial educational research; requests)'

def get(url,params=None):
    for attempt in range(3):
        r=S.get(url,params=params,timeout=60)
        if r.status_code in (429,503):time.sleep(5*(attempt+1));continue
        r.raise_for_status();return r
    raise RuntimeError(url)

def clean(s):return html.unescape(re.sub('<[^>]+>',' ',s or '')).strip()

def commons():
    api='https://commons.wikimedia.org/w/api.php';queue=['Category:Videos of dogs'];seen=set();videos={}
    while queue:
        cat=queue.pop(0)
        if cat in seen:continue
        seen.add(cat);cont={}
        while True:
            j=get(api,{'action':'query','list':'categorymembers','cmtitle':cat,'cmlimit':500,'format':'json',**cont}).json()
            for x in j.get('query',{}).get('categorymembers',[]):
                if x['ns']==14:queue.append(x['title'])
                elif x['ns']==6:videos[x['pageid']]=x['title']
            cont=j.get('continue',{})
            if not cont:break
        time.sleep(.15)
    rows=[];ids=list(videos)
    for start in range(0,len(ids),40):
        j=get(api,{'action':'query','pageids':'|'.join(map(str,ids[start:start+40])),'prop':'imageinfo','iiprop':'url|size|extmetadata','format':'json'}).json()
        for page in j.get('query',{}).get('pages',{}).values():
            for info in page.get('imageinfo',[]):
                ext=info.get('extmetadata',{});val=lambda k:clean(ext.get(k,{}).get('value',''))
                dur=info.get('duration',0);w=info.get('width',0);h=info.get('height',0)
                row={'id':'commons_'+str(page['pageid']),'source':'Wikimedia Commons','title':page['title'],'source_url':info['descriptionurl'],'download_url':info['url'].split('?')[0],
                     'author':val('Artist'),'license':val('LicenseShortName'),'license_url':val('LicenseUrl'),'description':val('ImageDescription'),'categories':val('Categories'),
                     'width':w,'height':h,'duration':dur,'size':info.get('size',0),'event_id':str(page['pageid']),'review_status':'candidate_not_reviewed'}
                row['technical_eligible']=bool(min(w,h)>=720 and 3<=dur<=120 and row['size']<=200_000_000 and row['license'])
                rows.append(row)
        time.sleep(.2)
    print('Commons:',len(rows),'videos;',sum(x['technical_eligible'] for x in rows),'meet technical minimum',flush=True)
    return rows

def interpet():
    base='https://huggingface.co/api/datasets/ohicarip/interpet4d/tree/main/'
    dirs=[];url=base+'video?limit=1000'
    while url:
        r=get(url);dirs.extend(x for x in r.json() if x['type']=='directory');url=r.links.get('next',{}).get('url')
    captions=get('https://huggingface.co/datasets/ohicarip/interpet4d/raw/main/video_caption/captions.json').json()
    def one(d):
        cid=d['path'].split('/')[-1];entries=get(base+quote(d['path'],safe='/')).json()
        options=[{'path':x['path'],'size':x['size'],'url':'https://huggingface.co/datasets/ohicarip/interpet4d/resolve/main/'+quote(x['path'],safe='/')} for x in entries if x['path'].lower().endswith('.mp4')]
        caption=captions.get(cid,{})
        return {'id':cid,'source':'InterPet4D','title':cid,'event_id':cid,'source_url':'https://huggingface.co/datasets/ohicarip/interpet4d/tree/main/'+d['path'],
                'author':'Peng et al. (2026)','license':'CC BY-NC 4.0','license_url':'https://creativecommons.org/licenses/by-nc/4.0/',
                'description':caption.get('caption',''),'duration':caption.get('duration_seconds'),'camera_options':options,'review_status':'candidate_not_reviewed'}
    rows=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for i,row in enumerate(pool.map(one,dirs)):
            rows.append(row)
            if (i+1)%50==0:print('InterPet candidate events:',i+1,flush=True)
    print('InterPet:',len(rows),'events (camera angles not counted separately)',flush=True)
    return rows

all_rows=[]
for name,fn in [('commons',commons),('interpet',interpet)]:
    try:
        rows=fn();(ROOT/'provenance'/f'{name}_candidates.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8');all_rows+=rows
    except Exception as e:print(name,'ERROR',str(e),flush=True)
print('TOTAL candidate events:',len(all_rows),flush=True)
(ROOT/'provenance/candidates.json').write_text(json.dumps(all_rows,ensure_ascii=False,indent=2),encoding='utf8')
