import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { characters, missions } from '@/data/registry';
import { cockpitVoices, cues, loops, MOODS, scores, takeOf, themes, type Mood } from '@/data/sound';
import { Comms, readingTime, type Line } from '@/game/audio/Comms';
import { DEATHS } from '@/game/audio/DamageAudio';
import { levels, voicing } from '@/game/audio/EngineAudio';
import { taper } from '@/game/audio/Mixer';
import { BARS, chordsFor, orchestra, writeBar, type Performance } from '@/game/audio/music/compose';
import { MoodKeeper, moodOf, type Situation } from '@/game/audio/music/mood';
import { measureShift, SampleBank } from '@/game/audio/SampleBank';
import { shipVoice } from '@/game/audio/ShipVoice';
import { Spatial } from '@/game/audio/Spatial';
import { Random } from '@/game/core/random';
import { Quaternion, Vector3 } from 'three';
import { flyMission } from './support';

const calm: Situation = { near: 0, friends: 4, capital: false, hull: 1, shield: 1, pressed: false, ward: 1, sinceLoss: Infinity, onDuty: true };

describe('engines', () => {
  const FACTIONS = ['terran', 'veyr', 'sylari', 'kharad'];
  it.each(FACTIONS)('%s: idle is never silent, and everything rises with the throttle', (faction) => {
    const v = voicing({ faction, class: 'multirole-fighter' });
    const total = (revs: number, boost = 0): number => Object.values(levels(v, revs, boost, 0, false).gain).reduce((a, b) => a + b);
    expect(total(0)).toBeGreaterThan(0.6);
    for (let r = 0; r < 1; r += 0.1) {
      expect(total(r + 0.1)).toBeGreaterThan(total(r));
      expect(levels(v, r + 0.1, 0, 0, false).rate.drive).toBeGreaterThan(levels(v, r, 0, 0, false).rate.drive);
    }
    expect(total(1, 1)).toBeGreaterThan(total(1) * 1.25);
    expect(levels(v, 1, 1, 0, false).gain.burn).toBeGreaterThan(levels(v, 1, 0, 0, false).gain.burn * 3);
  });
  it('differ by maker, by kind of ship and by what is fitted', () => {
    expect(new Set(FACTIONS.map((faction) => voicing({ faction, class: 'bomber' }).loops.drive)).size).toBe(4);
    const [light, heavy] = ['light-interceptor', 'bomber'].map((c) => voicing({ faction: 'terran', class: c }));
    expect(heavy!.pitch[1]).toBeLessThan(light!.pitch[0] * 1.2);
    expect(heavy!.spool).toBeGreaterThan(light!.spool * 2);
    const plain = voicing({ faction: 'terran', class: 'multirole-fighter' });
    expect(voicing({ faction: 'terran', class: 'multirole-fighter', drive: 'booster' }).gain.burn).toBeGreaterThan(plain.gain.burn);
    expect(voicing({ faction: 'terran', class: 'multirole-fighter', drive: 'aether' }).extra.aether).toBeGreaterThan(0);
    expect(plain.extra.aether).toBeUndefined();
  });
  it('fall back to something for a faction with no sound of its own', () => {
    expect(voicing({ faction: 'ancient', class: 'nonsense' }).loops.rumble in loops).toBe(true);
  });
});

describe('space', () => {
  const ear = new Spatial();
  ear.listen(new Vector3(), new Quaternion(), new Vector3());
  it('fades and dulls with distance, and pans to the side it is on', () => {
    const at = (x: number, z: number) => ({ ...ear.place(new Vector3(x, 0, z), 200) });
    expect(at(0, -200).gain).toBeCloseTo(0.5, 1);
    expect(at(0, -1000).gain).toBeLessThan(at(0, -300).gain);
    expect(at(0, -1000).cutoff).toBeLessThan(at(0, -300).cutoff);
    expect(at(0, 300).cutoff).toBeLessThan(at(0, -300).cutoff);
    expect(at(200, 0).pan).toBeGreaterThan(0.7);
    expect(at(-200, 0).pan).toBeLessThan(-0.7);
    expect(at(0, -9000).gain).toBe(0);
  });
  it('raises the pitch of what approaches and lowers what leaves', () => {
    const from = new Vector3(0, 0, -300);
    expect(ear.doppler(from, new Vector3(0, 0, 200))).toBeGreaterThan(1.1);
    expect(ear.doppler(from, new Vector3(0, 0, -200))).toBeLessThan(0.9);
  });
  it('gives every kind of ship an end, larger for larger', () => {
    const kinds = Object.values(DEATHS);
    expect(kinds.every((id) => id in cues)).toBe(true);
    expect(cues[DEATHS.battleship]!.reach).toBeGreaterThan(cues[DEATHS['multirole-fighter']]!.reach * 5);
    expect(cues[DEATHS.battleship]!.priority).toBeGreaterThan(cues[DEATHS['multirole-fighter']]!.priority);
  });
  it('hears volume sliders as loudness', () => {
    expect([taper(0), taper(1), taper(0.5), taper(7)]).toEqual([0, 1, 0.25, 1]);
  });
});

