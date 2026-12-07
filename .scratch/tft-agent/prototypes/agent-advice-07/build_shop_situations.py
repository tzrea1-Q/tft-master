"""PROTOTYPE (throwaway): add shop-bearing regression situations (11+) from a tft-validate.ps1 recording.

Same pack format as build_p07.py, plus a shop section read by OCR (prototypes/ocr-19/ocr_hud.py -> hud.json).
Reuses the existing knowledge.md (units, traits, lineups) so the new packs retrieve against the same knowledge.

Timing (issue 19): TFTEoGStats.json is rewritten when a planning phase ENDS. Two kinds of situation:
- "end" (11-16): shot ~2 s after that write. Board, gold, level and the partly bought shop are all from the end of
  that planning phase, a few seconds before combat.
- "start" (17+): shot as a planning phase begins, with a fresh shop. The board is the last one written (what went into
  the previous fight, still the current board); health and standing come from the next write, since the previous
  fight's damage is only in the file once this planning phase ends.

Usage:
  python3 -I build_shop_situations.py <games_dir> <gtimg_cache_dir> <packs_dir> <your game name>
Each recording used (see GAMES) needs snapshots/HHMMSS_TFTEoGStats.json, final/TFT.log and hud.json.
"""
import datetime, glob, json, os, re, sys

GAMES_DIR, GT, PACKS, ME = sys.argv[1:5]


def L(f):
    t = open(os.path.join(GT, f), encoding='utf-8').read()
    x = json.loads(t[t.index('{'):])['data']
    return list(x.values()) if isinstance(x, dict) else x


def strip(s):
    return re.sub(r'<br\s*/?>', ' ', re.sub(r'<(?!br)[^>]+>', '', s or '')).replace('  ', ' ').strip()


def norm(en):
    m = re.match(r'DA_19_(\w+)$', en)
    return 'DA_' + m.group(1) + '19' if m else en


CHESS = L('chess.js')
CN = {norm(c['hero_EN_name']): c['displayName'] for c in CHESS}
# traits from the database, not from knowledge.md's "races/jobs" column: a trait name can contain "/" (K/DA)
TRAITS = {c['displayName']: [t for t in (c['races'] + ',' + c['jobs']).split(',') if t] for c in CHESS}
EQ = {e['englishName']: e['name'] for e in L('equip.js')}
HEXN = {h['name']: h for h in L('hex.js')}

# ---- knowledge.md: units (cost, traits, role), trait tiers, lineups ----
K = open(os.path.join(PACKS, 'knowledge.md'), encoding='utf-8').read().splitlines()
UNIT, TIERS, LINEUPS, part, cur = {}, {}, [], '', None
for ln in K:
    if ln.startswith('## '):
        part = ln
    if part.startswith('## 1') and ln.startswith('| ') and not ln.startswith(('| 弈子', '|---')):
        c = [x.strip() for x in ln.split('|')]
        UNIT[c[1]] = dict(cost=int(c[2]), traits=TRAITS.get(c[1], []), role=c[4])
    elif part.startswith('## 2'):
        m = re.match(r'- \*\*(.+?)\*\*（档位 ([\d/]+)）', ln)
        if m:
            TIERS[m.group(1)] = [int(x) for x in m.group(2).split('/')]
    elif part.startswith('## 4'):
        m = re.match(r'### \[攻略#(\d+)\] (.+?)（评级', ln)
        if m:
            cur = dict(id=m.group(1), name=m.group(2), core=set()); LINEUPS.append(cur)
        elif cur and ln.startswith('- 成型：'):
            cur['core'] = {CN.get(x, x) for x in (re.sub(r'\d★.*$', '', x) for x in ln[5:].split('、'))}

# ---- recording ----
def load(REC):
    snaps = []
    for f in sorted(glob.glob(os.path.join(REC, 'snapshots', '*_TFTEoGStats.json'))):
        sb = json.loads(open(f, 'rb').read().decode('utf-8-sig'))['statsBlock']
        me = [p for p in sb['players'] if p['riotIdGameName'] == ME]
        if me and me[0]['health'] >= 0:
            t = os.path.basename(f)[:6]
            snaps.append((f'{t[:2]}:{t[2:4]}:{t[4:]}', me[0]))
    HUD = json.load(open(os.path.join(REC, 'hud.json'), encoding='utf-8'))
    log = open(os.path.join(REC, 'final', 'TFT.log'), encoding='utf-8-sig', errors='replace').read().splitlines()
    opened = re.match(r'﻿?Log file open, (\d\d)/(\d\d)/(\d\d) (\d\d):(\d\d)', log[0])
    utc0 = next(re.match(r'\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)', l) for l in log if l.startswith('['))
    offset = datetime.timedelta(hours=int(opened.group(4)) - int(utc0.group(4)), minutes=int(opened.group(5)) - int(utc0.group(5)))
    buys = []
    for line in log:
        if 'Audio.Event.VO.Unit.Purchase' not in line:
            continue
        m = re.match(r'\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d)', line)
        a = re.search(r'\{(DA_[A-Za-z0-9_]+)\}', line)
        if m and a:
            t = datetime.datetime(*map(int, m.groups())) + offset
            buys.append((t.strftime('%H:%M:%S'), CN.get(norm(a.group(1)), a.group(1))))
    return snaps, HUD, buys


