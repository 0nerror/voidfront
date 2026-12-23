"""Shared signal tools for the sound builders. Everything is mono or stereo float at 44.1 kHz."""
import json, os, subprocess, tempfile

import numpy as np
from numba import njit
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
SOURCES = os.environ.get('VOIDFRONT_SOURCES', os.path.join(HERE, '.sources'))
RATE = 44100


def db(x):
    return 10 ** (x / 20)


def rng(seed):
    return np.random.default_rng(seed)


def n(seconds):
    return int(round(seconds * RATE))


def times(seconds):
    return np.arange(n(seconds)) / RATE


# ------------------------------------------------------------------ files

_loaded = {}


def load(path, mono=True):
    """A source recording, by path under the sources folder, trimmed to where it starts."""
    key = (path, mono)
    if key not in _loaded:
        full = os.path.join(SOURCES, path)
        try:
            x, r = sf.read(full, always_2d=True)
        except Exception:
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', full, '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
            x, r = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(float), RATE
        if r != RATE:
            x = signal.resample_poly(x, RATE, r, axis=0)
        if mono:
            x = x.mean(axis=1)
        level = np.abs(x) if x.ndim == 1 else np.abs(x).max(axis=1)
        peak = level.max() or 1
        x = x[max(0, np.argmax(level > 0.02 * peak) - 60):]
        _loaded[key] = x / peak
    return _loaded[key].copy()


def write_sprite(path, takes, gap=0.12, bitrate='112k', peak=0.89):
    """
    Several takes in one MP3 with quiet between them. Returns (onset, [[start, seconds], ...]). A
    decoder may shift everything by a few hundredths of a second. The onset is when the file first
    reaches a tenth of its peak, so the game can measure that shift and undo it.
    """
    stereo = any(t.ndim == 2 for t in takes)
    wide = [np.stack([t, t], axis=1) if stereo and t.ndim == 1 else t for t in takes]
    top = max(np.abs(t).max() for t in wide)
    parts, slots, at = [], [], 0
    quiet = np.zeros((n(gap), 2) if stereo else n(gap))
    for t in wide:
        parts += [quiet, t * (peak / top), quiet]
        slots.append([round((at + len(quiet)) / RATE, 4), round(len(t) / RATE, 4)])
        at += 2 * len(quiet) + len(t)
    whole = np.concatenate(parts)
    level = np.abs(whole) if whole.ndim == 1 else np.abs(whole).max(axis=1)
    onset = round(int(np.argmax(level > 0.1 * level.max())) / RATE, 4)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        sf.write(tmp.name, whole, RATE, subtype='PCM_24')
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', tmp.name, '-map_metadata', '-1', '-b:a', bitrate, path], check=True)
    return onset, slots


# ------------------------------------------------------------------ shaping


def filt(x, kind, hz, order=2):
    hz = np.clip(np.asarray(hz, dtype=float), 12, RATE * 0.48)
    return signal.sosfilt(signal.butter(order, hz, kind, fs=RATE, output='sos'), x, axis=0)


def lp(x, hz, order=2):
    return filt(x, 'lowpass', hz, order)


def hp(x, hz, order=2):
    return filt(x, 'highpass', hz, order)


def bp(x, low, high, order=2):
    return filt(x, 'bandpass', [low, high], order)


def bell(x, hz, gain_db, q=1.0):
    a, w = db(gain_db / 2), 2 * np.pi * hz / RATE
    alpha = np.sin(w) / (2 * q)
    b = [1 + alpha * a, -2 * np.cos(w), 1 - alpha * a]
    c = [1 + alpha / a, -2 * np.cos(w), 1 - alpha / a]
    return signal.lfilter(np.array(b) / c[0], np.array(c) / c[0], x, axis=0)


def sweep(x, cutoff, q=0.8, kind='low'):
    """A state-variable filter whose cutoff moves. `cutoff` is a curve as long as x."""
    f = np.tan(np.pi * np.clip(cutoff[:len(x)], 15, RATE * 0.45) / RATE)
    return _svf(np.ascontiguousarray(x, dtype=float), f, 1 / q, ('low', 'band', 'high').index(kind))


