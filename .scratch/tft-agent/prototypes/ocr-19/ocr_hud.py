"""PROTOTYPE (throwaway) for issue 19: read gold, level, XP and the 5 shop names from game screenshots.

Path the app would take: fixed ROIs (see box()) -> crop to the bright text -> one batched
PP-OCRv5 mobile *recognition* call (no detection model) -> CTC decode -> snap shop names to the season's
champion list (edit distance). Timing covers crop + preprocess + inference + decode for all ROIs of one shot.

Usage:
  python3 -I ocr_hud.py <captures_dir> <ch_PP-OCRv5_rec_mobile.onnx> <chess.js> <out.json> [--truth truth.json] [--threads N]
Needs numpy, pillow, onnxruntime. The rec model ships with RapidOCR (pip install rapidocr) or PaddleOCR's ONNX exports.
"""
import glob, json, os, re, statistics as st, sys, time

import numpy as np
import onnxruntime as ort
from PIL import Image

CAPS, MODEL, CHESS, OUT = sys.argv[1:5]
TRUTH = sys.argv[sys.argv.index('--truth') + 1] if '--truth' in sys.argv else None
THREADS = int(sys.argv[sys.argv.index('--threads') + 1]) if '--threads' in sys.argv else 2

# ROI boxes in 3840x2160 pixels. The HUD scales with the client area's HEIGHT and stays centered (round 2 of issue 19:
# a 3024x1964 window), so another size is k = h / 2160, x measured from the center. 16:9 sizes are plain linear scaling.
# WINDOWED: a windowed game's screenshot includes the title bar and border; screenshot size -> client (left, top, w, h).
# The app should ask Windows for the client rectangle instead of this table.
WINDOWED = {(3028, 2011): (2, 45, 3024, 1964), (3028, 2018): (2, 52, 3024, 1964), (3029, 2018): (2, 52, 3025, 1964)}
CARD_X = [1098, 1502, 1906, 2310, 2714]
ROIS = {'level': (680, 1768, 800, 1820), 'xp': (915, 1768, 1035, 1820), 'gold': (1990, 1765, 2125, 1828), 'stage': (1515, 8, 1640, 64)}
for i, x in enumerate(CARD_X):
    ROIS[f'shop{i + 1}'] = (x + 4, 2088, x + 300, 2142)

txt = open(CHESS, encoding='utf-8').read()
NAMES = sorted({c['displayName'] for c in json.loads(txt[txt.index('{'):])['data']})

so = ort.SessionOptions()
so.intra_op_num_threads, so.inter_op_num_threads = THREADS, 1
sess = ort.InferenceSession(MODEL, so, providers=['CPUExecutionProvider'])
CHARS = ['<blank>'] + sess.get_modelmeta().custom_metadata_map['character'].splitlines() + [' ']


def tight(a, thr=150, pad=6, after_coin=False):
    """Crop to the bright (text) pixels; HUD text is light on a dark panel. after_coin=True: start right of the golden
    coin, whose position depends on how many digits the gold number has."""
    if after_coin:
        coin = np.where(((a.max(axis=2).astype(int) - a.min(axis=2) > 70) & (a.mean(axis=2) > 90)).sum(0) >= 5)[0]
        a = a[:, coin[-1] + 3:] if len(coin) else a
    m = a.mean(axis=2) > thr
    cols, rows = np.where(m.sum(0) >= 2)[0], np.where(m.sum(1) >= 2)[0]
    if len(cols) == 0:
        return None
    return a[max(0, rows[0] - pad):rows[-1] + pad + 1, max(0, cols[0] - pad):cols[-1] + pad + 1]


def prep(c):
    h, w = c.shape[:2]
    x = np.asarray(Image.fromarray(c).resize((max(8, int(np.ceil(48 * w / h))), 48), Image.BILINEAR), np.float32) / 255.
    return ((x - 0.5) / 0.5).transpose(2, 0, 1)


def decode(p):
    idx, prob = p.argmax(-1), p.max(-1)
    out, sc, last = [], [], 0
    for i, pr in zip(idx, prob):
        if i != 0 and i != last:
            out.append(CHARS[i]); sc.append(pr)
        last = i
    return ''.join(out), (float(np.mean(sc)) if sc else 0.)


