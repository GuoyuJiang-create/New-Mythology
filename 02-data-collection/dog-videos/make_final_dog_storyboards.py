import time,csv,json
from pathlib import Path
from PIL import Image,ImageDraw
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis');p=R/'workshop2_data/frames.csv'
while not p.exists():time.sleep(5)
rows=list(csv.DictReader(p.open(encoding='utf8')));videos={}
for row in rows:videos.setdefault(row['video_id'],[]).append(row)
out=R/'review/final_storyboards';out.mkdir(exist_ok=True)
ids=sorted(videos)
for start in range(0,len(ids),10):
    board=Image.new('RGB',(1280,1200),'white');d=ImageDraw.Draw(board)
    for iy,uid in enumerate(ids[start:start+10]):
        for ix,row in enumerate(sorted(videos[uid],key=lambda x:int(x['sample_index']))):
            im=Image.open(row['local_path']);im.thumbnail((158,94));x=ix*160;y=iy*120
            board.paste(im,(x,y+20));d.text((x+2,y+2),f"{uid} {float(row['time_seconds']):.1f}s",fill='black')
    board.save(out/f'final_{start//10:02d}.jpg',quality=93)
print('Final ordered eight-frame storyboards',len(ids),'videos',flush=True)
