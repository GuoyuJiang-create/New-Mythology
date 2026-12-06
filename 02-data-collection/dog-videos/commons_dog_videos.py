import json,re,html,time,hashlib,concurrent.futures
from pathlib import Path
from urllib.parse import urlencode
import requests
ROOT=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');PROV=ROOT/'provenance'
S=requests.Session();S.headers['User-Agent']='CanineBehaviourCoursework/1.0 (educational noncommercial research; requests)'
cats=['Videos of dogs','Videos of swimming dogs','Videos of Border Collie','Videos of pugs','Videos of dogs of Slovenia','Videos of Husky','Videos of Deutsch Drahthaars']
rows={}
for cat in cats:
    cont={}
    for page in range(15):
        params={'action':'query','generator':'categorymembers','gcmtitle':'Category:'+cat,'gcmtype':'file','gcmlimit':50,'prop':'imageinfo','iiprop':'url|size|extmetadata','format':'json',**cont}
        try:
            response=S.get('https://commons.wikimedia.org/w/api.php',params=params,timeout=40)
            if not response.ok:
                print(cat,response.status_code,flush=True);break
            j=response.json()
            for p in j.get('query',{}).get('pages',{}).values():
                for x in p.get('imageinfo',[]):
                    ext=x.get('extmetadata',{});v=lambda k:html.unescape(re.sub('<[^>]*>',' ',str(ext.get(k,{}).get('value','')))).strip()
                    w=x.get('width',0);h=x.get('height',0);dur=x.get('duration',0)
                    row={'id':'commons_'+str(p['pageid']),'source':'Wikimedia Commons','event_id':str(p['pageid']),'title':p['title'],'download_url':x['url'].split('?')[0],'source_url':x['descriptionurl'],'width':w,'height':h,'duration':dur,'size':x.get('size',0),'author':v('Artist'),'license':v('LicenseShortName'),'license_url':v('LicenseUrl'),'description':v('ImageDescription'),'categories':v('Categories'),'review_status':'candidate_not_reviewed'}
                    row['technical_eligible']=bool(min(w,h)>=720 and 3<=dur<=120 and row['size']<200_000_000 and row['license'])
                    rows[row['id']]=row
            cont=j.get('continue',{})
            if not cont:break
            time.sleep(.5)
        except Exception as e:print(cat,type(e).__name__,flush=True);break
    print(cat,'cumulative',len(rows),flush=True)
    (PROV/'commons_candidates.json').write_text(json.dumps(list(rows.values()),ensure_ascii=False,indent=2),encoding='utf8')
print('TOTAL',len(rows),'HD candidates',sum(r['technical_eligible'] for r in rows.values()),flush=True)
# Exclude obviously unsuitable scientific/clinical/archival footage before download.
bad=r'polyneuropathy|neurodegenerative|blindness|birth|meat investigation|hot curling|penis|factory \(1904\)|scholz|butcher boy'
eligible=[r for r in rows.values() if r['technical_eligible'] and not re.search(bad,r['title'],re.I)]
dest=ROOT/'candidates';dest.mkdir(exist_ok=True)
def download(row):
    suffix=Path(row['download_url']).suffix or '.webm';p=dest/(row['id']+suffix)
    try:
        if not p.exists():
            with S.get(row['download_url'],stream=True,timeout=(20,90)) as response:
                response.raise_for_status()
                tmp=p.with_suffix(p.suffix+'.part')
                with tmp.open('wb') as f:
                    for chunk in response.iter_content(1024*512):f.write(chunk)
                tmp.replace(p)
        row['local_path']=str(p);row['sha256']=hashlib.sha256(p.read_bytes()).hexdigest();row['download_status']='downloaded_awaiting_visual_review'
    except Exception as e:row['download_status']='error';row['error']=str(e)
    return row
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    for row in pool.map(download,eligible):
        results.append(row)
        (PROV/'commons_downloads.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
        if len(results)%10==0:print('Downloaded/retried',len(results),'/',len(eligible),flush=True)
print('Downloaded:',sum(r['download_status'].startswith('downloaded') for r in results),'awaiting visual review',flush=True)
