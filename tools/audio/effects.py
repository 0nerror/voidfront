"""
One-shot effects. Every sound is a stack: a recorded transient, a designed body, a low impact and a
tail in a space. Every take is built from a new seed, so no two are the same.
Recordings are CC0; see SOURCES.md. Writes public/audio/fx/*.mp3 and data/audio/bank.json.
"""
import sys
from concurrent.futures import ProcessPoolExecutor

from dsp import *

BANG, SEA, ELEC, MET, SFX = 'oga/25-cc0-bang-firework-sfx/', 'oga/battle-at-sea/', 'oga/electricity-game-sound-pack/', 'oga/metal-impact-sounds/', 'oga/100-cc0-sfx/'
IDIO = 'VCSL/Idiophones/Struck Idiophones/'
GONG = 'VSCO-2-CE/VSCO 1 Percussion/varMetal/Gong/'

SOUNDS = {}


def sound(name, takes=4, bitrate='112k'):
    def register(fn):
        SOUNDS[name] = (fn, takes, bitrate)
        return fn
    return register


# --------------------------------------------------------------- ingredients


def cut(path, seconds, tau=None, ratio=1.0, start=0.0):
    x = pitched(load(path)[n(start):], ratio)[:n(seconds)]
    x = np.pad(x, (0, max(0, n(seconds) - len(x))))
    if tau:
        x = x * np.exp(-times(seconds)[:len(x)] / tau)
    return fade(unit(x), 0.0005, min(0.08, seconds / 3))


def thump(hz_from, hz_to, seconds, tau, bite=1.6):
    """A low hit whose pitch falls: felt more than heard, with enough drive to show on small speakers."""
    hz = hz_to + (hz_from - hz_to) * np.exp(-times(seconds) / (tau * 0.35))
    return unit(drive(tone(hz) * decay(seconds, tau, 0.002), bite))


def crackle(seconds, seed, rate, low=1500, high=9000, ring=0.0016):
    """Electric arcing: short random bursts, each with its own brightness."""
    r = rng(seed)
    x = np.zeros(n(seconds))
    at = 0.0
    while True:
        at += r.exponential(1 / rate)
        i = n(at)
        if i >= len(x) - 400:
            break
        k = min(len(x) - i, n(ring * r.uniform(2, 9)))
        x[i:i + k] += r.standard_normal(k) * np.exp(-np.arange(k) / (ring * RATE * r.uniform(0.5, 1.6))) * r.uniform(0.2, 1) ** 2
    return unit(bp(x, low, high, 1))


def zap(seconds, top, bottom, tau, seed, grit=0.25, q=1.6):
    """The body of an energy weapon: detuned saws torn by noise, falling through a resonant filter."""
    r = rng(seed)
    t = times(seconds)
    hz = bottom + (top - bottom) * np.exp(-t / tau)
    rough = 1 + grit * lp(r.standard_normal(len(t)), 900) * 4
    x = sum(tone(hz * d * rough, 'saw', r.random()) for d in (1, 1.012, 0.503))
    return unit(drive(sweep(x / 3, np.minimum(hz * 7 + 500, 14000), q), 2.4))


def ringing(seconds, partials, tau, seed, fall=0.0):
    """Struck resonances: plates, shield shells, tubes."""
    r = rng(seed)
    t = times(seconds)
    x = np.zeros(len(t))
    for hz, g, k in partials:
        f = hz * r.uniform(0.985, 1.015) * np.exp(-fall * t)
        x += g * tone(f, 'sine', r.random()) * np.exp(-t / (tau * k))
    return unit(x)


def whoosh(seconds, seed, low, high, peak=0.4, tilt=-2):
    t = times(seconds) / seconds
    swell = np.exp(-((t - peak) / (0.18 + 0.1 * (t > peak))) ** 2)
    centre = low + (high - low) * swell
    return unit(sweep(noise(seconds, seed, tilt), centre, 1.4, 'band') * swell)


def fireball(seconds, seed, tau, dark=1800, light=9000):
    """Burning gas: noise that darkens and roars unevenly as it spreads."""
    t = times(seconds)
    rough = 1 + 0.55 * lp(rng(seed + 1).standard_normal(len(t)), 14, 1) / 0.02
    x = sweep(noise(seconds, seed, -2.5), dark + (light - dark) * np.exp(-t / (tau * 0.22)), 0.7)
    return unit(x * np.exp(-t / tau) * np.clip(rough, 0.25, 2.2))


def debris(seconds, seed, count, big=False):
    """Fragments of recorded metal, thinning out."""
    r = rng(seed)
    pool = [MET + f for f in ('thud2.wav', 'thud3.wav', 'clink2.wav', 'clink3.wav', 'bong1.wav')] + [SFX + f'metal_{i:02d}.ogg' for i in (1, 4, 5, 6, 8, 12)]
    x = np.zeros(n(seconds))
    for _ in range(count):
        at = seconds * 0.85 * r.beta(1.1, 2.6)
        piece = cut(pool[r.integers(len(pool))], 0.8, 0.3, r.uniform(0.35, 0.8) if big else r.uniform(0.6, 1.5))
        i = n(at)
        piece = piece[:len(x) - i]
        x[i:i + len(piece)] += piece * r.uniform(0.15, 1) * (1 - at / seconds)
    return unit(x)


def groan(seconds, seed, deep=1.0):
    """A hull giving way: bowed and scraped metal, slowed right down."""
    r = rng(seed)
    pool = [IDIO + 'Brake Drum/BrakeDrum1_Bowed_rr2_Mid.wav', IDIO + 'Brake Drum/BrakeDrum2_Bowed_rr1_Mid.wav', IDIO + 'Suspended Cymbal 1/susCymb1_bow_7.wav', IDIO + 'Suspended Cymbal 1/susCymb1_bow_13.wav']
    a, b = r.choice(len(pool), 2, replace=False)
    x = layer(seconds, (cut(pool[a], seconds, None, r.uniform(0.16, 0.26) * deep), 0), (cut(pool[b], seconds, None, r.uniform(0.1, 0.2) * deep), -3, seconds * 0.15))
    return unit(fade(drive(lp(x, 2600), 2.2), 0.12, seconds * 0.3))


def finish(x, ratio=4, threshold=-15, seconds=None):
    """Glue the layers and leave the peak at 1."""
    x = unit(squash(unit(hp(x, 26)), threshold, ratio))
    if seconds:
        x = fade(x[:n(seconds)], 0, min(0.25, seconds / 4))
    return x


# ------------------------------------------------------------------- weapons


@sound('laser', 6)
def laser(s):
    r = rng(s)
    p = r.uniform(0.94, 1.07)
    d = 0.42
    x = layer(
        d,
        (hp(cut(BANG + f'shot_0{1 + s % 3}.ogg', 0.09, 0.02, 1.15 * p), 900), -5),
        (zap(d, 2500 * p, 150 * p, 0.03, s, 0.3) * decay(d, 0.075), 0),
        (crackle(d, s, 420) * decay(d, 0.05), -7),
        (bp(tone(curve([(0, 420 * p), (0.12, 95 * p), (d, 70)], d), 'square'), 90, 1500) * decay(d, 0.085), -3),
        (thump(170 * p, 52, d, 0.075), 1),
        (lp(cut(BANG + 'cannon_01.ogg', 0.3, 0.09, 0.9 * p), 420), -3),
        (ringing(d, [(610 * p, 1, 1), (927 * p, 0.6, 0.8), (1490 * p, 0.35, 0.6)], 0.11, s, 2.2) , -15, 0.012),
    )
    return room(finish(x), 0.5, 5500, s, -17)[:n(0.6)]


