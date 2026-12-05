# Times the lyrics of Neevora Originals to the music (synced lyrics), for free,
# on this PC: Whisper (faster-whisper) listens to each song and notes when
# every word is sung; each lyric line then gets the time of its first word.
#   pip install faster-whisper          (once)
#   python scripts/time-lyrics.py        songs that have lyrics but no timing yet
#   python scripts/time-lyrics.py --all  time every song again
# Uses the graphics card when it can (much faster), otherwise the processor.
# The timed lyrics are saved as "lrc" in media/originals/catalog.json.
import json, os, re, sys, difflib

CONS = {'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'n','च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'n','ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n',
        'त':'t','थ':'th','द':'d','ध':'dh','न':'n','प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh',
        'ष':'sh','स':'s','ह':'h','क़':'q','ख़':'kh','ग़':'g','ज़':'z','फ़':'f','ड़':'r','ढ़':'rh','ळ':'l'}
VOW = {'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ए':'e','ऐ':'ai','ओ':'o','औ':'au','ऋ':'ri'}
MAT = {'ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','े':'e','ै':'ai','ो':'o','ौ':'au','ृ':'ri','ॉ':'o','ॅ':'e'}

def translit(w):
    w = w.replace('\u093c', '')  # nukta
    out = []
    chars = list(w)
    for i, c in enumerate(chars):
        nxt = chars[i + 1] if i + 1 < len(chars) else ''
        if c in CONS:
            out.append(CONS[c])
            if nxt not in MAT and nxt != '्' and nxt not in ('ं', 'ँ') and nxt != '':
                out.append('a')
            elif nxt in ('ं', 'ँ'):
                out.append('a')
        elif c in MAT: out.append(MAT[c])
        elif c in VOW: out.append(VOW[c])
        elif c in ('ं', 'ँ'): out.append('n')
        elif c == '्': pass
        else: out.append(c)
    return ''.join(out)

def key(w):
    w = translit(w).lower()
    w = re.sub(r'[^a-z]', '', w)
    for a, b in [('aa','a'),('ee','i'),('oo','u'),('ph','f'),('w','v'),('z','j'),('q','k'),('chh','c'),('ch','c'),('sh','s'),
                 ('kh','k'),('gh','g'),('th','t'),('dh','d'),('bh','b'),('jh','j'),('ai','e'),('au','o'),('y','i')]:
        w = w.replace(a, b)
    w = re.sub(r'(.)\1+', r'\1', w)
    return w

def sim(a, b):
    if not a or not b: return 0
    return difflib.SequenceMatcher(None, a, b).ratio()

def align(lines, words):
    L = [(li, key(w)) for li, line in enumerate(lines) for w in re.findall(r"[\w’']+", line) if key(w)]
    T = [(t[0], t[1], key(t[2]), t[3]) for t in words if key(t[2])]
    n, m = len(L), len(T)
    GAP_L, GAP_T = -0.4, -0.25
    S = [[0.0] * (m + 1) for _ in range(n + 1)]
    P = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1): S[i][0] = i * GAP_L; P[i][0] = 1
    for j in range(1, m + 1): S[0][j] = j * GAP_T; P[0][j] = 2
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            s = sim(L[i-1][1], T[j-1][2])
            best, p = S[i-1][j-1] + (s * 2 - 0.9), 0
            if S[i-1][j] + GAP_L > best: best, p = S[i-1][j] + GAP_L, 1
            if S[i][j-1] + GAP_T > best: best, p = S[i][j-1] + GAP_T, 2
            S[i][j], P[i][j] = best, p
    i, j, pairs = n, m, []
    while i > 0 or j > 0:
        p = P[i][j] if i > 0 and j > 0 else (1 if i > 0 else 2)
        if p == 0:
            if sim(L[i-1][1], T[j-1][2]) >= 0.5: pairs.append((L[i-1][0], T[j-1]))
            i, j = i - 1, j - 1
        elif p == 1: i -= 1
        else: j -= 1
    pairs.reverse()
    starts, counts = {}, {}
    for li, t in pairs:
        starts.setdefault(li, t[0]); counts[li] = counts.get(li, 0) + 1
    total = {li: sum(1 for x in L if x[0] == li) for li in range(len(lines))}
    return starts, counts, total, S[n][m]

def fmt(t):
    t = max(0, t)
    return f'[{int(t // 60):02d}:{t % 60:05.2f}]'


ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CATALOG = os.path.join(ROOT, 'media', 'originals', 'catalog.json')


def transcribe(model, path, lyrics):
    prompt = ' '.join(l for l in lyrics.splitlines() if l.strip())[:600]
    segs, _ = model.transcribe(path, language='hi', word_timestamps=True, initial_prompt=prompt, condition_on_previous_text=False, beam_size=5)
    return [[w.start, w.end, w.word.strip(), w.probability] for seg in segs for w in (seg.words or [])]


def timed(lines, words):
    st, cnt, tot, _ = align(lines, words)
    times = [st.get(i) if cnt.get(i, 0) >= max(1, min(2, tot[i])) or (cnt.get(i, 0) >= 1 and tot[i] <= 3) else None for i in range(len(lines))]
    last = -1
    for i, t in enumerate(times):
        if t is not None and t <= last: times[i] = None
        elif t is not None: last = t
    known = [i for i, t in enumerate(times) if t is not None]
    if not known: return None, 0
    for i in range(len(lines)):
        if times[i] is None:
            prev = max([k for k in known if k < i], default=None)
            nxt = min([k for k in known if k > i], default=None)
            if prev is not None and nxt is not None: times[i] = times[prev] + (times[nxt] - times[prev]) * (i - prev) / (nxt - prev)
            elif prev is not None: times[i] = times[prev] + 3 * (i - prev)
            else: times[i] = max(0, times[nxt] - 3 * (nxt - i))
    return chr(10).join(f'{fmt(times[i] - 0.15)} {lines[i]}' for i in range(len(lines))), len(known)


def main():
    from faster_whisper import WhisperModel
    try:
        model = WhisperModel('large-v3-turbo', device='cuda', compute_type='float16')
    except Exception:
        model = WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')
    cat = json.load(open(CATALOG, encoding='utf-8'))
    for s in cat['songs']:
        if not s.get('lyrics') or (s.get('lrc') and '--all' not in sys.argv): continue
        lines = [l.strip() for l in s['lyrics'].splitlines() if l.strip()]
        words = transcribe(model, os.path.join(ROOT, s['file'].lstrip('/')), s['lyrics'])
        lrc, matched = timed(lines, words)
        if not lrc or matched < len(lines) * 0.6:
            print(f"  ! {s['title']}: only {matched} of {len(lines)} lines could be placed; left untimed")
            continue
        s['lrc'] = lrc
        print(f"  OK {s['title']}: {matched} of {len(lines)} lines placed by ear, the rest in between")
    open(CATALOG, 'w', encoding='utf-8').write(json.dumps(cat, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
