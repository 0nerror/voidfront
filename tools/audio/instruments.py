"""
Build the orchestra: trimmed, tuned, looped notes from the CC0 recordings of VSCO 2 CE and VCSL,
plus a few synthesised instruments. Writes public/audio/music/*.mp3 and data/music/instruments.json.
"""
import glob, os, re, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from scipy import signal

from dsp import *

VS, VC = 'VSCO-2-CE', 'VCSL'
IDIO, MEMB = VC + '/Idiophones/Struck Idiophones', VC + '/Membranophones/Struck Membranophones'
NAMES = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}

# folder, file pattern, lowest, highest, players (1 = as recorded), seconds, sustained, pan, gain dB
TONAL = {
    'violins': (VS + '/Strings/Violin Section/susVib', '*_v2.wav', 55, 88, 1, 3.2, True, -0.45, 0),
    'violins-short': (VS + '/Strings/Violin Section/Spic', '*_v2_rr*.wav', 55, 86, 1, 0.55, False, -0.45, 0),
    'violins-tremolo': (VS + '/Strings/Violin Section/Trem', '*_v2.wav', 55, 86, 1, 3.0, True, -0.45, 0),
    'violas': (VS + '/Strings/Viola Section/susvib', '*_v2_1.wav', 48, 76, 1, 3.2, True, 0.2, 0),
    'cellos': (VS + '/Strings/Cello Section/susvib', '*_v*_1.wav', 36, 66, 1, 3.4, True, 0.4, 0),
    'cellos-short': (VS + '/Strings/Cello Section/spic', '*_v2_RR*.wav', 36, 64, 1, 0.6, False, 0.4, 0),
    'basses': (VS + '/Strings/Solo Contrabass/SusVib', '*_v*_rr1.wav', 28, 50, 3, 3.4, True, 0.5, 0),
    'basses-short': (VS + '/Strings/Solo Contrabass/Spic', '*_v*_rr*.wav', 28, 50, 3, 0.7, False, 0.5, 0),
    'horns': (VS + '/Brass/F Horn/sus', '*_v*_1.wav', 41, 74, 4, 3.0, True, -0.25, 0),
    'horns-short': (VS + '/Brass/F Horn/stac', '*_v*_rr*.wav', 41, 74, 4, 0.7, False, -0.25, 0),
    'trumpets': (VS + '/Brass/Trumpet/sus', '*_v*_rr1.wav', 57, 84, 3, 2.6, True, 0.2, 0),
    'trumpets-short': (VS + '/Brass/Trumpet/stac', '*_v*_rr*.wav', 57, 84, 3, 0.6, False, 0.2, 0),
    'trombones': (VS + '/Brass/Tenor Trombone/sus', '*_v*_1.wav', 38, 67, 3, 2.8, True, 0.35, 0),
    'trombones-short': (VS + '/Brass/Tenor Trombone/stac', '*_v*_rr*.wav', 38, 67, 3, 0.7, False, 0.35, 0),
    'tuba': (VS + '/Brass/Tuba/sus', '*_v*_rr1_Mid.wav', 28, 53, 1, 2.8, True, 0.3, 0),
    'flute': (VS + '/Woodwinds/Flute/susvib', '*_v1_1.wav', 60, 94, 1, 3.2, True, -0.1, 0),
    'oboe': (VS + '/Woodwinds/Oboe/Vib', '*_v*_Main.wav', 58, 88, 1, 3.0, True, 0.05, 0),
    'clarinet': (VS + '/Woodwinds/Clarinet/susLong', '*_v*_rr1_sum.wav', 50, 84, 1, 3.0, True, -0.05, 0),
    'bassoon': (VS + '/Woodwinds/Bassoon/sus', '*_v*_1.wav', 34, 64, 1, 2.8, True, 0.1, 0),
    'harp': (VS + '/Strings/Harp', '*.wav', 33, 96, 1, 2.6, False, -0.55, 0),
    'organ': (VC + '/Aerophones/Edge-blown Aerophones/Pipe Organ/Loud', '*.wav', 36, 84, 1, 3.2, True, 0, 0),
    'recorder': (VC + '/Aerophones/Edge-blown Aerophones/Baroque Bass Recorder/SusVib', '*.wav', 48, 78, 1, 2.8, True, 0.1, 0),
    'zither': (VC + '/Chordophones/Zithers/Dan Tranh/Vibrato', '*_vib_ff_1.wav', 47, 86, 1, 2.0, False, 0.25, 0),
    'strumstick': (VC + '/Chordophones/Composite Chordophones/Strumstick/Finger', '*_vl3_rr*.wav', 50, 79, 1, 1.4, False, -0.2, 0),
    'glasses': (VC + '/Idiophones/Friction Idiophones/Wine Glasses/Sustains/Slow', '*.wav', 63, 84, 1, 3.4, True, 0, 0),
    'bowed-vibes': (IDIO + '/Vibraphone/Bowed', '*.wav', 53, 90, 1, 3.4, True, 0, 0),
    'chimes': (IDIO + '/Hand Chimes', '*.wav', 56, 96, 1, 2.6, False, 0.15, 0),
    'bells': (IDIO + '/Tubular Bells 1', '*_f*_rr*.wav', 58, 82, 1, 3.4, False, -0.35, 0),
    'glock': (IDIO + '/Glockenspiel', 'glock_loud*.wav', 76, 108, 1, 1.6, False, -0.3, 0),
}