@njit(cache=True)
def _svf(x, f, k, kind):
    out, a, b = np.empty_like(x), 0.0, 0.0
    for i in range(len(x)):
        g = f[i]
        h = (x[i] - a * (g + k) - b) / (1 + g * (g + k))
        band = g * h + a
        a = band + g * h
        low = g * band + b
        b = low + g * band
        out[i] = low if kind == 0 else band if kind == 1 else h
    return out


def drive(x, amount):
    """Soft clipping that keeps the level about the same."""
    return np.tanh(x * amount) / np.tanh(amount)


def decay(seconds, tau, attack=0.0015):
    t = times(seconds)
    e = np.exp(-t / tau)
    k = max(1, n(attack))
    e[:k] *= np.linspace(0, 1, min(k, len(e)))
    return fade(e, 0, min(0.03, seconds / 4))


def fade(x, start=0.002, end=0.02):
    x = x.copy()
    shape = (lambda k: np.linspace(0, 1, k)) if x.ndim == 1 else (lambda k: np.linspace(0, 1, k)[:, None])
    a, b = n(start), n(end)
    if a:
        x[:a] *= shape(a)
    if b:
        x[-b:] *= shape(b)[::-1]
    return x


def curve(points, seconds):
    """Exponential-ish line through (time, value) points."""
    t, v = zip(*points)
    return np.exp(np.interp(times(seconds), t, np.log(np.maximum(v, 1e-6))))


def noise(seconds, seed, tilt=0.0):
    """White at tilt 0, pink near -3, brown near -6 (dB per octave)."""
    k = n(seconds)
    spectrum = np.fft.rfft(rng(seed).standard_normal(k))
    f = np.maximum(np.fft.rfftfreq(k, 1 / RATE), 20)
    x = np.fft.irfft(spectrum * (f / 1000) ** (tilt / 6.02), k)
    return x / (np.abs(x).max() or 1)


def tone(hz, shape='sine', phase=0.0):
    """An oscillator following a frequency curve. Band-limited well enough by the filters after it."""
    p = np.cumsum(hz) / RATE + phase
    if shape == 'sine':
        return np.sin(2 * np.pi * p)
    dt = np.asarray(hz) / RATE
    saw = 2 * (p % 1) - 1 - _blep(p % 1, dt)
    if shape == 'saw':
        return saw
    q = (p + 0.5) % 1
    return (saw - (2 * q - 1 - _blep(q, dt))) * 0.5


def _blep(p, dt):
    out = np.zeros_like(p)
    a, b = p < dt, p > 1 - dt
    u = p[a] / dt[a]
    out[a] = u + u - u * u - 1
    u = (p[b] - 1) / dt[b]
    out[b] = u * u + u + u + 1
    return out


def pitched(x, ratio):
    """Faster and higher, or slower and lower, like tape."""
    if abs(ratio - 1) < 1e-6:
        return x
    k = int(len(x) / ratio)
    at = np.arange(k) * ratio
    if x.ndim == 1:
        return np.interp(at, np.arange(len(x)), lp(x, RATE * 0.45 / ratio, 6) if ratio > 1.05 else x)
    return np.stack([pitched(x[:, c], ratio) for c in range(x.shape[1])], axis=1)


def layer(seconds, *parts):
    """Mix (sound, gain dB, start seconds) into a fixed length."""
    stereo = any(p[0].ndim == 2 for p in parts)
    out = np.zeros((n(seconds), 2) if stereo else n(seconds))
    for part in parts:
        x, gain = part[0], part[1]
        at = n(part[2]) if len(part) > 2 else 0
        if stereo and x.ndim == 1:
            x = np.stack([x, x], axis=1)
        x = x[:max(0, len(out) - at)]
        out[at:at + len(x)] += x * db(gain)
    return out


