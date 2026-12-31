"""Records the app's spoken directions with Kokoro, an open neural voice (Apache 2.0), as short clips the app joins up.

A phone can't run this model during a ride, so everything it might say is recorded here once: the set phrases, and every
road name in data/roads.json. voice.js holds the matching half (`plan`), and test/voice.test.js checks the two agree.

  python3.12 -m venv v && v/bin/pip install kokoro-onnx soundfile misaki[en] <en_core_web_sm wheel from explosion/spacy-models>
  get kokoro-v1.0.onnx and voices-v1.0.bin from the thewh1teagle/kokoro-onnx releases, plus ffmpeg with libmp3lame
  v/bin/python tools/build_voice.py record WORK_DIR MODEL VOICES     about 2 hours on 4 cores; safe to stop and restart
  v/bin/python tools/build_voice.py pack WORK_DIR                    writes voice/
"""
import collections, hashlib, json, multiprocessing as mp, os, re, struct, subprocess, sys
import numpy as np
SR, VOICE, HOP = 24000, 'af_heart', 240
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(HERE, 'voice')

# how people here say them, where the dictionary gets it wrong (Kokoro's own phonetic letters)
SAY = {'Mamaroneck': 'məmˈɛɹənɛk', 'Larchmont': 'lˈɑɹʧmɑnt', 'Chappaqua': 'ʧˈæpəkwɑ', 'Katonah': 'kətˈOnə', 'Ossining': 'ˈɑsənɪŋ', 'Tuckahoe': 'tˈʌkəhˌO',
  'Tappan': 'tˈæpən', 'Byram': 'bˈIɹəm', 'Rowayton': 'ɹOwˈAtᵊn', 'Taconic': 'təkˈɑnɪk', 'Mohegan': 'mOhˈiɡən', 'Mahopac': 'mˈAOpˌæk', 'Mianus': 'mIˈænəs',
  'Wykagyl': 'wˈIkəɡˌɪl', 'Rochelle': 'ɹəʃˈɛl', 'Schuyler': 'skˈIləɹ', 'Kitchawan': 'kˈɪʧəwˌɑn', 'Mosholu': 'məʃˈOlu', 'Manursing': 'mənˈɜɹsɪŋ',
  'Orienta': 'ˌɔɹiˈɛntə', 'Tokeneke': 'tˈOkənˌik', 'Noroton': 'nˈɔɹətᵊn', 'Aspetuck': 'ˈæspətˌʌk', 'Hommocks': 'hˈɑməks', 'Gedney': 'ɡˈɛdni', 'Secor': 'sˈikɔɹ',
  'Leroy': 'ləɹˈY', 'Husted': 'hˈʌstɪd', 'Kossuth': 'kəsˈuθ', 'Tremont': 'tɹˈimɑnt', 'Thompson': 'tˈɑmsən', 'Carroll': 'kˈæɹəl', 'Lovell': 'lˈʌvᵊl',
  'Avery': 'ˈAvəɹi', 'Buena': 'bwˈAnə', 'Montrose': 'mɑntɹˈOz', 'Putnam': 'pˈʌtnəm', 'Gramatan': 'ɡɹˈæmətæn', 'Pocantico': 'pOkˈæntɪkˌO', 'Ponus': 'pˈOnəs',
  'Nepperhan': 'nˈɛpəɹhˌæn', 'Sinawoy': 'sˈɪnəwˌY', 'Armonk': 'ˈɑɹmɑŋk', 'Beechmont': 'bˈiʧmɑnt', 'Pelham': 'pˈɛləm', 'Compo': 'kˈɑmpO', 'Shippan': 'ʃɪpˈæn',
  'Adee': 'Adˈi', 'Alcott': 'ˈɔlkɑt', 'Alma': 'ˈælmə', 'Averill': 'ˈAvəɹəl', 'Birmingham': 'bˈɜɹmɪŋhˌæm', 'Bogert': 'bˈOɡəɹt', 'Bonham': 'bˈɑnəm', 'Bowen': 'bˈOən', 'Brevoort': 'bɹəvˈɔɹt',
  'Brookhollow': 'bɹˈʊkhˌɑlO', 'Buda': 'bˈudə', 'Buffham': 'bˈʌfəm', 'Buren': 'bjˈʊɹən', 'Burnham': 'bˈɜɹnəm', 'Byrd': 'bˈɜɹd', 'Calhoun': 'kælhˈun', 'Caryl': 'kˈæɹəl', 'Chewbacca': 'ʧubˈɑkə',
  'Clunie': 'klˈuni', 'Comly': 'kˈɑmli', 'Crabapple': 'kɹˈæbˌæpᵊl', 'Daly': 'dˈAli', 'Disbrow': 'dˈɪzbɹO', 'Dunham': 'dˈʌnəm', 'Durant': 'dəɹˈænt', 'Gleneida': 'ɡlɛnˈIdə', 'Gorham': 'ɡˈɔɹəm',
  'Halstead': 'hˈɔlstɛd', 'Jerome': 'ʤəɹˈOm', 'Kenosia': 'kənˈOʒə', 'Kirkham': 'kˈɜɹkəm', 'Lasalle': 'ləsˈæl', 'Lucille': 'lusˈil', 'Macarthur': 'məkˈɑɹθəɹ', 'Nolan': 'nˈOlən', 'Oneill': 'Onˈil',
  'Padanaram': 'pˌædənˈɛɹəm', 'Pietro': 'piˈɛtɹO', 'Remsen': 'ɹˈɛmzən', 'Rippowam': 'ɹˈɪpəwˌɑm', 'Rochambeau': 'ɹˈOʃæmbˌO', 'Rutledge': 'ɹˈʌtlɪʤ', 'Schieffelin': 'ʃˈɛfəlɪn', 'Selleck': 'sˈɛlɪk',
  'Shoreham': 'ʃˈɔɹəm', 'Silvermine': 'sˈɪlvəɹmˌIn', 'Skymeadow': 'skˈImˌɛdO', 'Steuben': 'stˈubən', 'Talmadge': 'tˈælmɪʤ', 'Tanglewylde': 'tˈæŋɡᵊlwˌIld', 'Wenonah': 'wənˈOnə', 'Whelan': 'wˈilən',
  'Wiccopee': 'wˈɪkəpˌi', 'Woodhollow': 'wˈʊdhˌɑlO', 'Wyndham': 'wˈɪndəm'}