@sound('laser-heavy', 5)
def laser_heavy(s):
    p = rng(s).uniform(0.94, 1.06)
    d = 0.75
    x = layer(
        d,
        (cut(BANG + f'cannon_0{1 + s % 5}.ogg', 0.4, 0.1, 0.82 * p), -3),
        (zap(d, 1500 * p, 82 * p, 0.055, s, 0.4, 2.0) * decay(d, 0.15), 0),
        (zap(d, 760 * p, 44 * p, 0.08, s + 50, 0.5) * decay(d, 0.2), -3),
        (crackle(d, s, 300, 900, 7000, 0.0026) * decay(d, 0.16), -8),
        (thump(130 * p, 36, d, 0.16), 3),
        (lp(cut(SEA + 'cannon_fire_1.ogg', 0.7, 0.2, 1.3 * p), 260), 0),
        (ringing(d, [(196 * p, 1, 1.4), (311 * p, 0.7, 1), (498 * p, 0.5, 0.8), (771 * p, 0.25, 0.6)], 0.2, s, 0.7), -11, 0.02),
    )
    return room(finish(x), 0.9, 4200, s, -15)[:n(1.0)]


@sound('laser-turret', 4)
def laser_turret(s):
    p = rng(s).uniform(0.93, 1.05)
    d = 1.0
    x = layer(
        d,
        (cut(BANG + f'cannon_0{1 + (s + 2) % 5}.ogg', 0.5, 0.12, 0.62 * p), -2),
        (zap(d, 1050 * p, 58 * p, 0.09, s, 0.45, 2.2) * decay(d, 0.24), -1),
        (thump(105 * p, 31, d, 0.24), 3),
        (lp(cut(SEA + 'cannon_fire_1.ogg', 1.0, 0.3, 1.0 * p), 220), 1),
        (cut(MET + 'thud2.wav', 0.5, 0.12, 0.55), -12, 0.05),
    )
    return finish(x, seconds=0.95)


@sound('laser-point', 4)
def laser_point(s):
    p = rng(s).uniform(0.92, 1.1)
    d = 0.26
    return finish(layer(
        d,
        (zap(d, 3200 * p, 320 * p, 0.02, s, 0.2) * decay(d, 0.045), 0),
        (thump(240 * p, 90, d, 0.04), -3),
        (hp(cut(BANG + 'shot_03.ogg', 0.08, 0.015, 1.4), 1200), -8),
    ))


@sound('thorn', 6)
def thorn(s):
    """Sylari: a plucked, singing dart. Tuned, so that a burst makes a chord."""
    r = rng(s)
    p = [1, 1.125, 1.25, 1.5, 0.9375, 1.333][s % 6]
    d = 0.4
    x = layer(
        d,
        (ringing(d, [(392 * p, 1, 1.2), (392 * 2.01 * p, 0.8, 0.8), (392 * 3.98 * p, 0.5, 0.45), (392 * 6.9 * p, 0.3, 0.25)], 0.1, s, 1.4), -1),
        (zap(d, 3000 * p, 260 * p, 0.022, s, 0.08, 3.4) * decay(d, 0.05), -4),
        (sweep(noise(d, s), curve([(0, 9000), (0.08, 1400), (d, 500)], d), 3, 'band') * decay(d, 0.04), -7),
        (thump(200 * p, 65, d, 0.07), 0),
        (lp(cut(BANG + 'bang_03.ogg', 0.25, 0.06, 1.2), 500), -6),
    )
    return room(finish(x), 0.7, 8000, s, -14)[:n(0.65)]


@sound('scrap', 6)
def scrap(s):
    """Kharad: a gun that throws bolts. Powder, a loose breech, and whatever was in the hopper."""
    r = rng(s)
    p = r.uniform(0.9, 1.12)
    d = 0.5
    x = layer(
        d,
        (cut(BANG + f'cannon_0{1 + s % 5}.ogg', 0.35, 0.08, 1.05 * p), 0),
        (cut(BANG + f'shot_0{1 + s % 3}.ogg', 0.2, 0.05, 0.8 * p), -2),
        (thump(180 * p, 55, d, 0.08, 2.4), 1),
        (cut(IDIO + f'Anvil/Anvil_Hit{1 + s % 3}_v2_rr1_Mid.wav', 0.3, 0.05, 0.7 * p), -13, 0.004),
        (cut(SFX + f'metal_{(2, 3, 11)[s % 3]:02d}.ogg', 0.25, 0.08, 0.9 * p), -8, 0.05 + r.uniform(0, 0.02)),
        (fireball(d, s, 0.07), -6),
    )
    return room(finish(drive(unit(x), 1.8)), 0.45, 4500, s, -17)[:n(0.6)]


@sound('plasma', 5)
def plasma(s):
    p = rng(s).uniform(0.94, 1.07)
    d = 1.0
    t = times(d)
    wobble = 0.6 + 0.4 * np.sin(2 * np.pi * (26 * t - 9 * t * t))
    x = layer(
        d,
        # The charge gathers in a few hundredths before it lets go
        (tone(curve([(0, 180 * p), (0.05, 900 * p)], 0.055), 'saw') * np.linspace(0, 1, n(0.055)) ** 2, -10),
        (zap(d, 900 * p, 62 * p, 0.09, s, 0.7, 3.0) * decay(d, 0.2) * wobble, 0, 0.05),
        (sweep(noise(d, s, -2), curve([(0, 3800), (0.2, 700), (d, 240)], d), 2.6) * decay(d, 0.22) * wobble, -2, 0.05),
        (thump(120 * p, 34, d, 0.2, 2.2), 3, 0.05),
        (lp(cut(BANG + 'bang_03.ogg', 0.7, 0.18, 0.6 * p), 700), 0, 0.05),
        (crackle(d, s, 160, 700, 4500, 0.004) * decay(d, 0.3), -10, 0.07),
    )
    return room(finish(x), 0.9, 3200, s, -15)[:n(1.15)]


@sound('particle', 5)
def particle(s):
    p = rng(s).uniform(0.97, 1.04)
    d = 1.0
    x = layer(
        d,
        (hp(cut(BANG + 'shot_02.ogg', 0.12, 0.02, 1.5), 1800), -1),
        (cut(IDIO + 'Anvil/Anvil_Hit2_v3_rr1_Mid.wav', 0.6, 0.06, 0.5 * p), -10),
        (zap(d, 5200 * p, 110 * p, 0.018, s, 0.15, 1.1) * decay(d, 0.09), 0),
        (tone(curve([(0, 3100 * p), (0.3, 2500 * p), (d, 900 * p)], d)) * decay(d, 0.16) * (1 + 0.5 * tone(np.full(n(d), 143.0))), -14),
        (thump(210 * p, 40, d, 0.13, 2.6), 3),
        (lp(cut(SEA + 'cannon_fire_1.ogg', 0.8, 0.2, 1.6 * p), 330), 0),
        (crackle(d, s, 520, 2500, 13000, 0.001) * decay(d, 0.14), -6, 0.01),
        # Coils spinning back down
        (tone(curve([(0, 1250 * p), (d, 330 * p)], d), 'saw') * decay(d, 0.3, 0.04), -26),
    )
    return room(finish(x), 1.1, 7500, s, -14)[:n(1.2)]


@sound('ion', 5)
def ion(s):
    r = rng(s)
    p = r.uniform(0.93, 1.08)
    d = 0.6
    buzz = tone(np.full(n(d), 100.0 * p) * (1 + 0.04 * lp(r.standard_normal(n(d)), 60) / 0.05), 'square')
    x = layer(
        d,
        (hp(cut(ELEC + 'snaploop.wav', 0.35, 0.07, 0.8 * p, r.uniform(0.2, 4)), 500), -2),
        (crackle(d, s, 700, 1200, 11000, 0.0014) * decay(d, 0.12) , -1),
        (bp(drive(buzz * (0.4 + crackle(d, s + 9, 90, 40, 900, 0.01)), 2), 90, 2600) * decay(d, 0.12), -4),
        (thump(140 * p, 46, d, 0.12), 2),
        (tone(curve([(0, 240 * p), (0.1, 760 * p), (d, 130 * p)], d)) * decay(d, 0.1), -9),
    )
    return room(finish(x), 0.6, 8000, s, -16)[:n(0.75)]


