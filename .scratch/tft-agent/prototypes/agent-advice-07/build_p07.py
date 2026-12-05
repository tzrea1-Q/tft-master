import json,re,os,glob,datetime,sys
SP=sys.argv[1]; ME=sys.argv[2]
G=os.path.join(SP,'gtimg'); PROBE=glob.glob(os.path.join(SP,'probe2-extract','*'))[0]; OUT=os.path.join(SP,'p07','packs')
def L(f):
    t=open(os.path.join(G,f),encoding='utf-8').read(); d=json.loads(t[t.index('{'):]); x=d['data']; return list(x.values()) if isinstance(x,dict) else x
def strip(s): return re.sub(r'<br\s*/?>',' ',re.sub(r'<(?!br)[^>]+>','',s or '')).replace('  ',' ').strip()
def norm(en):
    m=re.match(r'DA_19_(\w+)$',en); return 'DA_'+m.group(1)+'19' if m else en
chess=[c for c in L('chess.js') if c.get('hero_EN_name','').endswith('19') or c.get('hero_EN_name','').startswith('DA_19_')]
U={}
for c in chess:
    if c['price'] not in ('1','2','3','4','5'): continue
    U.setdefault(norm(c['hero_EN_name']),c)
CN={k:v['displayName'] for k,v in U.items()}
races=L('race.js'); jobs=L('job.js')
traits={t['name']:t for t in races+jobs}
equips=L('equip.js'); EN2EQ={e['englishName']:e for e in equips}
hexes=L('hex.js'); HEX={h['augments']:h for h in hexes}; HEXN={h['name']:h for h in hexes}
EQN={e['name']:e for e in equips}
def eqname(en): return EN2EQ[en]['name'] if en in EN2EQ else en
def unit_traits(en):
    c=U[en]; return [t for t in (c['races']+','+c['jobs']).split(',') if t]

# ---------- knowledge.md (shared, no game-specific info) ----------
K=['# 知识包（数据库 + 攻略库样本 + 引擎假设）','','> 来源标注：[DB-弈子] [DB-羁绊] [DB-装备] [DB-海克斯] = 腾讯官方静态数据 game.gtimg.cn tft/js/*.js（版本 16.23，2026.S19）；[攻略#id] = 腾讯官方阵容推荐 lineup_detail_total.json（S19）；[假设] = 未经核实的引擎参数。','']
K+=['## 1. 弈子 [DB-弈子]','','| 弈子 | 费用 | 羁绊 | 定位 | 技能简述 |','|---|---|---|---|---|']
for en,c in sorted(U.items(),key=lambda kv:(int(kv[1]['price']),kv[1]['displayName'])):
    K.append(f"| {c['displayName']} | {c['price']} | {c['races']}/{c['jobs']} | {c.get('chessRole','')} | {strip(c.get('skillIntroduce',''))[:90]} |")
K+=['','## 2. 羁绊 [DB-羁绊]','']
for t in races+jobs:
    lv=t.get('level') or {}
    if not any(t['name'] in (U[u]['races']+','+U[u]['jobs']).split(',') for u in U): continue
    K.append(f"- **{t['name']}**（档位 {'/'.join(sorted(lv.keys(),key=int))}）：{strip(t.get('introduce',''))[:220]}")
    for k in sorted(lv.keys(),key=int): K.append(f"  - ({k}) {strip(lv[k])[:160]}")
K+=['','## 3. 装备 [DB-装备]','','散件：'+'、'.join(f"{e['name']}({strip(e['effect'])})" for e in equips if e['type']=='1' and e['isShow']=='1'),'','| 成装 | 合成 | 效果 |','|---|---|---|']
for e in equips:
    if e['type']=='2' and e['formula'] and e['isShow']=='1':
        K.append(f"| {e['name']} | {' + '.join(eqname(p) for p in e['formula'].split(','))} | {strip(e['effect'])[:120]} |")
