"""
Loops: engine layers for each faction and weight, damage layers, missile motors, weapon charge beds,
cockpit rooms and the sound of each kind of place. Each is one seamless stereo MP3.
Writes public/audio/loop/*.mp3 and data/audio/loops.json.
"""
import sys
from concurrent.futures import ProcessPoolExecutor

from effects import *

LOOPS = {}


def looped(name, seconds=6.0, bitrate='112k', target=None):
    def register(fn):
        LOOPS[name] = (fn, seconds, bitrate, target)
        return fn
    return register


def steady(path, seconds, ratio=1.0, start=0.0):
    """A recorded loop, stretched to any length by overlapping itself."""
    x = pitched(load(path)[n(start):], ratio)
    need = n(seconds)
    c = min(n(0.25), len(x) // 4)
    ramp = np.sin(np.linspace(0, np.pi / 2, c))
    out = np.zeros(need + len(x))
    at = 0
    piece = x.copy()
    piece[:c] *= ramp
    piece[-c:] *= ramp[::-1]
    while at < need + c:
        k = min(len(piece), len(out) - at)
        out[at:at + k] += piece[:k]
        at += len(x) - c
    return unit(out[c:c + need])


def wander(seconds, seed, hz, depth):
    """Slow unevenness around 1."""
    x = lp(rng(seed).standard_normal(n(seconds) + n(2)), hz, 2)[n(2):]
    return 1 + depth * x / (np.std(x) + 1e-9)


def wide(build, seconds, seed):
    """Two takes of the same machine, one for each ear, over a shared middle."""
    a, b = build(seed), build(seed + 100)
    m = min(len(a), len(b))
    middle = (a[:m] + b[:m]) * 0.5
    return np.stack([middle * 0.7 + a[:m] * 0.5, middle * 0.7 + b[:m] * 0.5], axis=1)


def partials(seconds, base, ratios, seed, drift=0.0015, shape='sine'):
    r = rng(seed)
    x = np.zeros(n(seconds))
    for k, g in ratios:
        x += g * tone(base * k * wander(seconds, seed + int(k * 97), 1.5, drift), shape, r.random())
    return x


def combustion(seconds, seed, hz, rough):
    """The uneven firing of a burner: noise in lumps at the engine's own rate."""
    beat = tone(hz * wander(seconds, seed, 5, 0.03 * rough), 'sine')
    return lp(noise(seconds, seed, -4), 700) * (1 + 0.8 * beat) * wander(seconds, seed + 1, 9, 0.16 * rough)


# Each faction has four layers, crossfaded by the game as the throttle moves:
#   rumble  mass and exhaust, always there      drive   the mechanical middle, rises with revolutions
#   whine   turbine or field, follows pitch     burn    full thrust and afterburner


@looped('terran-rumble', 7, target=(30, 42, 22, 5, 1))
def terran_rumble(d):
    def side(s):
        return layer(d, (steady('oga/rocket-engine/rocket_engine.001.wav', d, 1.0, 0.2 + s / 400), 0), (unit(combustion(d, s, 31, 0.6)), -2), (unit(partials(d, 48, ((1, 1), (2, 0.8), (3, 0.5), (4, 0.3)), s, 0.004)), -7), (steady('oga/generator-loop/loop_generator_1.mp3', d, 1.25), -6))
    return wide(side, d, 1)


@looped('terran-drive', 7, target=(3, 24, 48, 21, 4))
def terran_drive(d):
    def side(s):
        blades = unit(partials(d, 118, ((1, 1), (2, 0.9), (3, 0.6), (4, 0.7), (6, 0.45), (8, 0.3), (12, 0.2)), s, 0.0025, 'saw'))
        return layer(d, (drive(blades, 1.6), -5), (steady('oga/helicopter-sounds/helicopter_0.mp3', d, 1.3, 2), -8), (steady('oga/engine-sounds2/engine_sound.mp3', d, 1.5, 1 + s / 100), 0), (unit(bp(noise(d, s, -2), 260, 2400) * wander(d, s, 12, 0.2)), -6))
    return wide(side, d, 2)


@looped('terran-whine', 7, target=(0, 1, 26, 58, 15))
def terran_whine(d):
    def side(s):
        x = partials(d, 940, ((1, 1), (1.498, 0.55), (2.01, 0.5), (2.76, 0.22), (4.02, 0.16)), s, 0.0012)
        return layer(d, (unit(x), 0), (unit(sweep(noise(d, s), 1880 * wander(d, s, 2, 0.01), 14, 'band')), -4), (unit(bp(noise(d, s + 3), 2500, 9000)), -13))
    return wide(side, d, 3)


@looped('terran-burn', 6, target=(20, 34, 30, 13, 3))
def terran_burn(d):
    def side(s):
        x = steady('oga/rocket-engine/rocket_engine.001.wav', d, 1.7, s / 200)
        return layer(d, (drive(unit(x), 2.6), 0), (unit(combustion(d, s, 47, 1.2)), 0), (unit(drive(bp(noise(d, s, -2), 160, 3200) * wander(d, s, 18, 0.35), 2)), -3))
    return wide(side, d, 4)


@looped('veyr-rumble', 8, target=(40, 40, 16, 3, 1))
def veyr_rumble(d):
    def side(s):
        x = partials(d, 36.7, ((1, 1), (1.5, 0.8), (2, 0.8), (3, 0.6), (4.5, 0.35), (6, 0.2)), s, 0.002, 'saw')
        slow = 1 + 0.35 * tone(np.full(n(d), 3.0))
        return layer(d, (unit(lp(x, 420)) * slow, 0), (steady('oga/underwater-or-space-engine-rumble/deep_rumble.mp3', d, 1.4, 5 + s / 50), 0), (steady('oga/electricity-game-sound-pack/shieldloop.wav', d, 0.8), -5))
    return wide(side, d, 5)


@looped('veyr-drive', 7, target=(6, 36, 42, 14, 2))
def veyr_drive(d):
    def side(s):
        t = times(d)
        x = partials(d, 73.4, ((1, 1), (2, 0.9), (3, 0.8), (4, 0.3), (5, 0.55), (7, 0.35), (9, 0.2)), s, 0.003, 'saw')
        growl = drive(unit(x) * (1 + 0.6 * tone(np.full(n(d), 18.0))), 3.2)
        return layer(d, (growl, 0), (steady('oga/steamboat-engine-sound/steamboat_engine.wav', d, 0.55), -8), (unit(bp(noise(d, s, -3), 180, 1200) * wander(d, s, 7, 0.3)), -6))
    return wide(side, d, 6)


@looped('veyr-whine', 7, target=(0, 6, 56, 32, 6))
def veyr_whine(d):
    def side(s):
        x = partials(d, 440, ((1, 1), (1.19, 0.7), (1.5, 0.5), (2.38, 0.4), (3.98, 0.15)), s, 0.002)
        return layer(d, (unit(x) * (1 + 0.3 * tone(np.full(n(d), 6.0))), 0), (unit(sweep(noise(d, s), 880 * wander(d, s, 1, 0.03), 9, 'band')), -5))
    return wide(side, d, 7)


@looped('veyr-burn', 6, target=(26, 40, 24, 8, 2))
def veyr_burn(d):
    def side(s):
        x = drive(unit(partials(d, 55, ((1, 1), (2, 1), (3, 0.7), (4, 0.5), (6, 0.3)), s, 0.01, 'saw')) * wander(d, s, 24, 0.4), 4)
        return layer(d, (x, -3), (drive(steady('oga/rocket-engine/rocket_engine.001.wav', d, 1.1, s / 200), 3), 0), (unit(combustion(d, s, 29, 1.4)), 0))
    return wide(side, d, 8)


@looped('sylari-rumble', 8, target=(22, 46, 27, 4, 1))
def sylari_rumble(d):
    def side(s):
        x = partials(d, 65.4, ((1, 1), (1.5, 0.7), (2, 0.6), (2.5, 0.3), (3, 0.3)), s, 0.0006)
        return layer(d, (unit(x) * (1 + 0.3 * tone(np.full(n(d), 0.5), 'sine', s / 200)), 0), (steady('oga/underwater-or-space-engine-rumble/underwater_engine.mp3', d, 1.0, 3 + s / 50), -5))
    return wide(side, d, 9)


@looped('sylari-drive', 8, target=(2, 20, 54, 20, 4))
def sylari_drive(d):
    def side(s):
        x = partials(d, 196, ((1, 1), (1.25, 0.6), (1.5, 0.8), (2, 0.5), (2.25, 0.35), (3, 0.3), (3.75, 0.2)), s, 0.0008)
        breath = sweep(noise(d, s, -1), 780 * wander(d, s, 0.8, 0.22), 6, 'band')
        return layer(d, (unit(x * wander(d, s, 3, 0.12)), 0), (unit(breath), -5))
    return wide(side, d, 10)


@looped('sylari-whine', 8, target=(0, 0, 18, 62, 20))
def sylari_whine(d):
    def side(s):
        x = sum(g * tone(1174 * k * wander(d, s + i, 0.6, 0.001)) * (0.6 + 0.4 * tone(np.full(n(d), 0.25 * (i + 1)), 'sine', i * 0.23 + s / 300)) for i, (k, g) in enumerate(((1, 1), (1.335, 0.6), (1.782, 0.6), (2.67, 0.35), (4.01, 0.2))))
        return layer(d, (unit(x), 0), (unit(sweep(noise(d, s), 4700 * wander(d, s, 0.5, 0.06), 10, 'band')), -9))
    return wide(side, d, 11)


@looped('sylari-burn', 7, target=(10, 30, 38, 18, 4))
def sylari_burn(d):
    def side(s):
        x = partials(d, 98, ((1, 1), (1.5, 0.8), (2, 0.8), (3, 0.6), (4, 0.5), (5, 0.4), (6, 0.35), (8, 0.25)), s, 0.004, 'saw')
        return layer(d, (unit(sweep(unit(x), 1500 * wander(d, s, 2, 0.2), 2.5)), 0), (unit(bp(noise(d, s, -2), 200, 4200) * wander(d, s, 9, 0.25)), -2))
    return wide(side, d, 12)


@looped('kharad-rumble', 6, target=(28, 44, 22, 5, 1))
def kharad_rumble(d):
    def side(s):
        r = rng(s)
        pops = np.zeros(n(d))
        at = 0.0
        while at < d - 0.2:
            k = thump(r.uniform(80, 130), 42, 0.12, 0.03, 2.6) * r.uniform(0.4, 1)
            pops[n(at):n(at) + len(k)] += k
            at += 1 / 21 * r.uniform(0.82, 1.2) * (1 if r.random() > 0.06 else 2.4)
        return layer(d, (unit(pops), 0), (steady('oga/electronic-device-loop/qubodup-edev.flac', d, 0.7), -6), (unit(combustion(d, s, 21, 1.8)), -2))
    return wide(side, d, 13)


@looped('kharad-drive', 7, target=(3, 25, 44, 23, 5))
def kharad_drive(d):
    def side(s):
        rattle = steady('oga/defect-motor-loop/fan_interval.wav', d, 0.9 + s / 2000)
        x = drive(unit(partials(d, 92 , ((1, 1), (2.04, 0.8), (3.1, 0.7), (4.93, 0.5), (7.2, 0.3)), s, 0.012, 'saw')) * wander(d, s, 11, 0.35), 3)
        loose = np.zeros(n(d))
        r = rng(s)
        for _ in range(int(d * 13)):
            k = cut(SFX + f'metal_{r.choice([2, 3, 11, 12]):02d}.ogg', 0.12, 0.02, r.uniform(0.7, 1.5)) * r.uniform(0.1, 0.8)
            i = r.integers(0, n(d) - len(k))
            loose[i:i + len(k)] += k
        return layer(d, (x, -2), (rattle, -1), (unit(loose), -9), (steady('oga/steamboat-engine-sound/steamboat_engine.wav', d, 1.1, 0.4), -6))
    return wide(side, d, 14)


@looped('kharad-whine', 7, target=(0, 2, 40, 46, 12))
def kharad_whine(d):
    def side(s):
        x = partials(d, 720, ((1, 1), (1.07, 0.7), (2.11, 0.5), (3.3, 0.3)), s, 0.014, 'square')
        return layer(d, (unit(bp(x, 400, 5000)) * wander(d, s, 6, 0.3), -2), (unit(sweep(noise(d, s), 1500 * wander(d, s, 2, 0.1), 8, 'band')), -2), (crackle(d, s, 30, 2000, 9000), -10))
    return wide(side, d, 15)


@looped('kharad-burn', 6, target=(18, 34, 30, 15, 3))
def kharad_burn(d):
    def side(s):
        x = steady('oga/rocket-engine/rocket_engine.001.wav', d, 2.1, s / 200) * wander(d, s, 15, 0.5)
        return layer(d, (drive(unit(x), 4.5), 0), (unit(combustion(d, s, 38, 2.5)), 0), (crackle(d, s, 45, 300, 3000, 0.006), -5))
    return wide(side, d, 16)


@looped('aether', 9, target=(6, 24, 44, 20, 6))
def aether(d):
    """The experimental drives: a chord that will not settle, with something answering it."""
    def side(s):
        t = times(d)
        x = np.zeros(n(d))
        for i, (hz, g) in enumerate(((73.4, 1), (110, 0.8), (155.6, 0.5), (293.7, 0.6), (415.3, 0.4), (622.3, 0.35), (1244.5, 0.2))):
            x += g * tone(hz * (1 + 0.004 * np.sin(2 * np.pi * (0.11 * (i + 1)) * t + s))) * (0.55 + 0.45 * np.sin(2 * np.pi * (0.33 + 0.111 * i) * t + i + s / 100))
        sing = sweep(noise(d, s, -1), 900 + 700 * np.sin(2 * np.pi * t / d * 2 + s), 12, 'band')
        return layer(d, (unit(x), 0), (unit(sing), -4), (steady('oga/electricity-game-sound-pack/shieldloop.wav', d, 1.5), -9))
    return room(wide(side, d, 17), 2.0, 5000, 17, -10)[:n(d)]


@looped('heavy-hull', 8, target=(36, 42, 18, 3, 1))
def heavy_hull(d):
    """What a bomber or gunship adds: bigger pumps, and a frame that hums."""
    def side(s):
        return layer(d, (steady('oga/generator-loop/loop_generator_1.mp3', d, 0.8), 0), (steady('oga/enginemechanic-working-sound/loop.flac', d, 0.6), -2), (unit(partials(d, 41, ((1, 1), (2, 0.7), (3, 0.6), (5, 0.2)), s, 0.003)), -4), (unit(combustion(d, s, 16, 0.8)), -3))
    return wide(side, d, 18)


@looped('capital', 9, target=(44, 38, 14, 3, 1))
def capital(d):
    def side(s):
        return layer(d, (steady('oga/underwater-or-space-engine-rumble/deep_rumble.mp3', d, 0.9, 10 + s / 20), 0), (unit(partials(d, 27.5, ((1, 0.8), (2, 1), (3, 0.8), (4, 0.6), (6, 0.35), (8, 0.2)), s, 0.002, 'saw')), -6), (steady('oga/helicopter-sounds/helicopter_0.mp3', d, 0.45, 1), -5))
    return wide(side, d, 19)


@looped('damage', 6, target=(8, 28, 36, 21, 7))
def damage(d):
    """A turbine with something loose in it."""
    def side(s):
        r = rng(s)
        gate = np.repeat(r.random(int(d * 11) + 1) > 0.42, n(1 / 11))[:n(d)].astype(float)
        gate = lp(np.pad(gate, (0, max(0, n(d) - len(gate)))), 60, 1)
        x = drive(steady('oga/defect-motor-loop/fan_interval.wav', d, 1.3) * gate, 2)
        return layer(d, (x, 0), (crackle(d, s, 24, 300, 3500, 0.01), -4), (hp(steady(ELEC + 'snaploop.wav', d, 0.9), 900), -8), (unit(sweep(noise(d, s), 2600 * wander(d, s, 3, 0.2), 5, 'band')) * (1 - gate * 0.6), -10))
    return wide(side, d, 20)


@looped('rattle', 6, target=(6, 34, 40, 17, 3))
def rattle(d):
    """The cockpit shaking itself: full burner, or a hard hit."""
    def side(s):
        r = rng(s)
        x = np.zeros(n(d))
        at = 0.0
        while at < d - 0.2:
            k = cut(('oga/mechanical-sounds/rattle1.wav', SFX + 'switch_01.ogg', MET + 'thud3.wav')[r.integers(3)], 0.1, 0.02, r.uniform(0.4, 0.9)) * r.uniform(0.2, 1)
            x[n(at):n(at) + len(k)] += k
            at += r.exponential(1 / 26)
        return layer(d, (unit(x), 0), (unit(lp(noise(d, s, -5), 300) * wander(d, s, 23, 0.6)), -2))
    return wide(side, d, 21)


@looped('missile-motor', 4, target=(12, 32, 34, 18, 4))
def missile_motor(d):
    x = steady('oga/rocket-engine/rocket_engine.001.wav', d, 2.4)
    return layer(d, (drive(unit(x), 2.5), 0), (unit(bp(noise(d, 22, -1.5), 500, 6000) * wander(d, 22, 30, 0.35)), -3), (unit(partials(d, 310, ((1, 1), (2, 0.5)), 22, 0.004, 'saw')), -13))


@looped('torpedo-motor', 5, target=(28, 38, 24, 8, 2))
def torpedo_motor(d):
    x = steady('oga/rocket-engine/rocket_engine.001.wav', d, 1.0)
    return layer(d, (drive(unit(x), 2.5), 0), (unit(partials(d, 62, ((1, 1), (2, 0.8), (3, 0.5)), 23, 0.006, 'saw')) * (1 + 0.6 * tone(np.full(n(d), 7.0))), -4), (unit(combustion(d, 23, 24, 1)), -1))


@looped('gun-bed', 3, target=(6, 28, 36, 23, 7))
def gun_bed(d):
    """Capacitors dumping under a rapid gun."""
    x = tone(np.full(n(d), 100.0), 'square') * wander(d, 24, 20, 0.3)
    return layer(d, (unit(bp(drive(x, 2), 80, 2400)), -3), (crackle(d, 24, 300, 900, 9000, 0.0016), 0), (unit(bp(noise(d, 24, -2), 150, 2500)), -6))


# --------------------------------------------------------- cockpits and places


@looped('cockpit-terran', 12, target=(14, 36, 36, 11, 3))
def cockpit_terran(d):
    def side(s):
        return layer(d, (steady('oga/generator-loop/loop_generator_1.mp3', d, 1.6), -4), (unit(bp(noise(d, s, -3), 180, 1700) * wander(d, s, 0.5, 0.1)), 0), (unit(partials(d, 120, ((1, 1), (2, 0.4), (5, 0.12), (7, 0.1)), s, 0.0004)), -9), (blips(d, s, (1318, 1760, 988), 0.5), -20))
    return wide(side, d, 30)


@looped('cockpit-veyr', 12, target=(24, 42, 26, 6, 2))
def cockpit_veyr(d):
    def side(s):
        return layer(d, (unit(partials(d, 49, ((1, 1), (1.5, 0.6), (2, 0.6), (3, 0.3)), s, 0.001)) * (1 + 0.25 * tone(np.full(n(d), 0.75))), 0), (unit(bp(noise(d, s, -4), 90, 900)), -2), (blips(d, s, (392, 466), 0.25), -20))
    return wide(side, d, 31)


@looped('cockpit-sylari', 12, target=(6, 30, 46, 14, 4))
def cockpit_sylari(d):
    def side(s):
        swell = 1 + 0.6 * tone(np.full(n(d), 1 / 6), 'sine', s / 200)
        return layer(d, (unit(partials(d, 146.8, ((1, 1), (1.5, 0.7), (2.25, 0.4), (4, 0.12)), s, 0.0008)) * swell, 0), (unit(sweep(noise(d, s, -2), 520 * wander(d, s, 0.3, 0.2), 3, 'band')) * swell, -3), (blips(d, s, (1174, 1568, 1760, 2093), 0.7, 0.35), -17))
    return wide(side, d, 32)


@looped('cockpit-kharad', 12, target=(16, 36, 32, 13, 3))
def cockpit_kharad(d):
    def side(s):
        return layer(d, (steady('oga/electronic-device-loop/qubodup-edev.flac', d, 0.85), -2), (steady('oga/defect-motor-loop/fan_interval.wav', d, 0.6), -7), (unit(bp(noise(d, s, -3), 150, 1800) * wander(d, s, 2, 0.2)), -2), (crackle(d, s, 3, 1000, 7000, 0.003), -17))
    return wide(side, d, 33)


def blips(d, seed, notes, rate, length=0.06):
    r = rng(seed)
    x = np.zeros(n(d))
    for _ in range(int(d * rate)):
        t = times(length)
        k = np.sin(2 * np.pi * r.choice(notes) * t) * np.sin(np.pi * t / length) ** 0.5
        i = r.integers(0, n(d) - 3 * len(k))
        for j in range(r.integers(1, 4)):
            x[i + j * n(length * 1.4):][:len(k)] += k[:len(x) - i - j * n(length * 1.4)] * 0.7 ** j
    return unit(x)


def scatter(d, seed, rate, make):
    """Occasional events in a long bed."""
    r = rng(seed)
    x = np.zeros(n(d))
    for i in range(max(1, int(d * rate))):
        k = make(seed + i * 13, r) * r.uniform(0.25, 1)
        j = r.integers(0, max(1, n(d) - len(k)))
        x[j:j + len(k)] += k[:len(x) - j]
    return unit(x)


@looped('place-deep', 16, '96k', (30, 40, 24, 5, 1))
def place_deep(d):
    def side(s):
        return layer(d, (unit(lp(noise(d, s, -5), 260) * wander(d, s, 0.3, 0.3)), 0), (unit(partials(d, 55, ((1, 1), (1.498, 0.6), (3.01, 0.25), (4.5, 0.15)), s, 0.002) * wander(d, s, 0.15, 0.4)), -3))
    return room(wide(side, d, 40), 2.5, 2500, 40, -8)[:n(d)]


@looped('place-belt', 16, '96k', (30, 38, 23, 8, 1))
def place_belt(d):
    def side(s):
        return layer(d, (unit(lp(noise(d, s, -5), 320) * wander(d, s, 0.4, 0.4)), 0), (scatter(d, s, 0.6, lambda i, r: lp(cut('oga/muffled-distant-explosion/NenadSimic_-_Muffled_Distant_Explosion.wav', 2.0, 0.5, r.uniform(0.7, 1.6)), 420)), -3), (scatter(d, s + 7, 0.9, lambda i, r: lp(cut(MET + 'thud2.wav', 0.6, 0.12, r.uniform(0.25, 0.5)), 900)), -9))
    return room(wide(side, d, 41), 3.0, 1800, 41, -7)[:n(d)]


@looped('place-mine', 16, '96k', (20, 36, 28, 13, 3))
def place_mine(d):
    def side(s):
        return layer(d, (steady('oga/enginemechanic-working-sound/loop.flac', d, 0.45), -4), (steady('oga/helicopter-sounds/helicopter_0.mp3', d, 0.4, 3), -4), (scatter(d, s, 0.5, lambda i, r: cut(IDIO + 'Brake Drum/BrakeDrum1_Hammer_v2_rr1_Mid.wav', 1.4, 0.35, r.uniform(0.3, 0.6))), -9), (scatter(d, s + 5, 0.2, lambda i, r: fade(cut(IDIO + 'Ratchet/Ratchet1_Slow_rr1_Mid.wav', 1.4, None, 0.45), 0.2, 0.4)), -12), (unit(lp(noise(d, s, -4), 500)), -4))
    return room(wide(side, d, 42), 2.6, 2600, 42, -6)[:n(d)]


@looped('place-station', 16, '96k', (20, 40, 28, 10, 2))
def place_station(d):
    def side(s):
        return layer(d, (steady('oga/generator-loop/loop_generator_1.mp3', d, 0.9), -3), (unit(partials(d, 60, ((1, 1), (2, 0.8), (3, 0.5), (4, 0.4), (6, 0.2)), s, 0.0005)), -4), (unit(bp(noise(d, s, -3), 120, 1200) * wander(d, s, 0.4, 0.15)), -3), (scatter(d, s, 0.3, lambda i, r: cut(SFX + 'slam_07.ogg', 0.8, 0.25, r.uniform(0.3, 0.5))), -9), (scatter(d, s + 3, 0.25, lambda i, r: fade(tone(curve([(0, 90), (0.8, 180), (1.6, 80)], 1.6), 'saw'), 0.3, 0.5)), -20))
    return room(wide(side, d, 43), 3.2, 2600, 43, -6)[:n(d)]


@looped('place-derelict', 18, '96k', (26, 34, 28, 10, 2))
def place_derelict(d):
    def side(s):
        return layer(d, (unit(lp(noise(d, s, -5), 240) * wander(d, s, 0.2, 0.4)), -2), (scatter(d, s, 0.32, lambda i, r: groan(3.4, i, r.uniform(0.6, 1))), 0), (scatter(d, s + 9, 0.3, lambda i, r: crackle(0.7, i, 40, 700, 6000, 0.005)), -13), (scatter(d, s + 4, 0.15, lambda i, r: lp(cut(GONG + 'gong_scrape_1.wav', 3.0, 1.2, 0.5), 900)), -9))
    return room(wide(side, d, 44), 3.6, 2200, 44, -5)[:n(d)]


@looped('place-ancient', 18, '96k', (18, 36, 34, 10, 2))
def place_ancient(d):
    def side(s):
        t = times(d)
        x = sum(g * tone(hz * wander(d, s + i, 0.3, 0.002)) * np.clip(np.sin(2 * np.pi * t / d * (i + 1) + i * 1.7 + s / 60), 0, 1) for i, (hz, g) in enumerate(((36.7, 1), (55, 1), (77.8, 0.8), (146.8, 0.6), (220.0, 0.5), (311.1, 0.4), (466.2, 0.3), (932.3, 0.12))))
        return layer(d, (unit(x), 0), (scatter(d, s, 0.2, lambda i, r: ringing(3.5, [(98, 1, 1.5), (209, 0.6, 1), (415, 0.3, 0.7)], 0.9, i)[::(-1 if i % 2 else 1)].copy()), -5), (unit(sweep(noise(d, s, -2), 600 * wander(d, s, 0.2, 0.3), 9, 'band')), -11))
    return room(wide(side, d, 45), 4.0, 3500, 45, -4)[:n(d)]


@looped('place-planet', 16, '96k', (26, 40, 26, 7, 1))
def place_planet(d):
    def side(s):
        return layer(d, (unit(sweep(noise(d, s, -3), 260 * wander(d, s, 0.25, 0.45).clip(0.3), 1.6)), 0), (unit(partials(d, 65.4, ((1, 1), (1.5, 0.8), (2, 0.5), (3, 0.3), (4.5, 0.12)), s, 0.001) * wander(d, s, 0.12, 0.4)), -4))
    return room(wide(side, d, 46), 2.8, 2600, 46, -7)[:n(d)]


@looped('place-hangar', 16, '96k', (18, 38, 30, 12, 2))
def place_hangar(d):
    def side(s):
        return layer(d, (steady('oga/generator-loop/loop_generator_1.mp3', d, 1.1), -5), (unit(bp(noise(d, s, -3), 90, 1100)), -2), (scatter(d, s, 0.4, lambda i, r: cut(SFX + f'tools_0{1 + i % 2}.ogg', 1.0, 0.4, r.uniform(0.6, 1))), -11), (scatter(d, s + 2, 0.35, lambda i, r: cut(IDIO + 'Anvil/Anvil_Hit2_v1_rr1_Mid.wav', 1.0, 0.25, r.uniform(0.4, 0.8))), -14), (scatter(d, s + 8, 0.12, lambda i, r: fade(cut('oga/helicopter-sounds/helicopter_0.mp3', 3.5, None, 0.7, i % 9), 1.2, 1.2)), -10), (scatter(d, s + 5, 0.12, lambda i, r: whoosh(1.8, i, 500, 3000, 0.3)), -16))
    return room(wide(side, d, 47), 3.4, 2800, 47, -5)[:n(d)]


@looped('radio-hiss', 5, '64k')
def radio_hiss(d):
    return layer(d, (unit(bp(noise(d, 50), 500, 3400) * wander(d, 50, 3, 0.15)), 0), (crackle(d, 50, 9, 800, 3500, 0.002), -6))


@looped('alarm-bed', 4, '64k', (4, 20, 56, 18, 2))
def alarm_bed(d):
    """A shield on its last charge: two notes grinding against each other."""
    beat = np.clip(tone(np.full(n(d), 2.0)), 0, 1) ** 0.6
    return room(unit(bp(tone(np.full(n(d), 233.0), 'saw') + tone(np.full(n(d), 246.9), 'saw'), 160, 1800) * beat), 0.5, 2500, 51, -14)[:n(d)]


def build_loop(name):
    fn, seconds, bitrate, target = LOOPS[name]
    x = unit(fn(seconds))
    if target:
        x = balance(x, target)
    # Hold every loop at one loudness, so that the game's gains mean what they say
    x = squash(unit(x), -13, 3, 0.01, 0.2)
    x, length = loop(x, cross=min(1.2, seconds * 0.2))
    x *= 0.15 / np.sqrt(np.mean(x ** 2))
    top = np.abs(x).max()
    if top > 0.95:
        x = np.tanh(x / 0.95 * 1.1) / np.tanh(top / 0.95 * 1.1) * 0.95
    onset, slots = write_sprite(os.path.join(ROOT, 'public/audio/loop', name + '.mp3'), [x], gap=0.1, bitrate=bitrate, peak=np.abs(x).max())
    seam = np.abs(np.diff(x[n(length) - 3:n(length) + 3], axis=0)).max()
    return name, dict(onset=onset, start=slots[0][0], loop=round(length, 4)), f'{name:16s} {length:6.2f}s bands {(shares(x) * 100).round().astype(int)} rms {20 * np.log10(np.sqrt(np.mean(x ** 2))):.1f} peak {np.abs(x).max():.2f} seam {seam:.3f}'


if __name__ == '__main__':
    names = sys.argv[1:] or list(LOOPS)
    made = {}
    with ProcessPoolExecutor(4) as pool:
        for name, entry, note in pool.map(build_loop, names):
            made[name] = entry
            print(note, flush=True)
    if len(sys.argv) == 1:
        save_json('data/audio/loops.json', dict(sorted(made.items())))