@sound('builder', 4)
def builder(s):
    """The Gate's own machines: a struck bell with the attack at the wrong end."""
    p = [1, 1.189, 0.841, 1.414][s % 4]
    d = 0.9
    back = ringing(0.09, [(220 * p, 1, 1), (331 * p, 0.8, 1)], 0.03, s)[::-1]
    x = layer(
        d,
        (back, -5),
        (ringing(d, [(110 * p, 1, 2), (233 * p, 0.8, 1.2), (466.5 * p, 0.6, 1), (931 * p, 0.4, 0.6), (1398 * p, 0.3, 0.4)], 0.13, s, 0.2), 0, 0.085),
        (zap(d, 1900 * p, 105 * p, 0.04, s, 0.05, 4) * decay(d, 0.1), -4, 0.085),
        (thump(150, 38, d, 0.16), 2, 0.085),
        (crackle(d, s, 200, 3000, 12000) * decay(d, 0.15), -14, 0.09),
    )
    return room(finish(x), 1.4, 6000, s, -11)[:n(1.2)]


@sound('siege', 2)
def siege(s):
    d = 4.0
    x = layer(
        d,
        (tone(curve([(0, 50), (0.5, 420)], 0.5), 'saw') * np.linspace(0.15, 1, n(0.5)) ** 2, -9),
        (cut(SEA + 'cannon_fire_1.ogg', 3.4, 1.2, 0.62), 2, 0.5),
        (cut('oga/chunky-explosion/Chunky_Explosion.mp3', 3.0, 0.8, 0.7), 0, 0.5),
        (zap(2.0, 900, 34, 0.16, s, 0.6, 2.2) * decay(2.0, 0.5), 0, 0.5),
        (thump(90, 24, 3.0, 0.7, 2.2), 4, 0.5),
        (cut(GONG + 'gong_hit_ff.wav', 3.2, 1.1, 0.45), -9, 0.52),
        (crackle(2.4, s, 220, 600, 6000, 0.004) * decay(2.4, 0.6), -10, 0.55),
    )
    return room(finish(x, 3), 2.4, 2600, s, -12)[:n(4.4)]


# ------------------------------------------------------------------ missiles


def launch(s, weight, seconds, hiss, clunk=1.0):
    """Clamp, motor, and away."""
    r = rng(s)
    p = r.uniform(0.95, 1.05) / weight ** 0.5
    burn = times(seconds)
    shape = np.minimum(1, burn / 0.03) * np.exp(-burn / (seconds * 0.42))
    roar = cut('oga/rocket-engine/rocket_engine.001.wav', seconds, None, 1.7 * p, r.uniform(0, 1.5))
    return layer(
        seconds + 0.12,
        (cut(SFX + f'slam_0{1 + s % 6}.ogg', 0.35, 0.08, 0.9 * p), -5 + 2 * clunk),
        (cut(MET + 'thud3.wav', 0.3, 0.07, 0.8 * p), -8),
        (cut(BANG + f'fw_0{1 + (s * 2) % 5}.ogg', 0.7, 0.16, 0.8 * p), -1, 0.07),
        (thump(130 * p, 38, 0.8, 0.13 * weight, 2.0), 1, 0.07),
        (roar * shape, 2, 0.08),
        (sweep(noise(seconds, s, -1.5), curve([(0, hiss), (seconds * 0.35, hiss * 0.42), (seconds, 260)], seconds), 0.9) * shape, -2, 0.08),
        (bp(drive(noise(seconds, s + 5, -3) * 3, 3), 180, 1600) * shape, -8, 0.08),
    )


@sound('launch-seeker', 3)
def launch_seeker(s):
    return room(finish(launch(s, 1.0, 1.7, 6500)), 1.0, 4500, s, -16)[:n(1.9)]


@sound('launch-hornet', 4)
def launch_hornet(s):
    x = launch(s, 0.6, 0.9, 9500, 0)
    x += layer(len(x) / RATE, (tone(curve([(0, 900), (0.12, 2100), (0.9, 700)], 0.9), 'saw') * decay(0.9, 0.25, 0.02), -19, 0.08))
    return room(finish(x), 0.7, 7000, s, -17)[:n(1.1)]


@sound('launch-rocket', 4)
def launch_rocket(s):
    x = launch(s, 0.85, 0.85, 7500, 1.5)
    x += layer(len(x) / RATE, (cut(BANG + f'cannon_0{1 + s % 5}.ogg', 0.6, 0.12, 0.95), 0, 0.04))
    return room(finish(drive(unit(x), 1.6)), 0.7, 5000, s, -17)[:n(1.1)]


@sound('launch-emp', 2)
def launch_emp(s):
    charge = 0.42
    x = layer(
        2.3,
        (tone(curve([(0, 160), (charge, 1500)], charge)) * np.linspace(0, 1, n(charge)) ** 2, -8),
        (crackle(charge, s, 260, 1500, 9000) * np.linspace(0, 1, n(charge)), -10),
        (launch(s, 1.1, 1.6, 5000), 0, charge),
        (crackle(1.5, s + 3, 180, 1500, 9000) * decay(1.5, 0.4), -12, charge),
    )
    return room(finish(x), 1.0, 5000, s, -15)[:n(2.3)]


@sound('launch-torpedo', 2)
def launch_torpedo(s):
    x = layer(
        3.4,
        (cut(SFX + 'slam_07.ogg', 0.7, 0.2, 0.45), 0),
        (cut(IDIO + 'Brake Drum/BrakeDrum1_Hammer_v3_rr1_Mid.wav', 0.9, 0.2, 0.35), -8, 0.03),
        (whoosh(0.4, s, 200, 1400, 0.6), -12, 0.15),
        (launch(s, 2.6, 2.7, 3200), 1, 0.42),
        (cut(SEA + 'cannon_fire_1.ogg', 2.2, 0.6, 0.8), 1, 0.48),
        (thump(85, 26, 2.0, 0.45, 2.2), 3, 0.48),
    )
    return room(finish(x, 3.5), 1.8, 2800, s, -14)[:n(3.5)]


@sound('blast-missile', 4)
def blast_missile(s):
    p = rng(s).uniform(0.93, 1.08)
    d = 1.7
    x = layer(
        d,
        (cut(BANG + f'cannon_0{1 + s % 5}.ogg', 0.8, 0.2, 0.75 * p), 0),
        (cut(SEA + 'cannon_hit_1.ogg', 1.6, 0.4, 1.25 * p), 0),
        (fireball(d, s, 0.28), -2),
        (thump(120 * p, 34, d, 0.22, 2.2), 3),
        (debris(d, s, 7), -14, 0.12),
    )
    return room(finish(x), 1.2, 3800, s, -15)[:n(1.9)]


@sound('blast-torpedo', 2)
def blast_torpedo(s):
    d = 3.8
    x = layer(
        d,
        (cut('oga/chunky-explosion/Chunky_Explosion.mp3', 3.6, 1.0, 0.8), 2),
        (cut(SEA + 'cannon_hit_ship_short.ogg', 3.2, 0.9, 0.75), 2),
        (fireball(d, s, 0.7, 900, 7000), -1),
        (thump(80, 23, 3.0, 0.6, 2.4), 5),
        (cut(GONG + 'gong_hit_fff.wav', 3.5, 0.9, 0.55), -9, 0.02),
        (debris(d, s, 16, True), -12, 0.25),
        (thump(60, 20, 2.0, 0.5, 2), 0, 0.55),
    )
    return room(finish(x, 3), 2.6, 2600, s, -12)[:n(4.2)]


