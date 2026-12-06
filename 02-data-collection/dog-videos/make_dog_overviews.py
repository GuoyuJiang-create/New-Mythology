import json
from pathlib import Path
from PIL import Image,ImageDraw
r=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');p=r/'provenance/quality_screening.json'
data=json.loads(p.read_text(encoding='utf8'))
decisions_path=r/'provenance/visual_decisions.json'
decisions=json.loads(decisions_path.read_text()) if decisions_path.exists() else {}
def eligible_for_visual(x):
    if x.get('technical_pass'):return True
    if (x.get('dog_presence',0)>=.5 and x.get('median_dog_area',0)>=.04
            and x.get('median_sharpness',0)>=60 and x.get('median_dog_pixels',0)>=240
            and set(x.get('rejection_reasons',[])) <= {'dog_frequently_cut_off','dog_not_continuously_visible'}):
        return True  # Manual review must check whether a detector missed visible close-up dogs.
    # Large, sharp close-ups need human review: a dog box touching the frame
    # does not tell us whether the visible face/ears/muzzle are cut off.
    return (x.get('rejection_reasons')==['dog_frequently_cut_off']
            and x.get('dog_presence',0)>=.75 and x.get('median_dog_area',0)>=.10
            and x.get('median_sharpness',0)>=60)
passed=sorted([x for x in data.values() if eligible_for_visual(x) and x['id'] not in decisions],key=lambda x:(x['source'],x['id']))
index={}
for start in range(0,len(passed),16):
    rows=passed[start:start+16];board=Image.new('RGB',(1280,900),'white');d=ImageDraw.Draw(board)
    for i,row in enumerate(rows):
        ix=start+i;index[str(ix)]=row['id'];x=(i%4)*320;y=(i//4)*225
        im=Image.open(r/'review'/(row['id']+'_representative.jpg'));im.thumbnail((315,178));board.paste(im,(x,y+42))
        label=f"{ix}: {row['id']}\n{row['duration']:.1f}s area={row['median_dog_area']:.2f} clarity={row['median_sharpness']:.0f}"+(' CLOSE-UP REVIEW' if not row.get('technical_pass') else '')
        d.multiline_text((x+3,y+2),label,fill='black',spacing=2)
    board.save(r/'review'/f'quality_overview_{start//16:02d}.jpg')
(r/'provenance/overview_index.json').write_text(json.dumps(index,indent=2),encoding='utf8')
print('Overview items',len(passed),'sheets',(len(passed)+15)//16)
