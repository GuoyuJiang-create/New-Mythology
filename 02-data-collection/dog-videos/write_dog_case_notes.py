import csv,json
from pathlib import Path
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis')
cases=[
('dog_0000','Dog lies on its side while a hand touches its upper body; posture remains broadly similar across samples.','Resting or tolerating/participating in contact may explain the scene.','Immobility or side exposure can have other meanings; comfort cannot be established from posture alone.'),
('dog_0008','Seated Dalmatian repeatedly faces an extended hand/person; it begins to rise in later samples.','Attention to a person, possibly anticipating a cue or reward.','The hand may be directing movement; food is not clearly established and looking up does not prove affection.'),
('dog_0010','Leashed dog alternates walking with lowering its nose near the paving, then lifts its head.','Possible scent investigation during a walk.','Nose proximity is visible, but actual sniffing and its motivation are not confirmed without denser observation/audio.'),
('dog_0017','Golden dog lies with forelegs forward and head raised; another dog passes nearby.','Rest-like posture while remaining attentive to the surroundings.','Fatigue, a learned down cue or another situational response could produce a similar pose.'),
('dog_0027','Black dog changes from a curled/side posture to a raised head and extended forelegs.','A change in attention or readiness to engage is possible.','Camera/handler movement may explain the change; it is not evidence of a specific emotion transition.'),
('dog_0035','Several dogs are close together; two repeatedly bring their heads near each other while changing position.','Possible social investigation or interaction.','Contact alone cannot distinguish relaxed play, arousal or tension; the wider sequence and body stiffness need review.'),
('dog_0043','Dog repeatedly rises onto its hind legs toward a standing person/hand, then returns to the floor.','Possible response to a cue or attempt to access attention/reward.','The same movement could occur with high arousal or frustration; neither dominance nor happiness is established.'),
('dog_0078','Dog remains low on the grass and repeatedly brings its mouth/head to a ball-like object.','Possible object play or manipulation.','Ownership, guarding and emotional state cannot be inferred from proximity to the object alone.'),
]
rows=[]
meta={x['id']:x for x in json.loads((R/'metadata.json').read_text(encoding='utf8'))}
for uid,cue,intent,alternative in cases:
    if uid not in meta:continue
    rows.append({'video_id':uid,'source':meta[uid]['source'],'visible_cues':cue,'possible_interpretation_unverified':intent,'alternative_and_limit':alternative,'review_basis':'AI-assisted visual review of eight ordered sampled frames; not expert ground truth','source_url':meta[uid]['source_url']})
with (R/'manual_case_notes.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
print('Evidence/interpretation/alternative cases:',len(rows))
