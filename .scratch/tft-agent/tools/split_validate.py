"""Split a multi-match tft-validate.ps1 recording (issue 19) into one folder per match.

Each output folder has the layout the replay loader reads (packages/gamefiles/src/recording.ts):
  snapshots/HHMMSS_TFTEoGStats.json   final/TFT.log   final/TFTEoGStats.json   captures/HHMMSS_{start,phase,hotkey}.jpg

- Matches are told apart by the gameId column of eog-reads.csv.
- The log slice runs from the end of the previous match to 60 s after this match's last write. The client's
  "Log file open" header is rewritten to the slice's own start: the loader dates snapshots from it.
- A screenshot is kept only if the game was in front in the samples just before and just after it. Otherwise it
  may show other windows (chats, browsers), so it is left out.

Usage: python3 -I split_validate.py <unzipped dir> <out dir> <first date YYYY-MM-DD> <first match number> [utc offset hours = 8]
Output holds other players' names: keep it under data/ (git-ignored).
"""
import bisect, csv, datetime as dt, glob, os, re, shutil, sys

SRC, OUT, DAY0, N0 = sys.argv[1:5]
OFFSET = dt.timedelta(hours=float(sys.argv[5]) if len(sys.argv) > 5 else 8)
DAY0 = dt.datetime.strptime(DAY0, '%Y-%m-%d')


def rows(name):
    """CSV rows with a full local datetime; the files only hold times, so a jump back means a new day."""
    day, prev = DAY0, None
    for r in csv.DictReader(open(os.path.join(SRC, name), encoding='utf-8-sig')):
        t = dt.datetime.strptime(r['time'], '%H:%M:%S.%f').replace(year=day.year, month=day.month, day=day.day)
        if prev and t < prev - dt.timedelta(hours=1):
            day += dt.timedelta(days=1); t += dt.timedelta(days=1)
        r['t'] = prev = t
        yield r


matches = {}
for r in rows('eog-reads.csv'):
    matches.setdefault(r['gameId'], []).append(r)
samples, shots = [], []
for r in rows('capture-samples.csv'):
    if r['kind'] == 'sample':
        samples.append((r['t'], r['gameForeground'] == 'True', (r['w'], r['h'])))
    elif r['kind'] in ('phase', 'start', 'hotkey'):
        shots.append(r)
times = [s[0] for s in samples]


def in_front(r):
    i = bisect.bisect(times, r['t'])
    near = samples[max(0, i - 1):i + 1]
    return len(near) == 2 and all(fg and size == (r['w'], r['h']) and abs(t - r['t']) < dt.timedelta(seconds=10) for t, fg, size in near)


log = []
LINE = re.compile(r'\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d):(\d{3})\]')
for f in sorted(glob.glob(os.path.join(SRC, 'final', 'TFT-backup-*.log'))) + [os.path.join(SRC, 'final', 'TFT.log')]:
    at = None
    for ln in open(f, encoding='utf-8-sig', errors='replace'):
        m = LINE.match(ln)
        if m:
            *a, ms = map(int, m.groups())
            at = dt.datetime(*a, ms * 1000) + OFFSET
        if at:
            log.append((at, ln))

prev_end = dt.datetime.min
for n, (gid, rs) in enumerate(matches.items(), int(N0)):
    first, last = rs[0]['t'], rs[-1]['t']
    end = last + dt.timedelta(seconds=60)
    d = os.path.join(OUT, f'{first:%Y-%m-%d}-game{n}')
    if os.path.exists(d):
        sys.exit(f'{d} already exists')
    for s in ('snapshots', 'final', 'captures'):
        os.makedirs(os.path.join(d, s))
    for r in rs:
        shutil.copy(os.path.join(SRC, 'snapshots', r['file']), os.path.join(d, 'snapshots', f"{r['t']:%H%M%S}_TFTEoGStats.json"))
    shutil.copy(os.path.join(SRC, 'snapshots', rs[-1]['file']), os.path.join(d, 'final', 'TFTEoGStats.json'))
    part = [x for x in log if max(prev_end, first - dt.timedelta(minutes=10)) <= x[0] <= end]
    with open(os.path.join(d, 'final', 'TFT.log'), 'w', encoding='utf-8') as o:
        o.write(f'﻿Log file open, {part[0][0]:%m/%d/%y %H:%M:%S}\n')
        o.writelines(ln for _, ln in part)
    kept = dropped = 0
    for r in shots:
        if not first - dt.timedelta(minutes=1) <= r['t'] <= end:
            continue
        # the file name is stamped just after the grab, the CSV row just after saving: allow 2 s
        names = [f"{r['t'] - dt.timedelta(seconds=k):%H%M%S}_{r['kind']}.jpg" for k in range(3)]
        src = next((os.path.join(SRC, 'captures', x) for x in names if os.path.exists(os.path.join(SRC, 'captures', x))), None)
        if src and in_front(r):
            shutil.copy(src, os.path.join(d, 'captures')); kept += 1
        else:
            dropped += 1
    print(os.path.basename(d), f'{first:%H:%M:%S}-{last:%H:%M:%S}', len(rs), 'snapshots', len(part), 'log lines', kept, 'shots kept', dropped, 'dropped')
    prev_end = end