def lev(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[-1]


# XP shown for each level; level 10 shows none
XP_NEED = {'2': '2', '3': '6', '4': '10', '5': '20', '6': '36', '7': '60', '8': '68', '9': '68'}


def xp_of(s, level):
    """'6168' -> '6/68': a thin slash reads as 1; the level fixes the denominator."""
    need = XP_NEED.get(level)
    m = need and re.match(rf'(\d{{1,2}})[/1]{need}$', s.replace(' ', '').replace('|', '1'))
    return f'{m.group(1)}/{need}' if m and int(m.group(1)) < int(need) else None


def snap(s):
    s = re.sub(r'[\W_]+$', '', s)  # 5+ cost nameplates sparkle: dots after the name read as punctuation
    if not s:
        return None
    best = min(NAMES, key=lambda n: lev(s, n))
    return best if lev(s, best) <= max(1, len(best) // 2) else None


def box(roi, size):
    left, top, w, h = WINDOWED.get(size, (0, 0) + size)
    k = h / 2160
    x0, y0, x1, y1 = roi
    fx, fy = lambda x: int(left + w / 2 + (x - 1920) * k), lambda y: int(top + y * k)
    return fx(x0), fy(y0), fx(x1), fy(y1)


def read(a):
    keys, batch = [], []
    for name, roi in ROIS.items():
        x0, y0, x1, y1 = box(roi, (a.shape[1], a.shape[0]))
        c = tight(a[y0:y1, x0:x1], after_coin=name == 'gold')
        if c is not None:
            keys.append(name); batch.append(prep(c))
    raw = {name: ('', 0.) for name in ROIS}
    if batch:
        X = np.zeros((len(batch), 3, 48, max(b.shape[2] for b in batch)), np.float32)
        for i, b in enumerate(batch):
            X[i, :, :, :b.shape[2]] = b
        for name, p in zip(keys, sess.run(None, {'x': X})[0]):
            raw[name] = decode(p)
    num = lambda s: (re.sub(r'\D', '', s) or None)
    level = num(raw['level'][0])
    stage = re.match(r'(\d)-(\d)$', raw['stage'][0].replace(' ', ''))
    return dict(stage=stage.group(0) if stage else None, level=level, xp=xp_of(raw['xp'][0], level), gold=num(raw['gold'][0]) if raw['gold'][1] >= 0.5 else None,
                shop=[snap(raw[f'shop{i}'][0]) if raw[f'shop{i}'][1] >= 0.5 else None for i in range(1, 6)],
                raw={k: [v[0], round(v[1], 3)] for k, v in raw.items()})


files = sorted(glob.glob(os.path.join(CAPS, '*.jpg')))
res, tt = {}, []
if files:
    read(np.array(Image.open(files[0]).convert('RGB')))  # warm-up
for f in files:
    name = os.path.basename(f)[:-4]
    key = name[:6] if name.endswith('_phase') else name  # one key per file; 'HHMMSS' alone is an end-of-planning shot
    a = np.array(Image.open(f).convert('RGB'))
    t0 = time.perf_counter(); res[key] = read(a); tt.append(time.perf_counter() - t0)
json.dump(res, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
tt.sort()
print(f'{len(tt)} shots, threads={THREADS}: ms avg {1000 * st.mean(tt):.1f} p95 {1000 * tt[max(0, int(len(tt) * .95) - 1)]:.1f} max {1000 * tt[-1]:.1f}')

if TRUTH:
    T = json.load(open(TRUTH, encoding='utf-8'))
    ok = {k: [] for k in ('level', 'xp', 'gold', 'shop', 'empty')}
    for key, tr in T.items():
        r = res[key]
        if 'level' in tr:
            ok['level'].append(tr['level'] == f"{r['level']}级"); ok['xp'].append(tr['xp'] == r['xp']); ok['gold'].append(tr['gold'] == r['gold'])
        for exp, got in zip(tr['shop'], r['shop']):
            (ok['shop'] if exp else ok['empty']).append(exp == got)
            if exp != got:
                print('  miss', key, exp, got)
    print('accuracy:', {k: f'{sum(v)}/{len(v)}' for k, v in ok.items()})