@sound('blast-emp', 2)
def blast_emp(s):
    d = 2.6
    t = times(d)
    x = layer(
        d,
        (thump(260, 30, d, 0.35, 2.4), 3),
        (zap(d, 4200, 60, 0.25, s, 0.8, 3) * decay(d, 0.5), 0),
        (crackle(d, s, 420, 900, 12000, 0.002) * decay(d, 0.7), -2),
        (cut(ELEC + 'hit.wav', 2.0, 0.7, 0.7), -3),
        (np.sign(tone(np.interp(t, np.linspace(0, d, 40), rng(s).uniform(200, 2400, 40)))) * decay(d, 0.6) * (rng(s + 1).random(40)[np.minimum(39, (t / d * 40).astype(int))] > 0.45), -20),
    )
    return room(finish(x), 1.6, 6000, s, -13)[:n(2.9)]


@sound('decoy', 3)
def decoy(s):
    d = 1.1
    return room(finish(layer(
        d,
        (cut(SFX + f'slam_0{4 + s % 3}.ogg', 0.2, 0.05, 1.3), -6),
        (cut(BANG + f'fw_0{1 + s % 5}.ogg', 1.0, 0.25, 1.2), 0, 0.03),
        (sweep(noise(d, s), curve([(0, 9000), (0.3, 4200), (d, 1200)], d), 1.2, 'band') * decay(d, 0.3), -4, 0.03),
        (thump(190, 70, 0.4, 0.07), -2, 0.03),
    )), 0.7, 7000, s, -17)[:n(1.2)]


@sound('missile-pass', 3)
def missile_pass(s):
    d = 1.3
    t = times(d)
    fall = 1.25 - 0.45 / (1 + np.exp(-(t - 0.5) * 22))
    swell = np.exp(-((t - 0.5) / 0.17) ** 2)
    roar = load('oga/rocket-engine/rocket_engine.001.wav')
    at = np.cumsum(fall * 2.2)
    x = np.interp(at, np.arange(len(roar)), roar) * swell
    x = layer(d, (unit(x), 2), (whoosh(d, s, 300, 4200, 0.385), 0), (tone(700 * fall, 'saw') * swell, -17), (thump(90, 40, 0.5, 0.12), -4, 0.46))
    left = np.clip(1.2 - t / 0.5 * 0.6, 0.15, 1)
    x = finish(x)
    pan = np.stack([left, left[::-1]], axis=1)
    return x[:, None] * (pan if s % 2 else pan[:, ::-1])


@sound('near-miss', 5)
def near_miss(s):
    p = rng(s).uniform(0.85, 1.2)
    d = 0.4
    t = times(d)
    hz = 300 * p + 1500 * p / (1 + np.exp((t - 0.09) * 60))
    x = layer(d, (whoosh(d, s, 500, 6500 * p, 0.25), 0), (tone(hz, 'saw') * np.exp(-((t - 0.09) / 0.05) ** 2), -8), (thump(200, 80, 0.2, 0.04), -8, 0.08), (crackle(d, s, 200) * decay(d, 0.09), -14))
    return finish(x)


# ------------------------------------------------------------ shields and hull


SHELL = [(233, 1.0, 1.6), (349, 0.7, 1.3), (523, 0.65, 1.0), (831, 0.45, 0.7), (1244, 0.3, 0.5), (1976, 0.16, 0.35)]


@sound('shield-hit', 7)
def shield_hit(s):
    p = 2 ** (rng(s).uniform(-3, 3) / 12)
    d = 0.7
    x = layer(
        d,
        (ringing(d, [(f * p, g, k) for f, g, k in SHELL], 0.13, s, 0.35), 0),
        (zap(d, 1700 * p, 240 * p, 0.03, s, 0.35, 3) * decay(d, 0.06), -3),
        (crackle(d, s, 380, 1800, 11000) * decay(d, 0.09), -8),
        (thump(150 * p, 58, d, 0.08), 0),
        (lp(cut(BANG + 'bang_03.ogg', 0.3, 0.07, 0.9), 600), -5),
    )
    return room(finish(x), 0.9, 7000, s, -14)[:n(0.9)]


@sound('shield-hit-heavy', 3)
def shield_hit_heavy(s):
    p = 2 ** (rng(s).uniform(-7, -4) / 12)
    d = 1.4
    x = layer(
        d,
        (ringing(d, [(f * p, g, k) for f, g, k in SHELL], 0.3, s, 0.25), 0),
        (cut(ELEC + 'shieldhit.wav', 1.3, 0.4, 0.9), 0),
        (zap(d, 1300 * p, 120 * p, 0.07, s, 0.5, 3) * decay(d, 0.16), -2),
        (crackle(d, s, 300, 1200, 9000, 0.002) * decay(d, 0.25), -7),
        (thump(110, 34, d, 0.2, 2), 3),
        (cut(BANG + 'cannon_02.ogg', 0.8, 0.15, 0.6), -4),
    )
    return room(finish(x), 1.3, 5000, s, -13)[:n(1.6)]


@sound('shield-break', 2)
def shield_break(s):
    d = 2.2
    r = rng(s)
    glass = sum(layer(d, (ringing(1.2, [(r.uniform(900, 5200), 1, 1), (r.uniform(2000, 8000), 0.5, 0.6)], r.uniform(0.05, 0.22), s + i), -r.uniform(4, 14), r.beta(1, 3) * 0.7)) for i in range(26))
    x = layer(
        d,
        (glass, -3),
        (cut(SFX + 'glass_04.ogg', 0.9, 0.3, 0.55), -6),
        (ringing(d, [(f * 0.75, g, k) for f, g, k in SHELL], 0.5, s, 1.5), 0),
        (zap(d, 2600, 48, 0.3, s, 0.7, 3) * decay(d, 0.42), 0),
        (crackle(d, s, 420, 1500, 12000) * decay(d, 0.5), -5),
        (thump(180, 28, d, 0.32, 2.2), 4),
        (cut(BANG + 'cannon_02.ogg', 1.2, 0.3, 0.6), -1),
    )
    return room(finish(x), 1.6, 7000, s, -13)[:n(2.4)]


@sound('shield-up', 1)
def shield_up(s):
    d = 1.9
    t = times(d)
    grow = np.minimum(1, t / 1.1) ** 2 * np.exp(-np.maximum(0, t - 1.1) / 0.25)
    x = layer(
        d,
        (sum(tone(f * (0.5 + 0.5 * np.minimum(1, t / 1.1)), 'sine', i * 0.3) * g for i, (f, g, k) in enumerate(SHELL)) * grow / 3, 0),
        (cut(ELEC + 'powerup.wav', 1.9, None, 0.9) * grow, -3),
        (sweep(noise(d, s), 300 + 5000 * np.minimum(1, t / 1.1) ** 2, 4, 'band') * grow, -6),
        (ringing(0.8, [(466, 1, 1), (698, 0.7, 1), (1397, 0.4, 0.6)], 0.2, s), -6, 1.1),
        (thump(110, 55, 0.5, 0.12), -3, 1.1),
    )
    return room(finish(x), 1.2, 8000, s, -13)[:n(2.3)]


@sound('hull-hit', 7)
def hull_hit(s):
    r = rng(s)
    p = r.uniform(0.8, 1.1)
    d = 0.6
    x = layer(
        d,
        (cut(MET + ('thud2.wav', 'thud3.wav')[s % 2], 0.4, 0.1, 0.62 * p), 0),
        (cut(SFX + f'metal_{(1, 5, 6, 7, 8, 9, 10)[s % 7]:02d}.ogg', 0.5, 0.1, 0.55 * p), -5),
        (hp(cut(BANG + f'shot_0{1 + s % 3}.ogg', 0.12, 0.025, 1.2), 700), -3),
        (thump(165 * p, 48, d, 0.09, 2.4), 2),
        (crackle(d, s, 240, 2500, 12000) * decay(d, 0.12), -10, 0.01),
        (ringing(d, [(142 * p, 1, 1.4), (227 * p, 0.8, 1), (391 * p, 0.4, 0.7)], 0.13, s), -6),
    )
    return room(finish(drive(unit(x), 1.5)), 0.6, 3600, s, -15)[:n(0.75)]