K+=['','## 4. 官方阵容推荐（攻略库样本）','']
lineups=json.load(open(os.path.join(G,'lineup_s19.json')))['lineup_list']
LU=[]
for x in lineups:
    d=json.loads(x['detail'],strict=False)
    heroes=[h for h in d.get('hero_location',[]) if h.get('chess_type')=='hero']
    core=[norm(h['hero_id']) for h in heroes]
    LU.append((x['id'],d['line_name'],set(core)))
    au=(x.get('lineupauthor_data') or {}).get('name','')
    def hx(s): return '、'.join(HEX[i]['name'] if i in HEX else i for i in (s or '').split(',') if i)
    K.append(f"### [攻略#{x['id']}] {d['line_name']}（评级 {x['quality']}，作者 {au}，更新 {x['update_time']}）")
    K.append('- 成型：'+'、'.join(f"{CN.get(norm(h['hero_id']),h['hero_id'])}{h.get('numStar','')}★"+(f"[{'/'.join(eqname(e) for e in h['equipment_id'].split(',') if e)}]" if h.get('equipment_id') else '')+('(主C)' if h.get('is_carry_hero') else '') for h in heroes))
    K.append(f"- 等级节奏：前期 {d.get('needLevel_early')} / 中期 {d.get('needLevel_middle')} / 成型 {d.get('needLevel')}")
    hb=d.get('hexbuff') or {}
    if hb: K.append(f"- 推荐海克斯：{hx(hb.get('recomm'))}；可替换：{hx(hb.get('replace'))}")
    if d.get('hero_task_id_list'): K.append(f"- 需解锁弈子：{'、'.join(CN.get(norm(i),i) for i in d['hero_task_id_list'])}")
    for k,lab in [('hero_task_info','解锁'),('early_info','前期'),('d_time','D牌节奏'),('equipment_info','装备'),('hex_info','海克斯'),('location_info','站位'),('enemy_info','克制/强度')]:
        v=strip(d.get(k,''))
        if v: K.append(f"- {lab}：{v[:400]}")
    K.append('')
K+=['## 5. 引擎参数 [假设]','','以下商店概率与卡池张数**未经 S19 官方核实**，取近几个赛季的常见值；引用时必须注明「按假设参数估算」。','',
'| 等级 | 1费 | 2费 | 3费 | 4费 | 5费 |','|---|---|---|---|---|---|',
'| 6 | 25% | 40% | 30% | 5% | 0% |','| 7 | 19% | 30% | 35% | 15% | 1% |','| 8 | 15% | 20% | 32% | 30% | 3% |','| 9 | 10% | 17% | 25% | 33% | 15% |','| 10 | 5% | 10% | 20% | 40% | 25% |','',
'每种弈子卡池张数：1费 30、2费 25、3费 18、4费 10、5费 9。每次刷新 2 金、5 格。计算时只扣除玩家自己持有的张数（乐观上限，见「确定性引擎的范围」）。','',
'利息：每 10 金 +1，上限 5（50 金）。','']
open(os.path.join(OUT,'knowledge.md'),'w',encoding='utf-8').write('\n'.join(K))

