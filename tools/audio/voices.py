"""Render every line of dialogue to speech, one file per mission and one per speaker.

Voices are Kokoro-82M (Apache 2.0). Casting is in cast.json. Radio colour is added by the game,
not here, so the same take serves a briefing and a dogfight.
"""
import glob, hashlib, json, os, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
SOURCES = os.environ.get('VOIDFRONT_SOURCES', os.path.join(HERE, '.sources'))
OUT = os.path.join(ROOT, 'public', 'audio', 'voice')
CACHE = os.path.join(SOURCES, 'takes')
RATE = 24000
PAD = 0.12  # quiet round every line, so nothing bleeds when a decoder adds delay

_model = None


def model():
    global _model
    if _model is None:
        import onnxruntime as ort
        from kokoro_onnx import Kokoro
        options = ort.SessionOptions()
        options.intra_op_num_threads = options.inter_op_num_threads = 1
        session = ort.InferenceSession(os.path.join(SOURCES, 'kokoro', 'kokoro.onnx'), options, providers=['CPUExecutionProvider'])
        _model = Kokoro.from_session(session, os.path.join(SOURCES, 'kokoro', 'voices.bin'))
    return _model


def load(path):
    with open(path) as f:
        return json.load(f)


def spoken(node):
    if isinstance(node, dict):
        if 'who' in node and 'text' in node:
            yield node['who'], node['text']
        for v in node.values():
            yield from spoken(v)
    elif isinstance(node, list):
        for v in node:
            yield from spoken(v)


def script():
    """{file: [(speaker, text)]}, each line once."""
    files = {}
    for path in sorted(glob.glob(os.path.join(ROOT, 'data/missions/*/*.json'))):
        files[os.path.basename(path)[:-5]] = list(dict.fromkeys(spoken(load(path))))
    for path in sorted(glob.glob(os.path.join(ROOT, 'data/characters/*.json'))):
        for c in load(path):
            lines = [(c['id'], t) for kind in ('barks', 'orders') for ts in c.get(kind, {}).values() for t in ts]
            if lines:
                files[c['id']] = list(dict.fromkeys(lines))
    for c in load(os.path.join(ROOT, 'data/radio/cockpit.json')):
        files[f"cockpit-{c['id']}"] = [(f"cockpit-{c['id']}", t) for t in c['lines'].values()]
    for c in load(os.path.join(ROOT, 'data/radio/enemies.json')):
        files[f"enemy-{c['id']}"] = [(f"enemy-{c['id']}", t) for k in ('attack', 'hurt', 'lost', 'kill') for t in c[k]]
    return files


def style(name):
    """A voice, or a blend such as `bm_george:0.6+am_onyx:0.4`."""
    total = None
    for part in name.split('+'):
        voice, _, weight = part.partition(':')
        v = model().get_voice_style(voice) * float(weight or 1)
        total = v if total is None else total + v
    return total


def shift(x, semitones):
    """Pitch and formants together, as if the speaker were larger or smaller. Speed is restored by the caller."""
    if not semitones:
        return x
    ratio = 2 ** (semitones / 12)
    return signal.resample(x, int(len(x) / ratio))


def take(job):
    who, text, cast = job
    name = hashlib.sha1(json.dumps([text, cast], sort_keys=True).encode()).hexdigest()[:20]
    path = os.path.join(CACHE, name + '.wav')
    if not os.path.exists(path):
        # Several voices for one speaker (an enemy squadron) take turns, line by line
        voices = cast['voice'] if isinstance(cast['voice'], list) else [cast['voice']]
        voice = voices[int(name, 16) % len(voices)]
        semitones = cast.get('pitch', 0)
        speed = cast.get('speed', 1) / 2 ** (semitones / 12)
        said = text.replace('--', '-').replace('’', "'")
        x, _ = model().create(said, voice=style(voice), speed=float(np.clip(speed, 0.5, 2)), lang='en-gb' if voice[0] == 'b' else 'en-us')
        x = shift(np.asarray(x, dtype=np.float64).ravel(), semitones)
        loud = np.abs(x) > 0.012 * np.abs(x).max()
        first, last = np.argmax(loud), len(x) - np.argmax(loud[::-1])
        x = x[max(0, first - 240):min(len(x), last + 1200)]
        # Even out the level so quiet speakers are as audible as loud ones
        x = signal.sosfilt(signal.butter(2, 70, 'highpass', fs=RATE, output='sos'), x)
        env = np.sqrt(signal.sosfiltfilt(signal.butter(1, 6, fs=RATE, output='sos'), x * x).clip(1e-9))
        gain = np.minimum(1, (0.1 / env.clip(1e-4)) ** 0.45)
        x = x * gain
        active = env > 0.1 * env.max()
        x *= 0.12 / np.sqrt(np.mean(x[active] ** 2))
        x = np.tanh(x * 1.1) / 1.1
        n = min(480, len(x) // 4)
        x[:120] *= np.linspace(0, 1, 120)
        x[-n:] *= np.linspace(1, 0, n)
        sf.write(path + '.tmp.wav', x, RATE)
        os.replace(path + '.tmp.wav', path)
    return who, text, path


def main():
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    cast = load(os.path.join(HERE, 'cast.json'))
    files = script()
    jobs = {(w, t): (w, t, cast[w]) for lines in files.values() for w, t in lines}
    with ProcessPoolExecutor(4) as pool:
        takes = {}
        for i, (w, t, p) in enumerate(pool.map(take, jobs.values(), chunksize=6)):
            takes[w, t] = p
            if i % 50 == 0:
                print(i, 'of', len(jobs), flush=True)
    index, seconds = {}, 0
    for name, lines in files.items():
        parts, at, slots = [], 0.0, []
        for w, t in lines:
            x, _ = sf.read(takes[w, t])
            slots.append([w, t, round(at + PAD, 3), round(len(x) / RATE, 3)])
            parts += [np.zeros(int(PAD * RATE)), x, np.zeros(int(PAD * RATE))]
            at += len(x) / RATE + 2 * int(PAD * RATE) / RATE
        with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
            sf.write(tmp.name, np.concatenate(parts), RATE)
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', tmp.name, '-map_metadata', '-1', '-b:a', '40k', os.path.join(OUT, name + '.mp3')], check=True)
        index[name] = slots
        seconds += at
    with open(os.path.join(ROOT, 'data', 'radio', 'takes.json'), 'w') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    print(len(jobs), 'lines', round(seconds / 60, 1), 'minutes')


if __name__ == '__main__':
    main()
