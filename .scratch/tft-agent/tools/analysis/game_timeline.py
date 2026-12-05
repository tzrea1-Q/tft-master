import json,sys,glob,os,re
P=sys.argv[1]; chess=sys.argv[2]; ME=sys.argv[3]
txt=open(chess,encoding='utf-8').read()
data=json.loads(txt[txt.index('{'):]) if not txt.strip().startswith('{') else json.loads(txt)
cn={}
for c in data['data']:
    en=c.get('hero_EN_name','')
    m=re.match(r'DA_19_(\w+)',en)
    if m: en='DA_'+m.group(1)+'19'
    cn[en]=c['displayName']
files=sorted(glob.glob(os.path.join(P,'snapshots','*_TFTEoGStats.json')))
L=lambda f: json.loads(open(f,'rb').read().decode('utf-8-sig'))
for f in files:
    sb=L(f)['statsBlock']; me=[p for p in sb['players'] if p['riotIdGameName']==ME][0]
    bp=me['boardPieces']
    s=' '.join(f"{cn.get(b['championName'],b['championName'])}{b['starLevel']}" + (f"[{','.join(i.replace('TFT_Item_','').replace('TFT19_Item_','') for i in b['itemNames'])}]" if b['itemNames'] else '') for b in bp)
    t=os.path.basename(f)[:6]
    print(f"{t[:2]}:{t[2:4]}:{t[4:]} hp={me['health']} rank={me['ffaStanding']} n={len(bp)} | {s}")
