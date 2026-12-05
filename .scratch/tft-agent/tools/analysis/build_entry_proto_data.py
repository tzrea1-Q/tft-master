import json,sys,glob,os,re,datetime
chess_path, probe_dir, out, ME = sys.argv[1:5]
raw=open(chess_path,encoding='utf-8').read(); d=json.loads(raw[raw.index('{'):])
units=[]
for c in d['data']:
    en=c['hero_EN_name']
    if not (en.endswith('19') or en.startswith('DA_19_')): continue
    if en.startswith('DA_19_'): en='DA_'+en[6:]+'19'
    try: price=int(c['price'])
    except: continue
    if price<1 or price>5: continue
    units.append({'id':en,'name':c['displayName'],'cost':price,'traits':[t for t in (c['races']+','+c['jobs']).replace('，',',').split(',') if t],'img':'https://game.gtimg.cn/images/lol/act/img/tft/champions/'+c['name']})
keys={u['id']:u['id'] for u in units}
def mapname(n):  # DA_Katarina19 -> DA_19_Katarina
    return keys.get(n)
files=sorted(glob.glob(os.path.join(probe_dir,'snapshots','*_TFTEoGStats.json')))
L=lambda f: json.loads(open(f,'rb').read().decode('utf-8-sig'))
# purchases from log (UTC), map to local (+8)
log=open(os.path.join(probe_dir,'final','TFT.log'),encoding='utf-8-sig',errors='replace').read().splitlines()
buys=[]
for line in log:
    if 'Audio.Event.VO.Unit.Purchase' not in line: continue
    m=re.match(r'\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d)',line); a=re.search(r'\{(DA_[A-Za-z]+19)\}',line)
    if m and a:
        t=datetime.datetime(*map(int,m.groups()))+datetime.timedelta(hours=8)
        buys.append((t.strftime('%H%M%S'),mapname(a.group(1))))
frames=[]; prev='000000'
for f in files[1:-1]:
    ts=os.path.basename(f)[:6]
    sb=L(f)['statsBlock']; me=[p for p in sb['players'] if p['riotIdGameName']==ME][0]
    board=[{'id':mapname(b['championName']),'star':b['starLevel'],'items':len(b['itemNames'])} for b in me['boardPieces'] if mapname(b['championName'])]
    fb=[u for (t,u) in buys if prev< t <=ts and u]
    frames.append({'t':ts,'len':sb['gameLengthSeconds'],'hp':me['health'],'board':board,'buysSinceLast':fb})
    prev=ts
json.dump({'meta':{k:d[k] for k in ('version','season','time')},'units':units,'frames':frames},open(out,'w',encoding='utf-8'),ensure_ascii=False)
print(len(units),'units;',len(frames),'frames;',sum(len(f['buysSinceLast']) for f in frames),'buys mapped')
print([ (f['t'],len(f['board']),f['buysSinceLast']) for f in frames[:6]])