def cn(u):
    return CN.get(norm(u), u)


def board_str(bp):
    return '、'.join(f"{cn(b['championName'])}{b['starLevel']}★" + (f"[{'/'.join(EQ.get(i, i) for i in b['itemNames'])}]" if b['itemNames'] else '') for b in bp)


GAMES = {
    '2026-12-05-game3': [
        dict(id='11', round='2-5', snap='16:05:19', shot='160522', ask='这回合商店怎么处理？接下来怎么过渡？', zhang=['IMG_3693', 'IMG_3694']),
        dict(id='12', round='3-1', snap='16:08:19', shot='160821', ask='商店里有要买的吗？现在该升级、D 牌还是存钱？', zhang=['IMG_3695']),
        dict(id='13', round='3-2', snap='16:09:49', shot='160951', ask='系统提示你选择一个海克斯强化（符文），三个选项见下。选哪个？商店怎么处理？',
             opts=['大而有力', '1个霸符，2个霸符', '坚守防线'], zhang=['IMG_3696']),
        dict(id='14', round='4-2', snap='16:16:55', shot='161657', ask='系统提示你选择一个海克斯强化（符文），三个选项见下。选哪个？手上的金币现在怎么花？',
             opts=['治疗法球', '纵深', '手气不错+'], zhang=['IMG_3697']),
        dict(id='15', round='4-3', snap='16:18:04', shot='161806', ask='现在 D 牌还是升级？商店买哪些？', zhang=['IMG_3698', 'IMG_3699']),
        dict(id='16', round='4-5', snap='16:19:50', shot='161952', ask='血量很低了，现在怎么打？商店买哪些？', zhang=[]),
    ],
    '2026-12-06-game9': [
        dict(id='17', round='2-5', shot='185423_start', ask='现在该升级、D 牌还是存钱？商店买哪些？', zhang=[]),
    ],
    '2026-12-06-game7': [
        dict(id='18', round='3-3', shot='143933_start', ask='商店里有要买的吗？接下来往哪套阵容走？', zhang=[]),
        dict(id='23', round='4-5', shot='144920_start', ask='现在升级还是 D 牌？商店买哪些？', zhang=[]),
    ],
    '2026-12-05-game4': [
        dict(id='19', round='3-5', shot='210505_start', ask='现在该升级、D 牌还是存钱？商店买哪些？', zhang=[]),
        dict(id='21', round='4-3', shot='211031_start', ask='商店买哪些？剩下的金币怎么花？', zhang=[]),
    ],
    '2026-12-05-game5': [
        dict(id='20', round='3-5', shot='215216_start', ask='商店买哪些？现在要不要升级？', zhang=[]),
    ],
    '2026-12-06-game10': [
        dict(id='22', round='4-5', shot='195351_start', ask='这么多钱没花，现在怎么打？商店买哪些？', zhang=[]),
    ],
    '2026-12-06-game6': [
        dict(id='24', round='5-3', shot='141553_start', ask='现在怎么花钱？商店买哪些？', zhang=[]),
    ],
    '2026-12-07-game11': [
        dict(id='25', round='3-3', shot='131748_start', ask='现在该升级、D 牌还是存钱？商店买哪些？', zhang=[]),
        dict(id='28', round='5-2', shot='133137_start', ask='现在升级还是 D 牌？商店买哪些？', zhang=[]),
    ],
    '2026-12-07-game12': [
        dict(id='26', round='3-6', shot='181047_start', ask='商店里有要买的吗？接下来往哪套阵容走？', zhang=[]),
        dict(id='27', round='4-3', shot='181524_start', ask='商店买哪些？剩下的金币怎么花？', zhang=[]),
    ],
}