@sound('hull-hit-heavy', 3)
def hull_hit_heavy(s):
    r = rng(s)
    d = 1.6
    x = layer(
        d,
        (cut(SEA + 'cannon_hit_cannon_1.ogg', 1.5, 0.35, 0.8), 1),
        (cut(IDIO + 'Brake Drum/BrakeDrum1_Hammer_v3_rr1_Mid.wav', 1.2, 0.22, 0.38), -4),
        (thump(110, 30, d, 0.24, 2.4), 3),
        (fireball(0.8, s, 0.12), -5),
        (debris(d, s, 6), -9, 0.08),
        (groan(1.2, s, 1.6), -14, 0.2),
    )
    return room(finish(x), 1.1, 3000, s, -14)[:n(1.8)]


@sound('pierce', 3)
def pierce(s):
    """Armour going through: a dull crack, a tear, and air."""
    d = 1.3
    x = layer(
        d,
        (cut(BANG + f'bang_0{1 + s}.ogg', 0.4, 0.05, 1.3), 0),
        (cut(IDIO + f'Anvil/Anvil_Hit{1 + s % 3}_v3_rr1_Mid.wav', 0.8, 0.1, 0.42), -5),
        (thump(190, 42, d, 0.13, 2.6), 2),
        (sweep(noise(d, s), curve([(0, 7500), (0.2, 3000), (d, 1500)], d), 2, 'band') * decay(d, 0.4, 0.03), -10, 0.05),
        (cut(SFX + 'metal_04.ogg', 0.9, 0.3, 0.7), -9, 0.04),
    )
    return room(finish(x), 0.8, 5000, s, -15)[:n(1.4)]


@sound('ricochet', 4)
def ricochet(s):
    p = rng(s).uniform(0.7, 1.25)
    d = 0.6
    x = layer(d, (cut(SFX + f'hit_0{1 + s % 4}.ogg', 0.3, 0.08, 0.7 * p), 0), (cut(BANG + 'shot_01.ogg', 0.2, 0.03, p), -4), (thump(150 * p, 60, 0.4, 0.06), -2), (debris(d, s, 5), -12, 0.05), (crackle(d, s, 200) * decay(d, 0.1), -12))
    return finish(x)


@sound('collision', 3)
def collision(s):
    d = 2.0
    x = layer(
        d,
        (cut(SEA + 'ship_ram_ship_1.ogg', 1.9, 0.5, 1.1, 0.1 * s), 2),
        (cut(SFX + 'slam_07.ogg', 0.7, 0.2, 0.5), 0),
        (cut(IDIO + 'Brake Drum/BrakeDrum2_Hammer1_v2_rr1_Mid.wav', 1.2, 0.2, 0.33), -4),
        (thump(120, 30, d, 0.22, 2.6), 4),
        (groan(1.5, s + 3, 1.8), -9, 0.15),
        (debris(d, s, 9), -9, 0.1),
    )
    return room(finish(x), 1.0, 3200, s, -15)[:n(2.1)]


@sound('scrape', 3)
def scrape(s):
    d = 0.9
    return finish(layer(d, (groan(d, s, 2.6), 0), (cut(SFX + f'metal_{(4, 12, 5)[s % 3]:02d}.ogg', 0.9, 0.3, 0.6), -3), (noise(d, s, -3) * decay(d, 0.25, 0.05), -8), (thump(120, 60, 0.4, 0.08), -3)))


@sound('engine-cough', 4)
def engine_cough(s):
    r = rng(s)
    d = 0.9
    x = np.zeros(n(d))
    at = 0.0
    while at < 0.5:
        x += layer(d, (cut(BANG + f'bang_0{1 + r.integers(9)}.ogg', 0.3, 0.04, r.uniform(0.45, 0.8)), -r.uniform(0, 8), at), (thump(r.uniform(90, 160), 45, 0.3, 0.05, 2.4), -r.uniform(0, 5), at))
        at += r.uniform(0.05, 0.16)
    return finish(layer(d, (x, 0), (cut(IDIO + 'Ratchet/Ratchet1_Crank_rr1_Mid.wav', 0.8, 0.3, 0.6), -12), (cut(SFX + 'metal_05.ogg', 0.5, 0.15, 0.6), -9, r.uniform(0.1, 0.4))))


@sound('creak', 4, '80k')
def creak(s):
    """The frame taking the strain of a hard turn."""
    d = 1.4
    return finish(layer(d, (groan(d, s, 1.1), 0), (cut('oga/mechanical-sounds/squeakyclick1.wav' if s % 2 else 'oga/mechanical-sounds/rattle1.wav', 0.6, 0.2, 0.5), -10, 0.3)), 2)


# ---------------------------------------------------------------- explosions


def boom(s, size, seconds, metal=0.0):
    """One blast. `size` 1 is a fighter; larger is lower, slower and longer."""
    r = rng(s)
    p = r.uniform(0.94, 1.06) / size ** 0.42
    big = ('cannon_hit_1.ogg', 'cannon_hit_ship_short.ogg', 'cannon_hit_wall_1.ogg')[s % 3]
    return layer(
        seconds,
        (cut(BANG + f'cannon_0{1 + s % 5}.ogg', min(1.2, seconds), 0.2 * size ** 0.5, 0.8 * p), 0),
        (cut(SEA + big, min(4, seconds), 0.55 * size ** 0.6, 1.05 * p), 2),
        (cut('oga/chunky-explosion/Chunky_Explosion.mp3', min(4.5, seconds), 0.6 * size ** 0.6, 1.1 * p), 0, 0.01),
        (fireball(seconds, s, 0.36 * size ** 0.6, 1500 / size ** 0.5, 9000), -3),
        (thump(125 * p, 34 * p ** 0.6, seconds, 0.26 * size ** 0.5, 2.4), 3),
        (debris(seconds, s, int(8 + 5 * size), size > 2), -11 + metal, 0.15),
    )


@sound('explosion-fighter', 5)
def explosion_fighter(s):
    d = 2.2
    x = layer(d, (boom(s, 1.0, d), 0), (hp(cut(BANG + f'shot_0{1 + s % 3}.ogg', 0.2, 0.03), 800), 0), (boom(s + 20, 0.6, 1.4), -6, rng(s).uniform(0.12, 0.24)))
    return room(finish(x), 1.5, 4200, s, -14)[:n(2.5)]


@sound('explosion-heavy', 3)
def explosion_heavy(s):
    d = 3.0
    x = layer(d, (boom(s, 1.7, d), 0), (boom(s + 20, 0.9, 1.8), -4, 0.2), (boom(s + 40, 0.7, 1.6), -7, 0.42), (cut(GONG + 'gong_hit_ff.wav', 2.4, 0.5, 0.7), -14, 0.02))
    return room(finish(x), 1.9, 3600, s, -13)[:n(3.2)]


@sound('explosion-bomber', 3)
def explosion_bomber(s):
    """The bay goes a moment after the ship does."""
    d = 3.8
    x = layer(d, (boom(s, 1.4, 2.0), -3), (boom(s + 20, 2.8, 3.3), 2, 0.34), (cut(BANG + 'fw_04.ogg', 2.2, 0.8, 0.6), -7, 0.5), (boom(s + 40, 0.8, 1.6), -6, 0.75))
    return room(finish(x, 3.5), 2.2, 3200, s, -13)[:n(4.0)]


@sound('explosion-gunship', 2)
def explosion_gunship(s):
    d = 4.2
    x = layer(d, (boom(s, 1.6, 2.4), -2), (boom(s + 20, 1.6, 2.4), -2, 0.28), (groan(1.6, s, 1.3), -11, 0.4), (boom(s + 40, 3.4, 3.4), 2, 0.7), (debris(3, s + 7, 16, True), -9, 1.0))
    return room(finish(x, 3.5), 2.4, 3000, s, -13)[:n(4.5)]


