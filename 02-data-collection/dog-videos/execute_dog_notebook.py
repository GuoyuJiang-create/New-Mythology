import os,time,json,traceback,hashlib
from datetime import datetime,timezone
os.environ['MKL_THREADING_LAYER']='SEQUENTIAL'
from pathlib import Path
import nbformat
from nbclient import NotebookClient
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis')
while not (R/'metadata.csv').exists():time.sleep(5)
path=R/'Dog Video Analysis.ipynb';nb=nbformat.read(path,as_version=4)
client=NotebookClient(nb,timeout=2400,kernel_name='python3',resources={'metadata':{'path':str(R)}})
start=time.time()
binding={'started_utc':datetime.now(timezone.utc).isoformat(),'metadata_sha256':hashlib.sha256((R/'metadata.csv').read_bytes()).hexdigest(),'companion_sha256':hashlib.sha256((R/'dog_workshop.py').read_bytes()).hexdigest()}
(R/'execution_report.json').write_text(json.dumps({**binding,'status':'running'},indent=2),encoding='utf8')
def progress(cell,cell_index,**kwargs):
    print('Cell',cell_index,'of',len(nb.cells),'starting',flush=True)
client.on_cell_start=progress
try:
    client.execute();nbformat.write(nb,path)
    report={'success':True,'seconds':round(time.time()-start,1),'code_cells':sum(c.cell_type=='code' for c in nb.cells),'error_outputs':sum(o.output_type=='error' for c in nb.cells if c.cell_type=='code' for o in c.outputs)}
except Exception as e:
    nbformat.write(nb,path);report={'success':False,'seconds':round(time.time()-start,1),'error':str(e)};traceback.print_exc()
report.update(binding)
(R/'execution_report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(report,flush=True)
if not report['success']:raise SystemExit(1)
