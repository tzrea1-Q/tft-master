import json,os,random,re,sys,base64
SP=sys.argv[1]; OUT=sys.argv[2]
meta=json.load(open(f'{SP}/p07/meta.json',encoding='utf-8')); zh=json.load(open(f'{SP}/p07/zhang.json',encoding='utf-8'))
def ours(i):
    t=open(f'{SP}/p07/ours/situation-{i}.txt',encoding='utf-8').read().strip()
    m=re.search(r'【指令】(.*?)\n\s*【解释】(.*)',t,re.S)
    c=m.group(1).strip(); body=m.group(2).strip()
    lines=[re.sub(r'^\s*(?:[-•·]|\d+[.、])\s*','',l).strip() for l in body.splitlines() if l.strip()]
    return c,lines
rng=random.Random(20261205)
items=[]; key={}
for m in meta:
    i=m['id']; oc,ol=ours(i); z=zh[i]
    A={'c':oc,'r':ol}; B={'c':z['c'],'r':[z['r']]}
    if rng.random()<0.5: items.append(dict(m,a=A,b=B)); key[i]='A'
    else: items.append(dict(m,a=B,b=A)); key[i]='B'
k=base64.b64encode(json.dumps(key).encode()).decode()
html=open(f'{SP}/scripts/eval_template.html',encoding='utf-8').read()
html=html.replace('/*ITEMS*/[]',json.dumps(items,ensure_ascii=False)).replace('/*KEY*/""',json.dumps(k))
open(OUT,'w',encoding='utf-8').write(html); print('ours side:',key)
