#!/usr/bin/env python3
"""Baut katalog.json aus dem frei verfügbaren Inducks-Datenabzug.
Aufruf: katalog_bauen.py ZIELDATEI [ORDNER_MIT_ISV_DATEIEN]
Ohne Ordner werden die Tabellen von inducks.org geladen."""
import sys, os, re, json, datetime, tempfile, urllib.request
TAB = ['publication', 'issue', 'entry', 'storyversion', 'storyjob', 'person']
ZIEL = sys.argv[1]
D = sys.argv[2] if len(sys.argv) > 2 else None
if not D:
    D = tempfile.mkdtemp()
    for t in TAB:
        req = urllib.request.Request(f'https://inducks.org/inducks/isv/inducks_{t}.isv', headers={'User-Agent': 'ltb-regal-katalog (privat, monatlich)'})
        with urllib.request.urlopen(req, timeout=300) as r, open(f'{D}/inducks_{t}.isv', 'wb') as f:
            while (b := r.read(1 << 20)): f.write(b)
def lies(t):
    with open(f'{D}/inducks_{t}.isv', encoding='utf-8', errors='replace') as f:
        kopf = f.readline().rstrip('\n').split('^')
        for z in f: yield dict(zip(kopf, z.rstrip('\n').split('^')))
SONST = {'BCLTB', 'BCLSP', 'JC', 'MC', 'MCE', 'MCZ', 'MCZSB', 'MMT', 'MMCS', 'DDCO'}
NAMEN = {'LTB': 'Lustiges Taschenbuch (Hauptreihe)', 'LTBR': 'Retro-Edition', 'LTBNE': 'Nostalgie-Edition', 'LTBSB': 'Weihnachtsgeschichten', 'LTBSO': 'Sommergeschichten',
 'LTBOS': 'Ostergeschichten', 'LTBW': 'Wintergeschichten', 'LTBBA': 'Freizeit', 'LTBSBM': 'Sonderband Jubiläen', 'BCLTB': 'Disneys beste Comics', 'BCLSP': 'Disneys beste Comics Spezial',
 'JC': 'Jumbo-Comics', 'MC': 'Mammut Comics', 'MCE': 'Mammut Comics (erste Serie)', 'MCZ': 'Mammut Comics (zweite Serie)', 'MMT': 'Micky Maus Taschenbuch', 'MMCS': 'Micky Maus Comic-Spaß', 'DDCO': 'Donald Duck & Co'}
VORNE = ['LTB', 'LTBE', 'LTBM', 'LTBSP', 'LTBPR', 'LTBX', 'LTBAT', 'LTBSO', 'LTBSB', 'LTBBA', 'BCLTB', 'JC', 'MC']
pub = {}
for r in lies('publication'):
    c = r['publicationcode']
    if not c.startswith('de/'): continue
    k = c[3:]
    if 'eComic' in r['title'] or not (k.startswith('LTB') or k in SONST): continue
    n = NAMEN.get(k) or re.sub(r'^Lustiges Taschenbuch\s*(Sonderband:?)?\s*[-–:]?\s*', '', r['title']).strip() or r['title']
    pub[c] = (k, n[:60])
iss = {r['issuecode']: r for r in lies('issue') if r['publicationcode'] in pub}
ent = {}
for e in lies('entry'):
    if e['issuecode'] in iss and e['storyversioncode']: ent.setdefault(e['issuecode'], []).append(e)
svc = {e['storyversioncode'] for l in ent.values() for e in l}
sv = {r['storyversioncode']: (r['storycode'], r['entirepages']) for r in lies('storyversion') if r['storyversioncode'] in svc and r['kind'] == 'n'}
jobs = {}
for r in lies('storyjob'):
    if r['storyversioncode'] in sv and r['personcode'] not in ('?', '-'): jobs.setdefault(r['storyversioncode'], []).append((r['plotwritartink'], r['personcode']))
name = {r['personcode']: r['fullname'] for r in lies('person')}
pers, pidx = [], {}
def p(c):
    n = name.get(c, c)
    if n not in pidx: pidx[n] = len(pers); pers.append(n)
    return pidx[n]
def rolle(j, r): return list(dict.fromkeys(p(c) for t, c in j if t in r))
def seite(s): return int(s) if s.isdigit() else 0
reihen = {}
for ic, i in iss.items():
    k, n = pub[i['publicationcode']]
    m = re.match(r'^(\d+)(.*)$', i['issuenumber'].strip())
    nr, var = (str(int(m[1])), m[2].strip()) if m else (i['issuenumber'].strip(), '')
    if m and re.match(r'^[-/]\d', var): nr, var = i['issuenumber'].strip(), ''
    neu = k == 'LTBN'
    if neu: k, n = 'LTB', NAMEN['LTB']
    titel = i['title'] if i['title'] != '?' else ''
    lab = 'Neuauflage' if neu else ''
    if var and not neu:
        lab = 'Normale Ausgabe' if 'regular issue' in i['issuecomment'] else ('Neuauflage' if var == 'N' else f'Ausgabe {var}')
    g = []
    for e in sorted(ent.get(ic, []), key=lambda e: e['position']):
        s = sv.get(e['storyversioncode'])
        if not s: continue
        j = jobs.get(e['storyversioncode'], [])
        g.append([e['title'], seite(s[1]), rolle(j, 'pw'), rolle(j, 'a'), rolle(j, 'i'), s[0]])
    a = [re.sub(r'\s+', ' ', ic)[3:], lab, titel, i['oldestdate'], seite(i['pages']), g]
    reihen.setdefault(k, {'k': k, 'n': n, 'b': {}})['b'].setdefault(nr, []).append((neu, var, a))
def sk(nr): return (0, int(nr), '') if nr.isdigit() else (1, 0, nr)
aus = []
for k in sorted(reihen, key=lambda k: (VORNE.index(k) if k in VORNE else 99, reihen[k]['n'])):
    r = reihen[k]
    r['b'] = [[nr, [x[2] for x in sorted(r['b'][nr], key=lambda x: (x[0], 'Normale' not in x[2][1], x[1]))]] for nr in sorted(r['b'], key=sk)]
    aus.append(r)
hr = aus[0]['b']
if aus[0]['k'] != 'LTB' or len(hr) < 600: sys.exit('Katalog unvollständig, alte Datei bleibt bestehen.')
d = {'stand': datetime.date.today().isoformat(), 'quelle': 'The data presented here is based on information from the freely available Inducks database. (inducks.org)', 'personen': pers, 'reihen': aus}
with open(ZIEL + '.neu', 'w', encoding='utf-8') as f: json.dump(d, f, ensure_ascii=False, separators=(',', ':'))
os.replace(ZIEL + '.neu', ZIEL)
print(len(aus), 'Reihen,', sum(len(b[1]) for r in aus for b in r['b']), 'Ausgaben,', os.path.getsize(ZIEL) // 1000, 'kB')