def wreck(s, seconds, blasts, last_at, size, tear):
    """A large ship: blasts walking along the hull, the frame going, then everything at once."""
    r = rng(s)
    parts = []
    for i in range(blasts):
        at = last_at * (i + r.uniform(0.1, 0.8)) / blasts if i else 0.0
        parts.append((boom(s + i * 7, r.uniform(1.2, 2.6), 2.8), -8 + 5 * at / last_at + r.uniform(-2, 1), at))
    for i in range(tear):
        at = last_at * (0.2 + 0.7 * i / max(1, tear))
        parts.append((groan(3.0, s + i * 5, 0.75), -8, at))
    rise = min(1.6, last_at * 0.6)
    t = times(rise)
    parts += [
        # Power with nowhere to go
        (drive(tone(curve([(0, 45), (rise, 380)], rise), 'saw') * (t / rise) ** 2.5, 2), -10, last_at - rise),
        (crackle(rise, s, 260, 800, 9000, 0.003) * (t / rise) ** 2, -7, last_at - rise),
        (cut('oga/overloading-sound/overloading.wav', rise, None, 0.6) * (t / rise) ** 2, -14, last_at - rise),
        # The end of it
        (hp(cut(BANG + 'shot_01.ogg', 0.3, 0.05, 0.8), 500), 2, last_at),
        (boom(s + 90, size, seconds - last_at), 5, last_at),
        (cut(SEA + 'cannon_fire_1.ogg', 3.4, 1.4, 0.55), 5, last_at),
        (cut('oga/muffled-distant-explosion/NenadSimic_-_Muffled_Distant_Explosion.wav', 4.5, 1.8, 0.7), 4, last_at + 0.12),
        (thump(70, 20, min(5, seconds - last_at), 0.5 * size ** 0.4, 2.6), 7, last_at),
        (cut(GONG + 'gong_hit_fff.wav', 4.5, 1.6, 0.4), -6, last_at + 0.03),
        (fireball(seconds - last_at, s + 91, 0.7 * size ** 0.5, 500, 6500), 1, last_at),
        (debris(seconds - last_at, s + 92, int(14 + 4 * size), True), -8, last_at + 0.5),
    ]
    return layer(seconds, *parts)


def spread(x, s, tail, wet=-11):
    """Capital ships fill the whole stage."""
    return room(finish(x, 3, -13), tail, 2400, s, wet, 1.3)


@sound('explosion-corvette', 2)
def explosion_corvette(s):
    return fade(spread(wreck(s, 5.0, 3, 1.3, 3.2, 1), s, 2.6)[:n(5.6)], 0, 1.2)


@sound('explosion-frigate', 2)
def explosion_frigate(s):
    return fade(spread(wreck(s, 6.4, 5, 2.2, 4.5, 2), s, 3.0)[:n(7.0)], 0, 1.6)


@sound('explosion-cruiser', 1)
def explosion_cruiser(s):
    return fade(spread(wreck(s, 9.0, 8, 3.6, 6.5, 3), s, 3.8)[:n(10)], 0, 2.4)


@sound('explosion-battleship', 1)
def explosion_battleship(s):
    d = 14.0
    x = layer(
        d,
        (wreck(s, 13.0, 12, 5.6, 9.0, 5), 0),
        (cut(SEA + 'ship_destroyed_1.ogg', 13, None, 0.8), -5, 0.4),
        # The core follows the hull
        (boom(s + 200, 8.0, 5.0), 3, 6.9),
        (thump(52, 18, 4.5, 1.3, 2.6), 6, 6.9),
        (sum(tone(np.full(n(5.5), f)) * g for f, g in ((41, 1), (61.7, 0.7), (92.5, 0.35))) * decay(5.5, 2.0, 0.3), -4, 7.0),
    )
    return fade(spread(x, s, 5.0, -10)[:n(16)], 0, 4)


@sound('explosion-part', 3)
def explosion_part(s):
    d = 2.6
    x = layer(d, (boom(s, 1.5, d), 0), (cut(IDIO + 'Brake Drum/BrakeDrum1_Susp_v3_rr1_Mid.wav', 1.5, 0.35, 0.45), -7, 0.05), (crackle(1.4, s, 260, 1200, 9000) * decay(1.4, 0.4), -9, 0.1), (tone(curve([(0, 520), (1.6, 40)], 1.6), 'saw') * decay(1.6, 0.6), -17, 0.1))
    return room(finish(x), 1.6, 3600, s, -14)[:n(2.8)]


@sound('explosion-secondary', 4)
def explosion_secondary(s):
    return finish(lp(boom(s, 1.3, 1.6), 2600), seconds=1.6)


# --------------------------------------------------------------- the cockpit


def bleep(seconds, notes, shape='sine', gap=0.0, tau=0.08):
    """Avionics: soft-edged tones with a little of the speaker they come out of."""
    x = np.zeros(n(seconds))
    for hz, at, length in notes:
        t = times(length)
        e = np.minimum(1, t / 0.004) * np.minimum(1, (length - t) / 0.012)
        x += layer(seconds, ((tone(np.full(n(length), hz), shape) * 0.8 + 0.25 * tone(np.full(n(length), hz * 2.0))) * e, 0, at))
    return room(bp(drive(unit(x), 1.4), 260, 6500, 1), 0.25, 4500, 3, -20)[:n(seconds)]


@sound('lock-step', 1, '80k')
def lock_step(s):
    return bleep(0.09, [(1180, 0, 0.055)])


@sound('locked', 1, '80k')
def locked(s):
    return bleep(0.5, [(1180, 0, 0.07), (1770, 0.085, 0.07), (1770, 0.17, 0.2)])


@sound('target', 2, '80k')
def target(s):
    click = cut(SFX + 'switch_01.ogg', 0.15, 0.03, 1.2)
    x = bleep(0.26, [(740, 0.0, 0.05), (988, 0.06, 0.09)] if s % 2 == 0 else [(740, 0.0, 0.05), (1109, 0.06, 0.09)])
    x[:len(click)] += click[:, None] * 0.35
    return unit(x)


@sound('missile-warning', 1, '80k')
def missile_warning(s):
    return bleep(0.36, [(1480, 0, 0.075), (1110, 0.09, 0.075), (1480, 0.18, 0.075), (1110, 0.27, 0.075)], 'square')


@sound('alarm-hull', 1, '80k')
def alarm_hull(s):
    d = 0.7
    x = tone(curve([(0, 520), (0.32, 780), (0.33, 520), (d, 780)], d), 'square') * np.minimum(1, times(d) / 0.01)
    return room(fade(bp(unit(x), 300, 3200, 1), 0.01, 0.06), 0.3, 3000, 3, -18)[:n(0.75)]


@sound('alarm-shield', 1, '80k')
def alarm_shield(s):
    return bleep(0.42, [(622, 0, 0.12), (466, 0.17, 0.2)])


@sound('collision-warning', 1, '80k')
def collision_warning(s):
    return bleep(0.4, [(880, 0, 0.09), (880, 0.13, 0.09), (880, 0.26, 0.09)], 'square')


@sound('radar', 1, '80k')
def radar(s):
    x = bleep(0.5, [(1318, 0, 0.05)])
    return room(x, 0.8, 5000, 5, -9)[:n(0.9)]


@sound('contact', 1, '80k')
def contact(s):
    return room(bleep(0.5, [(659, 0, 0.08), (659, 0.11, 0.08), (988, 0.22, 0.18)]), 0.7, 5000, 5, -13)[:n(0.9)]


@sound('weapon-select', 3, '80k')
def weapon_select(s):
    return finish(layer(0.45, (cut(SFX + f'slam_0{4 + s % 3}.ogg', 0.3, 0.05, 1.25), 0), (cut(SFX + 'switch_02.ogg', 0.4, 0.1, 1.1), -2, 0.05), (bleep(0.2, [(880, 0, 0.04)])[:, 0], -11, 0.12), (thump(140, 70, 0.2, 0.04), -4)))


@sound('dry', 3, '80k')
def dry(s):
    return finish(layer(0.3, (cut(SFX + 'switch_01.ogg', 0.2, 0.04, 0.8 + 0.1 * s), 0), (tone(curve([(0, 300), (0.2, 90)], 0.22), 'saw') * decay(0.22, 0.05), -9), (thump(120, 60, 0.2, 0.04), -4)))