P1 = VS + '/VSCO 1 Percussion'
# takes, seconds, pan, gain dB
DRUMS = {
    'taiko': ([P1 + '/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_ff_1.wav', P1 + '/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_ff_2.wav',
               P1 + '/drums/other/ethnic/giant/sticks/EthnicLargeSticks_hit_fff_1.wav', P1 + '/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_f_1.wav'], 1.8, 0.0, 0),
    'low-tom': ([MEMB + '/Tom 2/Stick/TomL_HitS_v4_rr1_Mid.wav', MEMB + '/Tom 2/Stick/TomL_HitS_v4_rr2_Mid.wav', MEMB + '/Tom 2/Stick/TomL_HitS_v3_rr1_Mid.wav'], 1.0, -0.3, 0),
    'bass-drum': ([MEMB + f'/Bass Drum 1/BDrumNew_hit_v{v}_Sum.wav' for v in ('7_rr1', '7_rr2', '5_rr1')], 1.8, 0.05, 0),
    'snare': ([P1 + f'/drums/snare/drum1/snare1_{v}.wav' for v in ('ff_1', 'ff_2', 'f_1', 'f_2')], 0.6, -0.1, 0),
    'field-drum': ([MEMB + f'/Snare Drum, Rope Tension/Low/RopeSnare_low_sn_Main_vl3_{v}.wav' for v in ('rr1', 'rr3')], 0.7, 0.2, 0),
    'cymbal': ([IDIO + '/Suspended Cymbal 1/susCymb1_hit_fff1.wav', IDIO + '/Suspended Cymbal 1/susCymb1_hit_f1.wav'], 3.4, 0.35, 0),
    'swell': ([IDIO + '/Suspended Cymbal 1/susCymb1_cresc_2s.wav', IDIO + '/Suspended Cymbal 1/susCymb1_cresc_1.5s.wav'], 3.2, -0.35, 0),
    'gong': ([P1 + '/varMetal/Gong/gong_hit_ff.wav', P1 + '/varMetal/Gong/gong_hit_mf.wav'], 5.0, 0.1, 0),
    'anvil': ([IDIO + f'/Anvil/Anvil_Hit{i}_v3_rr1_Mid.wav' for i in (1, 2, 3)], 1.2, 0.4, 0),
    'brake-drum': ([IDIO + '/Brake Drum/BrakeDrum1_Hammer_v3_rr1_Mid.wav', IDIO + '/Brake Drum/BrakeDrum1_Hammer_v2_rr1_Mid.wav', IDIO + '/Brake Drum/BrakeDrum2_Hammer1_v2_rr1_Mid.wav'], 1.0, -0.4, 0),
    'log-drum': ([IDIO + f'/Slit Drum/LogDrum{p}_MedM_v3_rr1_Sum.wav' for p in ('Lo', 'Hi')], 0.7, 0.35, 0),
    'frame-drum': ([MEMB + f'/Frame Drum/HDrumL_Hit_v3_rr{i}_Sum.wav' for i in (1, 2)] + [MEMB + '/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav'], 1.2, -0.15, 0),
    'darbuka': ([MEMB + f'/Darbuka/Darbuka_{i}_hit_vl2_rr{r}.wav' for i in (1, 2, 3) for r in (1, 2)], 0.6, 0.25, 0),
    'shaker': ([IDIO + f'/Shaker, Large/LShaker_{v}_Mid.wav' for v in ('Shake1D_rr2', 'Shake1D_rr3', 'Shake1U_rr1')], 0.35, -0.5, 0),
    'ratchet': ([IDIO + '/Ratchet/Ratchet1_Crank_rr1_Mid.wav', IDIO + '/Ratchet/Ratchet2_Crank_v1_rr1_Mid.wav'], 0.8, 0.5, 0),
}