WHOLE = {'Бродвей': 'Broadway', 'Северный Бродвей': 'North Broadway'}
LONG = {'Rd': 'Road', 'Rd.': 'Road', 'Ave': 'Avenue', 'Ave.': 'Avenue', 'Ln': 'Lane', 'Dr': 'Drive', 'Ct': 'Court', 'Ct.': 'Court', 'St': 'Street', 'St.': 'Street', 'Pl': 'Place', 'Pl.': 'Place', 'Blvd': 'Boulevard', 'Pkwy': 'Parkway'}
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split()

def two(n): return ONES[n] if n < 20 else TENS[n // 10] + ('' if n % 10 == 0 else ' ' + ONES[n % 10])
def route(n): h, r = divmod(n, 100); return two(n) if n < 100 else ONES[h] + (' hundred' if not r else ' oh ' + ONES[r] if r < 10 else ' ' + two(r))
def spoken(name):
    """a map label as someone would read it out"""
    s = WHOLE.get(name, name).replace('’', "'"); s = re.sub(r'\s*\([^)]*\)', '', s).strip() or name
    s = re.sub(r'\s*/\s*|\s*&\s*', ' and ', s).replace(':', ',').replace('Driveive', 'Drive').replace('Circlecle', 'Circle'); s = re.sub(r'\bMc ([A-Z])', r'Mc\1', s); s = re.sub(r'\bRR\b', 'Railroad', s)
    s = re.sub(r'\b(Route|Highway) (\d{2,3})\b', lambda m: f'{m[1]} {route(int(m[2]))}', s); w = s.split(' ')
    if w[0] in ('St', 'St.'): w[0] = 'Saint'
    if len(w) > 1 and w[-1] in LONG: w[-1] = LONG[w[-1]]
    return ' '.join({'Mt': 'Mount', 'Mt.': 'Mount', 'Jr': 'Junior', 'Jr.': 'Junior'}.get(x, x) for x in w)
def marked(s): return re.sub(r"[A-Za-z]+", lambda m: f'[{m[0]}](/{SAY[m[0]]}/)' if m[0] in SAY else m[0], s)

# ---- everything that isn't a road name. The text is also its key in voice.js.
def core():
    feet = [f'{n} feet' for n in [50, 100, 150, 200, 250, *range(300, 1001, 100)]]
    far = ['a quarter mile', 'four tenths of a mile', 'half a mile', 'three quarters of a mile', '1 mile'] + [f'{n / 10:g} miles' for n in range(11, 100)] + [f'{n} miles' for n in range(10, 61)]
    c = {f'in {d},': f'In {d},' for d in feet + far}; c.update({f'for {d}.': f'for {d}.' for d in feet + far}); c.update({f'{d} to the finish.': f'{d} to the finish.' for d in far})
    for m in ['turn left', 'turn right', 'bear left', 'bear right', 'make a U-turn']: c[m.lower() + '.'] = m.capitalize().replace('u-turn', 'U-turn') + '.'; c[f'then {m.lower()}.'] = f'then {m}.'
    c.update({f'mile {n}.': f'Mile {n}.' for n in range(1, 151)}); c.update({f'{n / 10:.1f} miles an hour.': f'{n / 10:.1f} miles an hour.' for n in range(30, 401)})
    for s in ['Continue straight.', 'Head out.', 'Keep going', 'Arrive back at the finish.', 'Going the other way round.', 'Rerouting.', "You're off the route.", "You're riding the route backwards.", 'Back on the route.',
              "That's the loop.", 'Nice ride.', "Turn around when it's safe.", 'Taking you home.', 'Back to your loop.', 'New route to your pin.', 'New route.', "Your ride isn't being tracked.", 'Check your phone.', 'Tracking again.']: c[s.lower()] = s
    return c
# said before a road name, so cut out of a whole sentence: (sentence, where to look for the join, in hundredths of a second)
JOIN = {'turn left': (42, 62), 'turn right': (46, 58), 'bear left': (46, 62), 'bear right': (46, 58), 'make a u-turn': (50, 58), 'continue': (50, 57), 'head out': (40, 46), 'stay': (35, 42)}

def env(x): n = len(x) // HOP; return 20 * np.log10(np.sqrt((x[:n * HOP].reshape(n, HOP) ** 2).mean(1)) + 1e-6)
def voiced(x, i):
    w = x[i:i + 720]; w = w - w.mean()
    if len(w) < 720 or (w ** 2).mean() < .015 ** 2: return 0
    r = np.correlate(w, w, 'full')[719:]; return r[SR // 400:SR // 90].max() / r[0]
def after_left(x):
    """where "on" begins in "Turn left on ...": past the gap, and past the puff of air that ends "left" """
    e = env(x); i = 40 + int(e[40:68].argmin())
    while e[i] <= -40: i += 1
    s = i * HOP; end = s + 7 * HOP
    while s < end and voiced(x, s) < .55: s += 60
    return s
def finish(x, soft=120):
    """trim, even out the level, and firm it up so it carries over wind and a book"""
    e = env(x); w = np.where(e > -44)[0]; x = x[max(0, w[0] * HOP - HOP):min(len(x), (w[-1] + 1) * HOP + 4 * HOP)].astype(float)
    n = len(x); X = np.fft.rfft(x, 2 * n); f = np.fft.rfftfreq(2 * n, 1 / SR); X *= (f / 110) ** 2 / (1 + (f / 110) ** 2) * (1 + .5 / (1 + (2600 / np.maximum(f, 1)) ** 2)); x = np.fft.irfft(X)[:n]
    e = env(x); loud = np.concatenate([x[i * HOP:(i + 1) * HOP] for i in np.where(e > e.max() - 25)[0]]); x = np.tanh(x * .17 / np.sqrt((loud ** 2).mean()) * 1.15) / 1.15
    r = np.linspace(0, 1, soft); x[:soft] *= r; x[-soft:] *= r[::-1]; return x
def mp3(x):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '32k', '-compression_level', '0', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], input=(np.clip(x, -1, 1) * 32767).astype('<i2').tobytes(), capture_output=True, check=True); return p.stdout

