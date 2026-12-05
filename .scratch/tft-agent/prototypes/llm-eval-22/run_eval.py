"""PROTOTYPE (throwaway) for issue 22: run the 07 situations through OpenAI-compatible models.

Context = static system prompt (cache-friendly prefix) + a retrieved knowledge slice + the situation pack.
Measures time-to-first-token, total time, token usage (incl. cache hits), checks output format.

Usage:
  python3 run_eval.py <packs_dir> <out_dir> model1[,model2...] [--repeat N] [--no-thinking]
Reads TFTM_LLM_BASE_URL / TFTM_LLM_API_KEY from ~/.config/tft-master/llm.env (never printed).
"""
import json, os, re, sys, time, urllib.request

PACKS, OUT, MODELS = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
NOTHINK = '--no-thinking' in sys.argv
REPEAT = int(sys.argv[sys.argv.index('--repeat') + 1]) if '--repeat' in sys.argv else 1
env = dict(l.strip().split('=', 1) for l in open(os.path.expanduser('~/.config/tft-master/llm.env')) if '=' in l)
BASE, KEY = env['TFTM_LLM_BASE_URL'].rstrip('/'), env['TFTM_LLM_API_KEY']

SYSTEM = """你是「TFT Master」——云顶之弈（PC 国服，S19）对局助手的核心教练。你像一个高手一样回答玩家在对局中的问题。

原则：
1. 主动规划：玩家没定方向时，根据当前弈子、装备和攻略主动给方向。
2. 利用对局过程：留意对局记录里刚发生的事（刚搜过牌、刚买到什么），不要把做过的决定当成待做的。
3. 主动提醒关键点：解锁条件、关键弈子、关键装备。
4. 装备合理：装备给谁要符合弈子定位（坦克/输出、前排/后排）。
5. 只用给你的资料；资料里没有的就不说，不编造。
6. 克制：玩家在对局中只有几秒钟。只说能改变决定的信息。不要罗列未知信息；只有当缺失的信息会改变建议时，用一句话问玩家。概率等数字只在它本身就是理由时才放进理由，其余放进【展开】。

出处标注：[攻略#id] [DB-弈子] [DB-羁绊] [DB-装备] [DB-海克斯] [对局记录] [假设]（用到商店概率/卡池参数必须标 [假设]）。

输出格式（严格）：
【指令】一句话，≤30 字，可立即执行
【理由】最多 3 条，每条一句，句末带出处标注
【展开】（可选，玩家点开才看）补充的数字、估算和细节，≤150 字"""


def sections(knowledge):
    units, traits, items, lineups, engine = {}, {}, {}, {}, []
    cur = None
    lines = knowledge.splitlines()
    i = 0
    part = ''
    for ln in lines:
        if ln.startswith('## '):
            part = ln
        if part.startswith('## 1') and ln.startswith('| ') and not ln.startswith('| 弈子') and not ln.startswith('|---'):
            units[ln.split('|')[1].strip()] = ln
        elif part.startswith('## 2'):
            m = re.match(r'- \*\*(.+?)\*\*', ln)
            if m:
                cur = m.group(1); traits[cur] = [ln]
            elif ln.startswith('  - ') and cur:
                traits[cur].append(ln)
        elif part.startswith('## 3') and ln.startswith('| ') and not ln.startswith('| 成装') and not ln.startswith('|---'):
            items[ln.split('|')[1].strip()] = ln
        elif part.startswith('## 4'):
            m = re.match(r'### \[攻略#(\d+)\]', ln)
            if m:
                cur = m.group(1); lineups[cur] = [ln]
            elif cur and ln.startswith('- '):
                lineups[cur].append(ln)
        elif part.startswith('## 5'):
            engine.append(ln)
    return units, traits, items, lineups, engine