def label(path):
    m = re.search(r'(?:^|_)([A-G]#?)(-?\d)(?=[_.])', os.path.basename(path))
    return None if not m else NAMES[m[1]] + 12 * (int(m[2]) + 1)


def pitch_of(x, near):
    """Fundamental near a guessed MIDI note, by autocorrelation of the steady part."""
    a = x[n(0.25):n(0.25) + 32768] if len(x) > n(0.4) + 16384 else x[n(0.04):]
    a = a * np.hanning(len(a))
    size = 1 << 18
    corr = np.fft.irfft(np.abs(np.fft.rfft(a, size)) ** 2)[:RATE // 18]
    guess = RATE / (440 * 2 ** ((near - 69) / 12))
    lo, hi = int(guess * 0.955), min(len(corr) - 2, int(guess * 1.047) + 2)
    if hi <= lo + 1:
        return near, 0.0
    i = lo + int(np.argmax(corr[lo:hi]))
    p, q, r = corr[i - 1:i + 2]
    period = i + 0.5 * (p - r) / (p - 2 * q + r + 1e-12)
    return 69 + 12 * np.log2(RATE / period / 440), corr[i] / corr[0]


def octave_shift(files):
    """Libraries number octaves differently. Vote on how far this one is from C4 = 60."""
    votes = {-12: 0.0, 0: 0.0, 12: 0.0}
    for f in files[:: max(1, len(files) // 6)]:
        x = load(f)
        spectrum = np.abs(np.fft.rfft(x[:65536] * np.hanning(min(len(x), 65536)), 1 << 17))
        for shift in votes:
            f0 = 440 * 2 ** ((label(f) + shift - 69) / 12)
            bins = [int(f0 * k / RATE * (1 << 17)) for k in range(1, 9)]
            comb = sum(spectrum[max(0, b - 5):b + 6].max() for b in bins if b < 60000)
            between = sum(spectrum[max(0, int(b - bins[0] / 2) - 5):int(b - bins[0] / 2) + 6].max() for b in bins if b < 60000)
            votes[shift] += (comb - 1.6 * between) / spectrum.max()
    return max(votes, key=votes.get)


def sustain(x, seconds):
    """Attack, then a stretch that repeats without a seam. Returns audio, loop start, loop length."""
    x = x[:n(seconds + 0.6)]
    start = min(0.55, len(x) / RATE * 0.25)
    body, length = loop(x[n(start):], cross=min(0.6, (len(x) / RATE - start) * 0.35), spare=0.25)
    c = n(0.12)
    head = x[:n(start) + c].copy()
    out = np.concatenate([head[:-c], body])
    # The loop opens with a blend of its own end, so meet it with a short crossfade
    ramp = np.linspace(0, 1, c)
    out[n(start):n(start) + c] = head[-c:] * np.cos(ramp * np.pi / 2) + out[n(start):n(start) + c] * np.sin(ramp * np.pi / 2)
    return out, start + 0.13, length


def even(x):
    """Hold the level of a sustained note, so that its loop does not breathe."""
    env = np.sqrt(lp(x * x, 3, 1).clip(1e-10))
    target = np.median(env[n(0.3):]) if len(env) > n(0.5) else env.max()
    g = np.clip((target / env.clip(target * 0.15)) ** 0.8, 0.4, 3.5)
    g[:n(0.25)] = g[min(len(g) - 1, n(0.25))]
    return x * g


def section(files, zones, i, players, seed):
    """Several players from one: neighbouring recordings brought to the same pitch, never quite together."""
    midi = zones[i][0]
    r = rng(seed)
    own = zones[i][1]
    out = own * 1.0
    for p in range(1, players):
        j = int(np.clip(i + (-1) ** p * ((p + 1) // 2), 0, len(zones) - 1))
        x = pitched(zones[j][1], 2 ** ((midi - zones[j][0]) / 12 + r.uniform(-7, 7) / 1200))
        at = n(r.uniform(0.004, 0.02))
        x = np.concatenate([np.zeros(at), x])[:len(out)]
        out[:len(x)] += x * r.uniform(0.7, 0.95)
    return out / np.sqrt(players)


def tonal(name):
    folder, pattern, low, high, players, seconds, held, pan, gain = TONAL[name]
    files = [f for f in sorted(glob.glob(os.path.join(SOURCES, glob.escape(folder), pattern))) if label(f) is not None]
    files = [os.path.relpath(f, SOURCES) for f in files]
    # Bells have no true fundamental to measure: their maker's labels are one octave low
    struck = name in ('bells', 'glock', 'chimes')
    shift = 12 if struck else octave_shift(files)
    by_note = {}
    for f in files:
        by_note.setdefault(label(f) + shift, []).append(f)
    # The loudest layer each note has: brightness is easy to take away and impossible to add
    loudness = lambda f: int((re.search(r'_v(\d)', os.path.basename(f)) or [0, 0])[1])
    for m, fs in by_note.items():
        top = max(map(loudness, fs))
        by_note[m] = [f for f in fs if loudness(f) == top]
    # One recording every three semitones or so is close enough not to hear the stretch
    notes, last = [], -99
    for m in sorted(by_note):
        if low - 3 <= m <= high + 3 and m - last >= 3:
            notes.append(m)
            last = m
    rounds = 1 if held or players > 1 or len(notes) > 9 else 2
    zones = []
    for m in notes:
        for f in by_note[m][:rounds]:
            x = load(f)[:n(seconds + 1.2)]
            real, sure = pitch_of(x, m)
            if struck or not np.isfinite(real) or sure < 0.2 or abs(real - m) > 0.9:
                real = m
            x = hp(x, 24)
            if held:
                x = even(x)
            zones.append((real, x))
    takes, meta = [], []
    for i, (real, x) in enumerate(zones):
        if players > 1:
            x = section(files, zones, i, players, i + 11)
        if held:
            x, start, length = sustain(x, seconds)
            level = np.sqrt(np.mean(x[n(0.4):] ** 2))
            x = x * (0.16 / level)
            meta.append([round(real, 2), round(start, 3), round(length, 4)])
        else:
            x = fade(x[:n(seconds)], 0.0005, min(0.35, seconds * 0.4))
            level = np.sqrt(np.mean(x[:n(0.25)] ** 2))
            x = x * (0.2 / level)
            meta.append([round(real, 2)])
        top = np.abs(x).max()
        takes.append(x if top < 1.4 else np.tanh(x / top * 1.4) / np.tanh(1.4) * 1.4)
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/music', name + '.mp3'), takes, bitrate='72k')
    return name, dict(onset=onset, pan=pan, held=held, zones=[s + m for s, m in zip(slots, meta)]), f'{name}: {len(zones)} notes, shift {shift}, {zones[0][0]:.1f}..{zones[-1][0]:.1f}'


def drum(name):
    paths, seconds, pan, gain = DRUMS[name]
    takes = []
    for p in paths:
        x = hp(load(p), 24)[:n(seconds)]
        takes.append(fade(unit(x), 0.0003, min(0.6, len(x) / RATE * 0.4)))
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/music', name + '.mp3'), takes, bitrate='96k')
    return name, dict(onset=onset, pan=pan, held=False, zones=slots), f'{name}: {len(takes)} takes'


def timpani(_):
    """Five drums, tuned by measurement, and a roll."""
    takes, meta = [], []
    for i in range(1, 6):
        path = f'{MEMB}/Timpani 1/Hit/Timpani{i}_Hit_v4_rr1_Sum.wav'
        if not os.path.exists(os.path.join(SOURCES, path)):
            continue
        x = load(path)[:n(2.4)]
        spectrum = np.abs(np.fft.rfft(x[n(0.08):n(0.08) + 65536] * np.hanning(len(x[n(0.08):n(0.08) + 65536])), 1 << 18))
        a, b = int(60 / RATE * (1 << 18)), int(240 / RATE * (1 << 18))
        # The lowest strong mode is the note; the loudest is often a fifth above it
        peaks, _ = signal.find_peaks(spectrum[a:b], height=0.3 * spectrum[a:b].max(), distance=30)
        hz = (a + peaks[0]) * RATE / (1 << 18)
        takes.append(fade(unit(hp(x, 30)), 0.0003, 0.7))
        meta.append([round(69 + 12 * np.log2(hz / 440), 2)])
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/music/timpani.mp3'), takes, bitrate='96k')
    zones = sorted((s + m for s, m in zip(slots, meta)), key=lambda z: z[2])
    return 'timpani', dict(onset=onset, pan=0.15, held=False, zones=zones), f'timpani: {[z[2] for z in zones]}'


def didgeridoo(_):
    """A drone in no particular key, so measure it and let the game tune it."""
    takes, meta = [], []
    for v in ('Sus2', 'Sus3', 'Sus8'):
        x = load(f'{VC}/Aerophones/Lip Aerophones/Didgeridoo/Didgeridoo1_{v}_Main.wav')[:n(4.6)]
        a = x[n(0.4):n(0.4) + 65536] * np.hanning(len(x[n(0.4):n(0.4) + 65536]))
        corr = np.fft.irfft(np.abs(np.fft.rfft(a, 1 << 18)) ** 2)
        lo, hi = int(RATE / 115), int(RATE / 48)
        midi = 69 + 12 * np.log2(RATE / (lo + np.argmax(corr[lo:hi])) / 440)
        x, start, length = sustain(even(x), 3.6)
        takes.append(x * 0.16 / np.sqrt(np.mean(x[n(0.4):] ** 2)))
        meta.append([round(midi, 2), round(start, 3), round(length, 4)])
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/music/didgeridoo.mp3'), takes, bitrate='72k')
    return 'didgeridoo', dict(onset=onset, pan=0.0, held=True, zones=sorted((s + m for s, m in zip(slots, meta)), key=lambda z: z[2])), f'didgeridoo: {[m[0] for m in meta]}'


# ---------------------------------------------------------------- synthesised

VOWEL = [(730, 90, 0), (1090, 110, -7), (2440, 170, -16), (3400, 250, -22)]


def synth(name):
    takes, meta = [], []
    spec = {
        'choir': (range(45, 78, 4), 3.6, True, 0.0), 'pad': (range(38, 80, 5), 3.6, True, 0.0),
        'glass-pad': (range(50, 92, 5), 3.6, True, 0.0), 'growl': (range(26, 50, 3), 0.9, False, 0.0),
        'pulse': (range(38, 86, 4), 0.5, False, 0.3), 'stab': (range(43, 80, 4), 0.9, False, -0.2),
    }[name]
    notes, seconds, held, pan = spec
    for m in notes:
        hz = 440 * 2 ** ((m - 69) / 12)
        r = rng(m)
        t = times(seconds + 1.2 if held else seconds)
        x = np.zeros(len(t))
        if name == 'choir':
            for v in range(9):
                drift = np.interp(t, np.linspace(0, t[-1], 14), r.normal(0, 6, 14))
                vib = 1 + 0.006 * np.sin(2 * np.pi * (r.uniform(4.6, 5.8) * t + r.random()))
                x += tone(hz * 2 ** ((r.uniform(-9, 9) + drift) / 1200) * vib, 'saw', r.random())
            x += noise(len(t) / RATE, m)[:len(x)] * 0.6
            x = sum(bp(x, max(60, f - w), f + w, 1) * db(g) for f, w, g in VOWEL) + 0.12 * lp(x, hz * 1.8)
        elif name == 'pad':
            for v in range(7):
                x += tone(hz * 2 ** (r.uniform(-11, 11) / 1200) * np.ones(len(t)), 'saw', r.random())
            x += 1.5 * tone(hz / 2 * np.ones(len(t)))
            x = lp(x, min(2600, hz * 7), 2)
        elif name == 'glass-pad':
            for k, g in ((1, 1), (2.003, 0.45), (3.01, 0.32), (5.43, 0.14), (6.98, 0.06)):
                for side in (-1, 1):
                    x += g * tone(hz * k * (1 + side * 0.0013) * np.ones(len(t)), 'sine', r.random()) * (1 + 0.25 * np.sin(2 * np.pi * (r.uniform(0.2, 0.6) * t + r.random())))
        elif name == 'growl':
            for d in (-9, 0, 8):
                x += tone(hz * 2 ** (d / 1200) * np.ones(len(t)), 'saw', r.random())
            x = drive(sweep(x / 3, 90 + 1900 * np.exp(-t / 0.16), 2.2), 3) + 0.8 * tone(hz * np.ones(len(t)))
            x = x * np.exp(-t / 0.5)
        elif name == 'pulse':
            for d in (-6, 6):
                x += tone(hz * 2 ** (d / 1200) * np.ones(len(t)), 'square', r.random())
            x = sweep(x / 2, 300 + 5200 * np.exp(-t / 0.05), 2.4) * np.exp(-t / 0.14)
        else:
            for v in range(7):
                x += tone(hz * 2 ** (r.uniform(-16, 16) / 1200) * np.ones(len(t)), 'saw', r.random())
            x = drive(sweep(x / 5, 500 + 5600 * np.exp(-t / 0.12), 1.0), 1.8) * np.exp(-t / 0.3)
        if held:
            x[:n(0.12)] *= np.linspace(0, 1, n(0.12))
            x, start, length = sustain(x, seconds)
            x *= 0.16 / np.sqrt(np.mean(x[n(0.4):] ** 2))
            meta.append([m, round(start, 3), round(length, 4)])
        else:
            x = fade(x, 0.001, 0.1)
            x *= 0.2 / np.sqrt(np.mean(x[:n(0.25)] ** 2))
            meta.append([m])
        takes.append(x)
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/music', name + '.mp3'), takes, bitrate='72k')
    return name, dict(onset=onset, pan=pan, held=held, zones=[s + z for s, z in zip(slots, meta)]), f'{name}: {len(takes)} notes'


def build(job):
    kind, name = job
    return {'tonal': tonal, 'drum': drum, 'timpani': timpani, 'didgeridoo': didgeridoo, 'synth': synth}[kind](name)


if __name__ == '__main__':
    jobs = [('synth', s) for s in ('choir', 'growl', 'stab', 'pad', 'glass-pad', 'pulse')] + [('tonal', t) for t in TONAL] + [('drum', d) for d in DRUMS] + [('timpani', ''), ('didgeridoo', '')]
    if len(sys.argv) > 1:
        jobs = [j for j in jobs if j[1] in sys.argv[1:]]
    done = {}
    with ProcessPoolExecutor(4) as pool:
        for name, entry, note in pool.map(build, jobs):
            done[name] = entry
            print(note, flush=True)
    if len(sys.argv) == 1:
        save_json('data/music/instruments.json', dict(sorted(done.items())))