@sound('refused', 1, '80k')
def refused(s):
    return bleep(0.3, [(233, 0, 0.09), (196, 0.12, 0.13)], 'square')


@sound('hit-confirm', 4, '80k')
def hit_confirm(s):
    """Tells the pilot a shot landed, without being a bell."""
    p = (1, 1.06, 0.94, 1.12)[s % 4]
    return finish(layer(0.12, (thump(420 * p, 210, 0.1, 0.018, 1.5), 0), (hp(cut(SFX + 'switch_01.ogg', 0.05, 0.008, 1.5), 1500), -7)))


@sound('kill-confirm', 1, '80k')
def kill_confirm(s):
    return room(finish(layer(0.6, (thump(190, 62, 0.5, 0.09), 0), (ringing(0.6, [(523, 1, 1), (784, 0.7, 1), (1046, 0.4, 0.7)], 0.12, s), -5, 0.02))), 0.6, 6000, s, -14)[:n(0.8)]


@sound('boost', 3)
def boost(s):
    """The afterburner lighting: a gulp, a crack and a wall of flame."""
    d = 1.9
    t = times(d)
    roar = cut('oga/rocket-engine/rocket_engine.001.wav', d, None, 1.35, s * 0.6)
    x = layer(
        d,
        (whoosh(0.16, s, 300, 2600, 0.8), -7),
        (cut(BANG + f'cannon_0{1 + s % 5}.ogg', 0.9, 0.2, 0.6), 0, 0.12),
        (cut(SEA + 'cannon_fire_1.ogg', 1.7, 0.5, 0.95), 1, 0.12),
        (thump(110, 32, d, 0.3, 2.4), 3, 0.12),
        (roar * np.exp(-t / 0.7), 2, 0.13),
        (sweep(noise(d, s, -2), curve([(0, 900), (0.12, 5200), (0.6, 1900), (d, 500)], d), 0.9) * np.exp(-t / 0.55), 0, 0.1),
    )
    return room(finish(x), 1.1, 3600, s, -15)[:n(2.1)]


@sound('boost-end', 2)
def boost_end(s):
    d = 1.3
    x = layer(d, (thump(90, 40, 0.6, 0.12), 0), (cut(BANG + f'bang_0{2 + s}.ogg', 0.3, 0.05, 0.55), -5), (sweep(noise(d, s, -2), curve([(0, 3200), (0.4, 700), (d, 150)], d), 1.0) * decay(d, 0.35, 0.01), 0), (cut(BANG + f'bang_0{4 + s}.ogg', 0.3, 0.05, 0.5), -9, 0.16))
    return finish(x)


@sound('surge', 3)
def surge(s):
    """Throttle opened hard: the turbines bite."""
    d = 1.5
    t = times(d)
    e = np.minimum(1, t / 0.18) * np.exp(-np.maximum(0, t - 0.18) / 0.4)
    x = layer(d, (cut('oga/rocket-engine/rocket_engine.001.wav', d, None, 1.1, s) * e, 3), (sweep(noise(d, s, -2.5), curve([(0, 240), (0.25, 1700), (d, 300)], d), 1.2) * e, 0), (tone(curve([(0, 85), (0.4, 190), (d, 140)], d), 'saw') * e, -12), (thump(80, 38, 0.8, 0.2), -2, 0.04))
    return finish(x)


@sound('dock', 1)
def dock(s):
    d = 3.0
    x = layer(
        d,
        (cut('oga/machine-shutting-down/MachinePowerOff.ogg', 2.2, None, 0.7), -9),
        (cut(SFX + 'slam_07.ogg', 0.7, 0.2, 0.45), 0, 0.15), (thump(90, 34, 1.0, 0.2), 1, 0.15),
        (cut(IDIO + 'Ratchet/Ratchet1_Slow_rr1_Mid.wav', 1.0, None, 0.55), -8, 0.55),
        (cut(SFX + 'slam_01.ogg', 0.6, 0.15, 0.5), -2, 1.55), (thump(100, 42, 0.8, 0.14), -2, 1.55),
        (whoosh(1.2, s, 400, 3000, 0.25), -9, 1.65),
    )
    return room(finish(x, 3), 1.8, 3000, s, -11)[:n(3.4)]


@sound('launch-deck', 1)
def launch_deck(s):
    """Clamps, catapult, stars."""
    d = 3.6
    x = layer(
        d,
        (cut(SFX + 'slam_01.ogg', 0.6, 0.15, 0.55), -2), (cut(SFX + 'slam_03.ogg', 0.6, 0.15, 0.5), -3, 0.22),
        (tone(curve([(0, 60), (0.7, 240)], 0.7), 'saw') * np.linspace(0, 1, n(0.7)) ** 2, -13, 0.3),
        (boost(1)[:, 0], 0, 0.9), (cut(SEA + 'cannon_fire_1.ogg', 2.4, 0.7, 0.8), 1, 1.0),
        (whoosh(1.8, s, 200, 2600, 0.3), -5, 1.0),
    )
    return room(finish(x, 3), 1.8, 3400, s, -12)[:n(4.0)]


@sound('rearm', 1)
def rearm(s):
    d = 2.2
    x = layer(d, (cut(IDIO + 'Ratchet/Ratchet2_Crank_v1_rr1_Mid.wav', 0.9, None, 0.8), -8), (cut(SFX + 'slam_04.ogg', 0.4, 0.09, 0.7), -1, 0.5), (cut(SFX + 'slam_05.ogg', 0.4, 0.09, 0.65), -1, 0.8), (cut(SFX + 'slam_07.ogg', 0.6, 0.15, 0.55), 1, 1.15), (thump(100, 44, 0.6, 0.12), 0, 1.15), (bleep(0.5, [(784, 0, 0.09), (1175, 0.11, 0.2)])[:, 0], -7, 1.5))
    return room(finish(x, 3), 0.9, 4000, s, -14)[:n(2.4)]


@sound('jump-in', 3)
def jump_in(s):
    d = 2.2
    lead = 0.7
    x = layer(
        d,
        (whoosh(lead * 1.4, s, 80, 3000, 0.68), -4),
        (ringing(lead, [(98, 1, 3), (147, 0.8, 2), (392, 0.3, 1)], 0.2, s)[::-1], -4),
        (boom(s, 1.8, 1.5), 1, lead), (thump(95, 26, 1.4, 0.35, 2.2), 4, lead),
        (crackle(1.2, s, 200, 1500, 9000) * decay(1.2, 0.3), -9, lead),
        (ringing(1.4, [(196, 1, 1), (294, 0.7, 1), (589, 0.3, 0.7)], 0.35, s, 0.8), -7, lead),
    )
    return room(finish(x), 1.9, 4500, s, -11)[:n(2.9)]


@sound('jump-out', 2)
def jump_out(s):
    d = 2.2
    t = times(1.1)
    x = layer(d, (tone(curve([(0, 55), (1.0, 640), (1.1, 900)], 1.1), 'saw') * (t / 1.1) ** 2, -10), (whoosh(1.4, s, 150, 5200, 0.75), 0), (thump(140, 28, 1.1, 0.3, 2.2), 3, 1.02), (boom(s, 1.2, 1.1), -3, 1.02))
    return room(finish(x), 1.9, 4500, s, -11)[:n(2.9)]


@sound('disrupted', 3)
def disrupted(s):
    r = rng(s)
    d = 1.3
    t = times(d)
    step = np.minimum(25, (t / d * 26).astype(int))
    x = layer(
        d,
        (hp(cut(ELEC + 'snaploop.wav', d, 0.6, 0.9, r.uniform(0, 3)), 300), 0),
        (tone(r.uniform(90, 1400, 26)[step], 'square') * (r.random(26)[step] > 0.35) * decay(d, 0.5), -10),
        (tone(curve([(0, 420), (d, 38)], d), 'saw') * decay(d, 0.5), -5),
        (thump(130, 40, d, 0.2), 1),
    )
    return finish(x)