def unit(x):
    return x / (np.abs(x).max() or 1)


def room(x, seconds=1.2, bright=5000, seed=7, wet_db=-14, width=1.0, before=0.008):
    """Stereo space: two different tails of decaying noise that darken as they die."""
    wet = []
    for c in range(2):
        tail = noise(seconds, seed + c * 101) * np.exp(-times(seconds) * 6.9 / seconds)
        dark = lp(tail, bright * 0.25)
        blend = np.exp(-times(seconds) * 5 / seconds)
        ir = np.concatenate([np.zeros(n(before)), lp(tail, bright) * blend + dark * (1 - blend)])
        ir /= np.sqrt(np.sum(ir ** 2))
        src = x if x.ndim == 1 else x[:, c]
        wet.append(signal.fftconvolve(src, ir))
    wet = np.stack(wet, axis=1) * db(wet_db)
    middle = wet.mean(axis=1, keepdims=True)
    wet = middle + (wet - middle) * width
    dry = np.stack([x, x], axis=1) if x.ndim == 1 else x
    out = wet
    out[:len(dry)] += dry
    return out


def squash(x, threshold_db=-14, ratio=4, attack=0.002, release=0.08):
    """A compressor, for density. Peak follows afterwards by normalising."""
    level = np.abs(x) if x.ndim == 1 else np.abs(x).max(axis=1)
    out = _follow(level, np.exp(-1 / (attack * RATE)), np.exp(-1 / (release * RATE)))
    over = np.maximum(0, 20 * np.log10(np.maximum(out, 1e-6)) - threshold_db)
    g = db(-over * (1 - 1 / ratio))
    return x * (g if x.ndim == 1 else g[:, None])


@njit(cache=True)
def _follow(level, a, r):
    env, out = 0.0, np.empty_like(level)
    for i in range(len(level)):
        c = a if level[i] > env else r
        env = c * env + (1 - c) * level[i]
        out[i] = env
    return out


def loop(x, cross=0.4, spare=0.3):
    """
    Make x repeat without a seam. Returns (audio, loop seconds). The audio runs on past the loop
    point by `spare`, so a player may start the loop anywhere in that first stretch.
    """
    c = n(cross)
    body = x[:len(x) - c].copy()
    ramp = np.linspace(0, np.pi / 2, c)
    a, b = np.sin(ramp), np.cos(ramp)
    if x.ndim == 2:
        a, b = a[:, None], b[:, None]
    body[:c] = x[:c] * a + x[len(x) - c:] * b
    return np.concatenate([body, body[:n(spare)]]), len(body) / RATE


BANDS = ((20, 80), (80, 250), (250, 1000), (1000, 4000), (4000, 16000))


def shares(x):
    """Energy by band, as fractions."""
    m = x if x.ndim == 1 else x.mean(axis=1)
    e, f = np.abs(np.fft.rfft(m)) ** 2, np.fft.rfftfreq(len(m), 1 / RATE)
    b = np.array([e[(f >= lo) & (f < hi)].sum() for lo, hi in BANDS]) + 1e-12
    return b / b.sum()


def balance(x, target, reach=19):
    """
    Tilt a sound toward a share of energy per band, with wide minimum-phase filters. Weight that only
    exists under 80 Hz is silence on a laptop, so every sound must also speak above it.
    """
    want = 10 * np.log10(np.maximum(target, 0.3) / sum(target))
    given = np.zeros(5)
    for _ in range(8):
        step = 0.6 * (want - 10 * np.log10(shares(x)))
        step -= step.mean()
        step = np.clip(given + step, -reach, reach) - given
        given += step
        for hz, g in zip((42, 140, 500, 2000, 7500), step):
            x = bell(x, hz, g, 0.75)
    return x


def save_json(path, value):
    with open(os.path.join(ROOT, path), 'w') as f:
        json.dump(value, f, ensure_ascii=False, indent=None, separators=(',', ':'))
        f.write('\n')