def path(work, key): h = hashlib.sha1(key.encode()).hexdigest(); return os.path.join(work, h[:2], h + '.mp3')
def start(model, voices, work):
    global K, G, WORK
    import onnxruntime as rt; from kokoro_onnx import Kokoro; from misaki import en, espeak
    o = rt.SessionOptions(); o.intra_op_num_threads = 1; K = Kokoro.from_session(rt.InferenceSession(model, o, providers=['CPUExecutionProvider']), voices); G = en.G2P(trf=False, british=False, fallback=espeak.EspeakFallback(british=False)); WORK = work
def syn(text): return K.create(G(marked(text))[0], voice=VOICE, is_phonemes=True)[0]
def one(job):
    key, kind, text = job; p = path(WORK, key)
    try:
        if kind == 'name': x = syn(f'Turn left on {text}.'); x = finish(x[after_left(x):], 200)
        elif kind == 'join': a, b = JOIN[text]; x = syn(f'{text[0].upper()}{text[1:].replace("u-turn", "U-turn")} on Main Street.'); x = finish(x[:(a + int(env(x)[a:b].argmin())) * HOP + HOP // 2], 200)
        else: x = finish(syn(text))
        os.makedirs(os.path.dirname(p), exist_ok=True); d = mp3(x)
        with open(p + '~', 'wb') as f: f.write(d)
        os.replace(p + '~', p); return None
    except Exception as e: return f'{key}: {e!r}'
def names(): return sorted({n for n in json.load(open(os.path.join(HERE, 'data/roads.json')))['names'] if n})
def jobs():
    a = [(k, 'core', t) for k, t in core().items()] + [(k, 'join', k) for k in JOIN]
    a += [('on the bike path', 'name', 'the bike path')]; return a, [('@' + n, 'name', spoken(n)) for n in names()]
def record(work, model, voices, part='all'):
    a, b = jobs(); todo = [j for j in (a if part == 'core' else a + b) if not os.path.exists(path(work, j[0]))]; print(len(todo), 'to record', flush=True); bad = 0
    with mp.Pool(os.cpu_count(), start, (model, voices, work)) as P:
        for i, e in enumerate(P.imap_unordered(one, todo, 4), 1):
            if e: bad += 1; print('FAILED', e, flush=True)
            if i % 250 == 0: print(i, 'of', len(todo), flush=True)
    print('done,', bad, 'failed', flush=True)

# ---- packs: 4 bytes of header length, a JSON header {clip: [offset, bytes]}, then the sound
def write(file, keys, work):
    at, head, body = 0, {}, []
    for k in keys: d = open(path(work, k), 'rb').read(); head[k] = [at, len(d)]; at += len(d); body.append(d)
    h = json.dumps(head, ensure_ascii=False, separators=(',', ':')).encode()
    with open(os.path.join(OUT, file), 'wb') as f: f.write(struct.pack('<I', len(h)) + h + b''.join(body))
def pack(work, size=64):
    """neighbouring roads go in the same file, so a ride needs only a few. A name used in two or three towns goes in the file for each,
    and names found all over (Main Street) share their own."""
    r = json.load(open(os.path.join(HERE, 'data/roads.json'))); spots = collections.defaultdict(list)
    for e in r['edges']:
        n, q = r['names'][e[6]] if e[6] else '', r['nodes'][e[0]]
        if n and not any(abs(q[0] - a[0]) * 111 + abs(q[1] - a[1]) * 84 < 4 for a in spots[n]): spots[n].append(q)
    allnames = names(); common = sorted((n for n in allnames if len(spots[n]) > 3), key=lambda n: -len(spots[n])); packs = [common[i:i + size] for i in range(0, len(common), size)]
    def split(a):   # halve the map across its longer side until each piece holds few enough names
        if len({n for _, n in a}) <= size: packs.append(sorted({n for _, n in a})); return
        ys, xs = [p[0] * 111 for p, _ in a], [p[1] * 84 for p, _ in a]; ax = 0 if max(ys) - min(ys) > max(xs) - min(xs) else 1
        a = sorted(a, key=lambda q: (q[0][ax], q[1])); split(a[:len(a) // 2]); split(a[len(a) // 2:])
    split([(p, n) for n in allnames if len(spots[n]) <= 3 for p in spots[n] or [[0, 0]]]); os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if re.fullmatch(r'(core|\d+)\.bin', f): os.remove(os.path.join(OUT, f))
    write('core.bin', [k for k, *_ in jobs()[0]], work)
    for i, p in enumerate(packs): write(f'{i}.bin', ['@' + n for n in p], work)
    v = hashlib.sha1(b''.join(open(os.path.join(OUT, f), 'rb').read() for f in ['core.bin'] + [f'{i}.bin' for i in range(len(packs))])).hexdigest()[:10]
    json.dump({'v': v, 'packs': packs}, open(os.path.join(OUT, 'names.json'), 'w'), ensure_ascii=False, separators=(',', ':')); print(len(packs), 'packs,', sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1000, 'KB')

if __name__ == '__main__': {'record': record, 'pack': pack}[sys.argv[1]](*sys.argv[2:])