def build_slice(sit, K):
    units, traits, items, lineups, engine = K
    ids = re.findall(r'\[攻略#(\d+)\]', sit)
    text = sit + ''.join('\n'.join(lineups.get(i, [])) for i in ids)
    names = [u for u in units if u in text]
    tr = set()
    for u in names:
        cols = units[u].split('|')
        tr.update(t for t in re.split(r'[/,]', cols[3]) if t.strip())
    tr.update(t for t in traits if t in sit)
    it = [k for k in items if k in sit]
    out = ['# 资料（按当前局面检索）', '', '## 相关攻略', '']
    for i in dict.fromkeys(ids):
        out += lineups.get(i, []) + ['']
    out += ['## 相关弈子 [DB-弈子]', '| 弈子 | 费用 | 羁绊 | 定位 | 技能简述 |', '|---|---|---|---|---|'] + [units[u] for u in names]
    out += ['', '## 相关羁绊 [DB-羁绊]'] + [l for t in sorted(tr) if t in traits for l in traits[t]]
    out += ['', '## 相关成装 [DB-装备]', '| 成装 | 合成 | 效果 |', '|---|---|---|'] + [items[k] for k in it]
    out += [''] + engine
    return '\n'.join(out)


def call(model, messages):
    payload = {'model': model, 'messages': messages, 'stream': True, 'temperature': 0.3,
               'stream_options': {'include_usage': True}}
    if NOTHINK:
        payload['thinking'] = {'type': 'disabled'}
    body = json.dumps(payload).encode()
    req = urllib.request.Request(BASE + '/chat/completions', data=body,
                                 headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'})
    t0 = time.time(); ttft = None; text = ''; reasoning = ''; usage = None
    with urllib.request.urlopen(req, timeout=180) as r:
        for raw in r:
            line = raw.decode('utf-8', 'replace').strip()
            if not line.startswith('data:'):
                continue
            data = line[5:].strip()
            if data == '[DONE]':
                break
            j = json.loads(data)
            if j.get('usage'):
                usage = j['usage']
            for ch in j.get('choices', []):
                d = ch.get('delta', {})
                if d.get('reasoning_content'):
                    reasoning += d['reasoning_content']
                if d.get('content'):
                    if ttft is None:
                        ttft = time.time() - t0
                    text += d['content']
    return dict(ttft=ttft, total=time.time() - t0, text=text, reasoning_chars=len(reasoning), usage=usage)


def check(text):
    d = re.search(r'【指令】(.*)', text)
    reasons = re.search(r'【理由】(.*?)(【展开】|$)', text, re.S)
    rlines = [l for l in (reasons.group(1).splitlines() if reasons else []) if l.strip()]
    return dict(has_directive=bool(d), directive_len=len(d.group(1).strip()) if d else None,
                reasons=len(rlines), chars=len(text), cited=len(re.findall(r'\[(攻略#\d+|DB-[^\]]+|对局记录|假设)', text)))


K = sections(open(os.path.join(PACKS, 'knowledge.md'), encoding='utf-8').read())
os.makedirs(OUT, exist_ok=True)
results = []
for rep in range(REPEAT):
    for model in MODELS:
        for f in sorted(x for x in os.listdir(PACKS) if x.startswith('situation-')):
            sid = f[10:12]
            sit = open(os.path.join(PACKS, f), encoding='utf-8').read()
            ctx = build_slice(sit, K)
            msgs = [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': ctx + '\n\n---\n\n' + sit}]
            try:
                r = call(model, msgs)
            except Exception as e:
                r = dict(error=str(e)[:300])
            r.update(model=model + ('-nothink' if NOTHINK else ''), id=sid, rep=rep, ctx_chars=len(ctx) + len(sit))
            if 'text' in r:
                r['check'] = check(r['text'])
                open(os.path.join(OUT, f"{r['model']}-{sid}-r{rep}.txt"), 'w', encoding='utf-8').write(r['text'])
            results.append(r)
            u = r.get('usage') or {}
            print(f"{r['model']} {sid} r{rep} ttft={r.get('ttft') and round(r['ttft'],1)} total={r.get('total') and round(r['total'],1)} "
                  f"in={u.get('prompt_tokens')} hit={u.get('prompt_cache_hit_tokens')} out={u.get('completion_tokens')} "
                  f"{r.get('check', r.get('error'))}", flush=True)
json.dump(results, open(os.path.join(OUT, 'results.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