# ---------- game timeline ----------
snaps=[]
for f in sorted(glob.glob(os.path.join(PROBE,'snapshots','*_TFTEoGStats.json'))):
    sb=json.loads(open(f,'rb').read().decode('utf-8-sig'))['statsBlock']
    me=[p for p in sb['players'] if p['riotIdGameName"]==ME]
    if not me or me[0]['health']<0: continue
    t=os.path.basename(f)[:6]; snaps.append((f"{t[:2]}:{t[2:4]}:{t[4:]}",me[0]))
log=open(os.path.join(PROBE,'final','TFT.log'),encoding='utf-8-sig',errors='replace').read().splitlines()
buys=[]
for line in log:
    if 'Audio.Event.VO.Unit.Purchase' not in line: continue
    m=re.match(r'\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d)',line); a=re.search(r'\{(DA_[A-Za-z0-9_]+)\}',line)
    if m and a:
        t=datetime.datetime(*map(int,m.groups()))+datetime.timedelta(hours=8)
        buys.append((t.strftime('%H:%M:%S'),CN.get(norm(a.group(1)),a.group(1))))
def board_str(bp): return '、'.join(f"{CN.get(norm(b['championName']),b['championName'])}{b['starLevel']}★"+(f"[{'/'.join(eqname(i) for i in b['itemNames'])}]" if b['itemNames'] else '') for b in bp)

S=[
 dict(id='01',round='3-2',t='11:05:23',info={},ask='系统提示你选择一个海克斯强化（符文），三个选项见下。选哪个？',opts=('hex',['皮纳塔','是我，宝贝！','意外之礼+'])),
 dict(id='02',round='3-3',t='11:06:55',info={'金币':61},ask='马上是选秀回合。选秀抢什么？这一阶段怎么运营？',opts=('item',['拳套','负极斗篷','女神之泪','巨人腰带','反曲之弓'])),
 dict(id='03',round='3-5',t='11:08:44',info={'等级':7},ask='怎么过渡？'),
 dict(id='04',round='4-2',t='11:13:13',info={},ask='系统提示你选择一个海克斯强化（符文），三个选项见下。选哪个？',opts=('hex',['灵魂唤醒','黄金赌约++','摇钱树'])),
 dict(id='05',round='4-3',t='11:15:25',info={'金币':65,'等级':8},ask='现在是 D 牌还是升级？'),
 dict(id='06',round='4-6',t='11:17:50',info={'等级':8},ask='我发现我还没有解锁扎克，我当前差什么棋子解锁？'),
 dict(id='07',round='5-1',t='11:19:45',info={'金币':58,'等级':8},ask='接下来怎么打？'),
 dict(id='08',round='5-2',t='11:21:25',info={},ask='你获得一个散件锻造器，四个选项见下。选哪个、给谁？',opts=('item',['负极斗篷','女神之泪','拳套','锁子甲'])),
 dict(id='09',round='5-7',t='11:25:49',info={'等级':'9（场上 9 个弈子推断）'},ask='选秀回合，可抢的成装见下。抢哪个、给谁？',opts=('item',['朔极之矛','海克斯科技枪刃','珠光护手','虚空之杖'])),
 dict(id='10',round='6-2',t='11:27:09',info={'等级':'9（场上 9 个弈子推断）'},ask='你获得一个成装锻造器，五个选项见下。选哪个、给谁？另外，接下来怎么打？',opts=('item',['巨龙之爪','虚空之杖','朔极之矛','死亡之刃','巨人杀手'])),
]
def lv_of(t,n):
    ks=sorted(map(int,(traits[t].get('level') or {}).keys())); act=[k for k in ks if n>=k]
    return ks, (act[-1] if act else 0)
meta=[]
for s in S:
    cur=[x for x in snaps if x[0]<=s['t']][-1]; prev=[x for x in snaps if x[0]<cur[0]]
    me=cur[1]; bp=me['boardPieces']
    names=set(norm(b['championName']) for b in bp)
    tc={}
    for u in names:
        if u in U:
            for t in unit_traits(u): tc[t]=tc.get(t,0)+1
    P=[f"# 局面 {s['id']}：{s['round']} 回合",'',
       '> 这是一局真实对局中的一个时刻。你只知道下面列出的信息（以及知识包），不知道这局之后发生了什么。','',
       '## 对局状态',f"- 回合：{s['round']}（备战阶段）",
       f"- 场上弈子（来自对局文件，{cur[0]} 备战阶段开始时）：{board_str(bp)}",
       f"- 血量：{me['health']}；当前名次：{me['ffaStanding']}"]
    for k,v in s['info'].items(): P.append(f"- {k}：{v}（屏幕识别）")
    for k in ('金币','等级'):
        if k not in s['info']: P.append(f"- {k}：未知")
    P+=['- 备战席：未知（用户未录入）','- 对手信息：对局中不使用','']
    P+=['## 对局过程（对局记录）','','每个备战阶段开始时的场上弈子：']
    for t,m in prev[-8:]: P.append(f"- {t}（血量 {m['health']}）：{board_str(m['boardPieces'])}")
    bb=[b for b in buys if b[0]<=s['t']]
    P+=['',f"日志中的购买记录（共 {len(bb)} 次，最近 15 次）："+'；'.join(f"{t} {n}" for t,n in bb[-15:]),'']
    P+=['## 引擎输出（确定性计算）','','当前羁绊（场上不同弈子计数）：']
    for t,n in sorted(tc.items(),key=lambda kv:-kv[1]):
        ks,a=lv_of(t,n) if t in traits else ([],0)
        P.append(f"- {t} {n}（档位 {'/'.join(map(str,ks))}，已激活 {a if a else '无'}）")
    sc=sorted(((len(names&core)/max(1,len(core)),lid,ln,core) for lid,ln,core in LU),reverse=True)[:3]
    P+=['','与官方阵容的匹配度（场上弈子 ∩ 成型弈子 / 成型弈子数）：']
    for r,lid,ln,core in sc:
        P.append(f"- [攻略#{lid}] {ln}：{r:.0%}；已有 {'、'.join(CN.get(u,u) for u in core&names) or '无'}；缺 {'、'.join(CN.get(u,u) for u in core-names)}")
    P+=['','场上弈子定位：'+'；'.join(f"{CN.get(u,u)}={U[u].get('chessRole','')}" for u in names if u in U),'']
    if 'opts' in s:
        kind,ops=s['opts']; P+=['## 可选项','']
        for o in ops:
            if kind=='hex': h=HEXN.get(o); P.append(f"- **{o}** [DB-海克斯]：{strip(h['description']) if h else '（数据库无此条）'}")
            else:
                e=EQN.get(o); P.append(f"- **{o}** [DB-装备]：{strip(e['effect']) if e else '（数据库无此条）'}"+(f"（合成：{' + '.join(eqname(p) for p in e['formula'].split(','))}）" if e and e['formula'] else ''))
        P.append('')
    P+=['## 用户的问题','',s['ask'],'']
    open(os.path.join(OUT,f"situation-{s['id']}.md"),'w',encoding='utf-8').write('\n'.join(P))
    meta.append(dict(id=s['id'],round=s['round'],snap=cur[0],board=board_str(bp),hp=me['health'],info=s['info'],ask=s['ask'],opts=s.get('opts')))
json.dump(meta,open(os.path.join(SP,'p07','meta.json'),'w',encoding='utf-8'),ensure_ascii=False,indent=1)
print('ok',len(meta),os.path.getsize(os.path.join(OUT,'knowledge.md')))
