import re
import csv, json, sys
gaps=list(csv.DictReader(open('english-gaps.csv',encoding='utf-8')))
state=json.load(open('research-state.json',encoding='utf-8'))
out=[]
for r in gaps:
    s=state.get(r['slug'])
    if not s: continue
    field=r['field']
    cand=s.get(field) or s.get({'city_en':'city_en','name_en':'name_en'}.get(field,''))
    if field=='one_line_en' and s.get('city_en'):
        # replace the Arabic city run inside the English sentence with the English city
        cand=re.sub(r'[\u0600-\u06FF][\u0600-\u06FF\s/()\u060C]*', s['city_en'], r['current_value'], count=1)
    out.append({'slug':r['slug'],'field':field,'current_value':r['current_value'],
                'candidate':cand or '','source_url':s.get('site') or '','confidence':s['status'],'note':s['note']})
w=csv.DictWriter(open('english-gaps-candidates.csv','w',newline='',encoding='utf-8'),fieldnames=['slug','field','current_value','candidate','source_url','confidence','note'])
w.writeheader(); w.writerows(out)
from collections import Counter
c=Counter(x['confidence'] for x in out)
print('rows',len(out),dict(c))
print('companies covered',len(state),'of',len({r['slug'] for r in gaps}))
