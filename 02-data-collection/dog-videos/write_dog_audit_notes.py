import csv,json
from pathlib import Path
R=(Path(__file__).resolve().parents[2] / '01-notebooks-role-assignment-and-dog-video-analysis' / 'dog-video-analysis')
retrieval=[
('resting','dog_0026','visible','Side-lying posture with raised/relatively still forepaws across the inspected samples; this does not establish sleep or comfort.'),
('resting','dog_0188','visible','Dog stays low on the ground while head and camera orientation change; rest-like posture is visible.'),
('resting','dog_0000','visible','Side-lying dog is touched by a hand; posture fits the visual query but motivation is unverified.'),
('person_attention','dog_0214','visible','Dogs orient toward a person holding/eating food. The edited person comparison is not evidence of preference or affection.'),
('person_attention','dog_0168','visible','At a food table, dogs face a person/held food in middle and final samples; competing social and food contexts remain.'),
('person_attention','dog_0130','mixed','Person, adult dog, puppy and toys are visible, but upward person-directed attention is not consistent across the three samples.'),
('sniffing','dog_0246','visible','Middle sample shows nose close to paving; other samples show walking. Sniffing remains an action hypothesis.'),
('sniffing','dog_0182','visible','Middle and final samples show nose-to-ground posture; this is the same source/dog group as another high-ranked result.'),
('sniffing','dog_0323','not_visible_in_inspected_samples','The dog stands with its head raised in the inspected samples. This high-ranked result does not visibly support the nose-to-ground description.'),
]
with (R/'retrieval_spot_checks.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.writer(f);w.writerow(['query_name','video_id','visible_cue_in_three_samples','inspection_note']);w.writerows(retrieval)
spots=[
('dog_0143_f06','cat','dog','A fluffy white dog is visible; the cat label is a false positive in this inspected frame.'),
('dog_0199_f00','cat','dog','The close-up shows a white dog; high confidence does not make the cat label correct.'),
('dog_0232_f03','cat','cat','A cat is visibly seated on the piano above the dog; a cat detection can also be genuine context.'),
]
with (R/'detection_spot_checks.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.writer(f);w.writerow(['frame_id','model_label','visually_observed_subject','inspection_note']);w.writerows(spots)
meta=json.loads((R/'metadata.json').read_text(encoding='utf8'))
audit={'review_scope':'Eight evenly spaced visual samples per final source video; not every second watched; AI-assisted review is not expert ground truth','final_metadata_sha256':__import__('hashlib').sha256((R/'metadata.csv').read_bytes()).hexdigest(),'reviewed_final_ids':[x['id'] for x in meta],'reviewed_final_count':len(meta),'initial_storyboards':'review/final_storyboards','replacement_storyboards':['review/new_final/batch_0.jpg','review/new_final/batch_1.jpg','review/new_final/batch_2.jpg','review/new_final/batch_3.jpg','review/new_final/batch_4.jpg','review/new_final/last_four.jpg'],'retrieval_case_scope':'Three sampled frames from the top three videos for each of three queries; not a benchmark accuracy estimate','detector_case_scope':'Three selected frames; two apparent dog-to-cat confusions and one visible contextual cat; not dataset-wide error rate'}
(R/'provenance/final_visual_audit.json').write_text(json.dumps(audit,indent=2),encoding='utf8')
print('Final sequence audit, retrieval cases and detector cases saved')