describe('music', () => {
  const perform = (theme: string, mood: Mood, section = 0, seed = 1, variation: Performance['variation'] = 'plain'): Performance => {
    const rng = new Random(seed);
    const score = scores.get(mood)!;
    const t = themes.get(theme)!;
    return { theme: t, tune: t, score, section: score.sections[section]!, chords: chordsFor(t, t, score.sections[section]!, rng), variation, rng };
  };
  const all = [...themes.keys()].flatMap((t) => MOODS.map((m): [string, Mood] => [t, m]));
  it.each(all)('%s, %s: every section can be played, in range, by instruments that are fetched', (theme, mood) => {
    const hired = orchestra(themes.get(theme)!);
    for (const s of scores.get(mood)!.sections.keys()) {
      for (const variation of ['plain', 'ornament', 'push', 'answer'] as const) {
        const p = perform(theme, mood, s, 5, variation);
        const bars = Array.from({ length: BARS }, (_, b) => writeBar(p, b, 1));
        expect(bars.flat().length).toBeGreaterThan(8);
        const wrong = bars.flat().filter((n) => !(
          hired.has(n.instrument) && n.at >= 0 && n.at < 4 && n.beats > 0 && Number.isFinite(n.velocity)
          && (n.midi === null || (Number.isInteger(n.midi) && n.midi > 20 && n.midi <= 100))
        ));
        expect(wrong).toEqual([]);
      }
    }
  });
  it('gains players as the fight grows', () => {
    const count = (fury: number): number => new Set(Array.from({ length: BARS }, (_, b) => writeBar(perform('terran', 'combat'), b, fury)).flat().map((n) => n.instrument)).size;
    expect(count(1)).toBeGreaterThan(count(0.1) + 2);
  });
  it('gives each side its own orchestra and tune', () => {
    const tunes = [...themes.values()].map((t) => JSON.stringify(t.phrases[0]!.melody));
    expect(new Set(tunes).size).toBe(themes.size);
    const veyr = orchestra(themes.get('veyr')!);
    expect([...orchestra(themes.get('sylari')!)].filter((i) => !veyr.has(i)).length).toBeGreaterThan(4);
  });
  it('has more than one thing to play in every mood that lasts', () => {
    for (const score of scores.values()) if (!score.once) expect(score.sections.length).toBeGreaterThan(1);
  });
  it('knows a fight from a crisis', () => {
    expect(moodOf({ ...calm, onDuty: false })).toBe('explore');
    expect(moodOf(calm)).toBe('patrol');
    expect(moodOf({ ...calm, near: 3 })).toBe('combat');
    expect(moodOf({ ...calm, near: 3, capital: true })).toBe('major');
    for (const dire of [{ hull: 0.2 }, { ward: 0.2 }, { sinceLoss: 3 }, { near: 30 }]) expect(moodOf({ ...calm, near: 3, ...dire })).toBe('critical');
  });
  it('rises at once, and does not flicker when the enemy opens the range for a moment', () => {
    const keeper = new MoodKeeper();
    keeper.update(0.1, { ...calm, near: 2 });
    expect(keeper.mood).toBe('combat');
    for (let t = 0; t < 5; t += 0.1) keeper.update(0.1, calm);
    expect(keeper.mood).toBe('combat');
    for (let t = 0; t < 4; t += 0.1) keeper.update(0.1, calm);
    expect(keeper.mood).toBe('patrol');
  });
});