@sound('gate-pass', 2, '96k')
def gate_pass(s):
    d = 1.0
    x = layer(d, (whoosh(d, s, 200, 3800, 0.2), -2), (ringing(d, [(587, 1, 1), (880, 0.8, 1), (1174, 0.4, 0.6)], 0.2, s), -3, 0.08), (thump(130, 55, 0.5, 0.1), 0, 0.08))
    return room(finish(x), 0.9, 6000, s, -14)[:n(1.3)]


@sound('objective', 1, '96k')
def objective(s):
    chord = [(392, 0), (587.3, 0.09), (784, 0.18)]
    x = layer(1.4, *[(ringing(1.2, [(f, 1, 1), (2 * f, 0.4, 0.6), (3 * f, 0.15, 0.4)], 0.28, s), -3, at) for f, at in chord], (thump(110, 55, 0.5, 0.12), -4))
    return room(finish(x, 2), 1.2, 6000, s, -13)[:n(1.9)]


@sound('objective-failed', 1, '96k')
def objective_failed(s):
    chord = [(311, 0), (293.7, 0.16), (196, 0.32)]
    x = layer(1.6, *[(ringing(1.2, [(f, 1, 1), (2 * f, 0.3, 0.6)], 0.32, s), -3, at) for f, at in chord], (thump(90, 40, 0.8, 0.2), 0, 0.32))
    return room(finish(x, 2), 1.2, 3500, s, -13)[:n(2.0)]


# --------------------------------------------------------------------- radio


@sound('radio-open', 3, '80k')
def radio_open(s):
    d = 0.17
    return finish(layer(d, (bp(noise(d, s), 700, 3800) * decay(d, 0.045, 0.004), 0), (hp(cut(SFX + 'switch_01.ogg', 0.12, 0.02, 1.3), 600), -4), (bp(tone(np.full(n(d), 1480.0)), 600, 3000) * decay(d, 0.03), -14)))


@sound('radio-close', 3, '80k')
def radio_close(s):
    d = 0.26
    e = np.minimum(1, times(d) / 0.004) * (times(d) < 0.15 + 0.02 * s) + 0
    return finish(layer(d, (bp(noise(d, s + 10), 800, 4200) * lp(e, 200, 1), 0), (hp(cut(SFX + 'switch_01.ogg', 0.1, 0.015, 0.9), 600), -5, 0.16)))


@sound('radio-burst', 4, '80k')
def radio_burst(s):
    """Broken signal, for emergencies and enemies."""
    r = rng(s)
    d = 0.5
    t = times(d)
    gate = r.random(22)[np.minimum(21, (t / d * 22).astype(int))] > 0.4
    return finish(layer(d, (bp(noise(d, s), 500, 3600) * gate, 0), (bp(tone(r.uniform(300, 2200, 22)[np.minimum(21, (t / d * 22).astype(int))], 'square'), 400, 3000) * gate, -9)))


# ----------------------------------------------------------------- interface


@sound('click', 4, '80k')
def click(s):
    return finish(layer(0.14, (cut(SFX + 'switch_01.ogg', 0.12, 0.02, 0.95 + 0.06 * s), 0), (thump(260, 130, 0.1, 0.016), -3), (bleep(0.08, [(1200, 0, 0.02)])[:, 0], -16, 0.004)))


@sound('buy', 2, '96k')
def buy(s):
    d = 1.3
    x = layer(d, (cut(SFX + f'tools_0{1 + s}.ogg', 0.6, 0.2, 0.9), -3), (cut(SFX + f'slam_0{2 + s}.ogg', 0.6, 0.14, 0.7), 0, 0.28), (thump(120, 50, 0.6, 0.11), 0, 0.28), (cut(IDIO + 'Ratchet/Ratchet1_Crank_rr1_Mid.wav', 0.5, None, 1.1), -9, 0.5), (bleep(0.4, [(784, 0, 0.07), (1047, 0.08, 0.16)])[:, 0], -9, 0.75))
    return room(finish(x, 3), 1.4, 3500, s, -11)[:n(1.9)]


@sound('page', 2, '80k')
def page(s):
    return finish(layer(0.3, (whoosh(0.28, s, 400, 3600, 0.35), 0), (cut(SFX + 'switch_02.ogg', 0.25, 0.06, 1.2), -5, 0.06)))


@sound('medal', 1, '96k')
def medal(s):
    x = layer(1.8, (cut(IDIO + 'Anvil/Anvil_Hit1_v2_rr1_Mid.wav', 1.2, 0.25, 0.8), -5), (ringing(1.6, [(784, 1, 1), (1175, 0.7, 1), (1568, 0.5, 0.8)], 0.4, s), -3, 0.03), (thump(130, 55, 0.5, 0.1), 0))
    return room(finish(x, 2), 1.4, 7000, s, -12)[:n(2.2)]


# Share of energy wanted in 20-80, 80-250, 250-1000, 1000-4000 and 4000-16000 Hz
LIGHT, MEDIUM, HEAVY, CAPITAL = (10, 27, 33, 22, 8), (17, 31, 30, 17, 5), (24, 34, 26, 13, 3), (32, 34, 22, 10, 2)
TARGET = {
    **dict.fromkeys(('laser', 'laser-point', 'thorn', 'ion', 'launch-hornet', 'shield-hit', 'ricochet', 'decoy', 'near-miss'), LIGHT),
    **dict.fromkeys(('laser-heavy', 'scrap', 'plasma', 'particle', 'builder', 'launch-seeker', 'launch-rocket', 'launch-emp', 'blast-missile', 'blast-emp', 'hull-hit',
                     'pierce', 'shield-hit-heavy', 'shield-break', 'engine-cough', 'explosion-secondary', 'disrupted', 'boost-end', 'surge', 'rearm', 'collision', 'creak', 'jump-out'), MEDIUM),
    **dict.fromkeys(('laser-turret', 'launch-torpedo', 'hull-hit-heavy', 'boost', 'dock', 'launch-deck', 'jump-in', 'explosion-fighter', 'explosion-heavy', 'explosion-bomber',
                     'explosion-gunship', 'explosion-part', 'blast-torpedo'), HEAVY),
    **dict.fromkeys(('siege', 'explosion-corvette', 'explosion-frigate', 'explosion-cruiser', 'explosion-battleship'), CAPITAL),
}


def build(name):
    fn, takes, bitrate = SOUNDS[name]
    made = [fn(s) for s in range(takes)]
    if TARGET.get(name):
        made = [unit(balance(x, TARGET[name])) for x in made]
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/fx', name + '.mp3'), made, bitrate=bitrate)
    f = np.fft.rfftfreq(len(made[0]), 1 / RATE)
    x = made[0] if made[0].ndim == 1 else made[0].mean(axis=1)
    e = np.abs(np.fft.rfft(x)) ** 2
    share = [round(100 * e[(f >= a) & (f < b)].sum() / e.sum()) for a, b in ((20, 80), (80, 250), (250, 1000), (1000, 4000), (4000, 16000))]
    head = x[:n(0.2)]
    return name, dict(onset=onset, takes=slots), f'{name:22s} {takes} takes {len(x) / RATE:5.2f}s  bands {share}  first 0.2 s {20 * np.log10(np.sqrt(np.mean(head ** 2)) / np.abs(x).max()):.0f} dB'


if __name__ == '__main__':
    names = sys.argv[1:] or list(SOUNDS)
    bank = {}
    with ProcessPoolExecutor(4) as pool:
        for name, entry, note in pool.map(build, sorted(names, key=lambda k: not k.startswith('explosion'))):
            bank[name] = entry
            print(note, flush=True)
    if len(sys.argv) == 1:
        os.makedirs(os.path.join(ROOT, 'data/audio'), exist_ok=True)
        save_json('data/audio/bank.json', dict(sorted(bank.items())))