total = 0
for game, S in GAMES.items():
    snaps, HUD, buys = load(os.path.join(GAMES_DIR, game))
    meta = []
    for s in S:
        hud = HUD[s['shot']]
        shot_t = f"{s['shot'][:2]}:{s['shot'][2:4]}:{s['shot'][4:6]}"
        start = s['shot'].endswith('_start')
        cur = [x for x in snaps if x[0] < shot_t][-1] if start else next(x for x in snaps if x[0] == s['snap'])
        prev = [x for x in snaps if x[0] < cur[0]]
        me = dict(cur[1])
        if start:
            assert hud['stage'] == s['round'], (s['id'], hud['stage'])
            after = next(x for x in snaps if x[0] > shot_t)[1]
            me.update(health=after['health'], ffaStanding=after['ffaStanding'])
        bp = me['boardPieces']
        names = {cn(b['championName']) for b in bp}
        stars = {}
        for b in bp:
            stars.setdefault(cn(b['championName']), []).append(b['starLevel'])
        tc = {}
        for u in names:
            for t in UNIT.get(u, {}).get('traits', []):
                tc[t] = tc.get(t, 0) + 1
        P = [f"# 局面 {s['id']}：{s['round']} 回合", '',
             '> 这是一局真实对局中的一个时刻。你只知道下面列出的信息（以及知识包），不知道这局之后发生了什么。', '',
             '## 对局状态', f"- 回合：{s['round']}（备战阶段{'刚开始，商店刚刷新' if start else ''}）",
             f"- 场上弈子（来自对局文件，{cur[0]}）：{board_str(bp)}",
             f"- 血量：{me['health']}；当前名次：{me['ffaStanding']}",
             f"- 等级：{hud['level']}（经验 {hud['xp']}，屏幕识别）",
             f"- 金币：{hud['gold']}（屏幕识别）",
             '- 备战席：未知（用户未录入）', '- 对手信息：对局中不使用', '',
             f'## 商店（屏幕识别，{shot_t}）', '']
        for i, u in enumerate(hud['shop'], 1):
            if not u:
                P.append(f'{i}. （空）')
                continue
            d = UNIT.get(u, {})
            own = f"，场上已有 {'、'.join(f'{x}★' for x in stars[u])}" if u in stars else ''
            P.append(f"{i}. {u}（{d.get('cost', '?')} 费，{'/'.join(d.get('traits', []))}{own}）")
        P += ['', '## 对局过程（对局记录）', '', '每个备战阶段结束时（进入战斗前）的场上弈子：']
        for t, m in prev[-8:]:
            P.append(f"- {t}（血量 {m['health']}）：{board_str(m['boardPieces'])}")
        bb = [b for b in buys if b[0] <= shot_t]
        P += ['', f"日志中的购买记录（共 {len(bb)} 次，最近 15 次）：" + '；'.join(f'{t} {n}' for t, n in bb[-15:]), '']
        P += ['## 引擎输出（确定性计算）', '', '当前羁绊（场上不同弈子计数）：']
        for t, n in sorted(tc.items(), key=lambda kv: (-kv[1], kv[0])):
            ks = TIERS.get(t, [])
            act = [k for k in ks if n >= k]
            P.append(f"- {t} {n}（档位 {'/'.join(map(str, ks))}，已激活 {act[-1] if act else '无'}）")
        top = sorted(((len(names & l['core']) / max(1, len(l['core'])), l['id'], l) for l in LINEUPS), key=lambda x: (-x[0], x[1]))[:3]
        P += ['', '与官方阵容的匹配度（场上弈子 ∩ 成型弈子 / 成型弈子数）：']
        for r, _, l in top:
            P.append(f"- [攻略#{l['id']}] {l['name']}：{r:.0%}；已有 {'、'.join(sorted(l['core'] & names)) or '无'}；缺 {'、'.join(sorted(l['core'] - names))}")
        P += ['', '商店弈子与这 3 套阵容的关系：']
        for i, u in enumerate(hud['shop'], 1):
            if u:
                hit = [f"[攻略#{l['id']}]" for _, _, l in top if u in l['core']]
                P.append(f"- {i}. {u}：{'属于 ' + ' '.join(hit) if hit else '不在这 3 套阵容的成型弈子里'}")
        P += ['', '场上弈子定位：' + '；'.join(f"{u}={UNIT[u]['role']}" for u in sorted(names) if u in UNIT), '']
        if 'opts' in s:
            P += ['## 可选项', '']
            for o in s['opts']:
                h = HEXN.get(o)
                P.append(f"- **{o}** [DB-海克斯]：{strip(h['description']) if h else '（数据库无此条）'}")
            P.append('')
        P += ['## 用户的问题', '', s['ask'], '']
        open(os.path.join(PACKS, f"situation-{s['id']}.md"), 'w', encoding='utf-8').write('\n'.join(P))
        meta.append(dict(id=s['id'], round=s['round'], snap=cur[0], shot=s['shot'], board=board_str(bp), hp=me['health'],
                         info={'等级': hud['level'], '经验': hud['xp'], '金币': hud['gold']}, shop=hud['shop'],
                         ask=s['ask'], opts=['hex', s['opts']] if 'opts' in s else None, zhang=s['zhang']))
    json.dump(meta, open(os.path.join(PACKS, f"meta-{game.split('-')[-1]}.json"), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    total += len(meta)
print('ok', total, 'situations; units', len(UNIT), 'lineups', len(LINEUPS))