describe('radio', () => {
  const radio = () => {
    const comms = new Comms(new SampleBank(async () => new ArrayBuffer(0)));
    const shown: Array<Line | null> = [];
    comms.onLine = (l) => shown.push(l);
    const run = (seconds: number, live = true) => {
      for (let t = 0; t < seconds; t += 0.05) comms.update(0.05, live);
    };
    return { comms, shown, run };
  };
  it('still shows every line, for long enough to read, with no sound at all', () => {
    const { comms, shown, run } = radio();
    comms.say({ who: 'okoro', text: 'First.' });
    comms.say({ who: 'okoro', text: 'Second.' });
    run(1);
    expect(shown.map((l) => l?.text)).toEqual(['First.']);
    run(readingTime('First.'));
    expect(shown.at(-1)?.text).toBe('Second.');
    run(4);
    expect(shown.at(-1)).toBeNull();
  });
  it('puts the story first, and lets stale chatter go', () => {
    const { comms, shown, run } = radio();
    comms.say({ who: 'a', text: 'A line of the story that takes a good while to read, at least five seconds of it.' });
    run(0.5);
    comms.say({ who: 'b', text: 'Nice shot.', weight: 'chatter' });
    comms.say({ who: 'c', text: 'Orders.' });
    comms.say({ who: 'd', text: 'Ignored.', weight: 'chatter' });
    run(20);
    expect(shown.filter(Boolean).map((l) => l!.text.slice(0, 7))).toEqual(['A line ', 'Orders.']);
  });
  it('waits while the game is paused', () => {
    const { comms, shown, run } = radio();
    comms.say({ who: 'a', text: 'Hold on.' });
    run(0.5);
    run(30, false);
    expect(shown.at(-1)?.text).toBe('Hold on.');
  });
  it('gives a voice to ships and to nobody else', () => {
    for (const { id, lines } of cockpitVoices.values()) for (const text of Object.values(lines)) expect(takeOf(`cockpit-${id}`, text)?.file).toBe(`cockpit-${id}`);
    expect(readdirSync('public/audio/voice').sort()).toEqual([...cockpitVoices.keys()].map((id) => `cockpit-${id}.mp3`).sort());
    const { briefing } = missions.get('t1-night-shift');
    for (const { who, text } of briefing) expect(takeOf(who, text)).toBeNull();
    expect(shipVoice('ancient')).toBe('cockpit-terran');
  });
  it('keeps the wing talking in a mission, in character and without repeating itself', () => {
    const said = flyMission('t4-corrigan-stands', 'hard', 'normal', 3).events.filter((e) => e.type === 'say');
    const idle = said.filter((s) => s.idle);
    expect(idle.length).toBeGreaterThan(4);
    for (const s of idle) expect(Object.values(characters.get(s.who).barks!).flat()).toContain(s.text);
    for (const [i, s] of idle.entries()) expect(idle[i + 1]?.text).not.toBe(s.text);
    const commander = missions.get('t4-corrigan-stands').briefing.map((l) => characters.get(l.who)).find((c) => c.orders)!;
    expect(said.some((s) => Object.values(commander.orders!).flat().includes(s.text))).toBe(true);
  });
});

describe('recordings', () => {
  const fake = (first: number): AudioBuffer => {
    const data = new Float32Array(4410);
    data[first] = 1;
    return { numberOfChannels: 1, length: data.length, sampleRate: 44100, getChannelData: () => data } as unknown as AudioBuffer;
  };
  it('finds how far a decoder has moved a sound', () => {
    expect(measureShift(fake(2205), 0.02)).toBeCloseTo(0.03);
    expect(measureShift(fake(882), 0.02)).toBe(0);
    expect(measureShift(fake(4400), 0.0)).toBe(0); // too far to be the decoder
  });
  it('that will not load are silence, reported once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let asked = 0;
    const bank = new SampleBank(async () => {
      asked++;
      throw new Error('404');
    });
    expect(bank.effect('laser', 0)).toBeNull();
    await bank.warm('fx', ['laser']);
    expect(bank.effect('laser', 0)).toBeNull();
    await bank.warm('fx', ['laser']);
    expect([asked, warn.mock.calls.length, bank.missing]).toEqual([1, 1, ['fx/laser']]);
    warn.mockRestore();
  });
});
