import { characters, factions, missions, modules, sectors, ships, weapons } from './registry';
import { bank, BUSES, COCKPIT_LINES, cockpitVoices, cues, enemyVoices, engineSounds, instruments, loops, mix, MOODS, places, scores, takeOf, themes } from './sound';

type Must = (ok: boolean, where: string, what: string) => void;

/** Checks that everything that makes a sound names one that exists, and that everything said has been recorded. */
export function validateSound(must: Must): void {
  const cue = (id: string, where: string): void => must(id in cues, where, `unknown sound "${id}"`);
  const loop = (id: string, where: string): void => must(id in loops, where, `unknown loop "${id}"`);
  const said = (who: string, text: string, where: string): void => must(takeOf(who, text) !== null, where, `${who} has no recording of "${text}"`);

  for (const [id, c] of Object.entries(cues)) {
    must(id in bank, `sound ${id}`, 'has no recording');
    must(c.duck === undefined || c.duck in mix.ducks, `sound ${id}`, `unknown duck "${c.duck}"`);
  }
  for (const id of Object.keys(bank)) must(id in cues, `sound ${id}`, 'is recorded but never mixed');
  for (const w of weapons.all()) {
    cue(w.sound, `weapon ${w.id}`);
    if (w.kind !== 'missile') continue;
    cue(w.blast, `weapon ${w.id}`);
    loop(w.motor, `weapon ${w.id}`);
  }
  for (const s of sectors.all()) must(s.ambience in places, `sector ${s.id}`, `unknown place "${s.ambience}"`);
  for (const [id, p] of Object.entries(places)) loop(p.loop, `place ${id}`);

  for (const f of factions.all()) {
    if (f.id === 'ancient') continue; // they do not speak, and nobody has heard their music
    must(themes.has(f.id), `faction ${f.id}`, 'has no music');
    must(f.id in engineSounds.factions, `faction ${f.id}`, 'has no engine sound');
    must(cockpitVoices.has(f.id) && enemyVoices.has(f.id), `faction ${f.id}`, 'has no voices');
  }
  for (const [id, e] of Object.entries(engineSounds.factions)) for (const layer of [e.rumble, e.drive, e.whine, e.burn]) loop(layer, `engine ${id}`);
  for (const [id, t] of [...Object.entries(engineSounds.classes), ...Object.entries(engineSounds.drives)]) for (const extra of Object.keys(t.extra)) loop(extra, `engine ${id}`);
  for (const m of modules.all()) must(m.drive === undefined || m.drive in engineSounds.drives, `module ${m.id}`, `unknown engine sound "${m.drive}"`);
  for (const s of ships.all()) must(s.drive === undefined || s.drive in engineSounds.drives, `ship ${s.id}`, `unknown engine sound "${s.drive}"`);

  for (const mood of MOODS) must(scores.has(mood), 'score', `has nothing for "${mood}"`);
  for (const theme of themes.values()) {
    const where = `theme ${theme.id}`;
    for (const [role, players] of Object.entries(theme.roles)) for (const p of players) must(p.instrument in instruments, where, `unknown instrument "${p.instrument}" for ${role}`);
    for (const groove of Object.values(theme.grooves)) for (const drum of Object.keys(groove)) must(drum in instruments, where, `unknown drum "${drum}"`);
    for (const [i, { melody }] of theme.phrases.entries()) must(Math.abs(melody.reduce((n, [, beats]) => n + beats, 0) - 32) < 1e-6, where, `phrase ${i} is not eight bars long`);
    for (const score of scores.values()) {
      for (const part of score.sections.flatMap((s) => s.parts)) {
        must(part.role in (part.play === 'drums' ? theme.grooves : theme.roles), where, `has nobody to play "${part.role}" in ${score.id}`);
        must(part.riff === undefined || part.riff in theme.riffs, where, `has no riff "${part.riff}" for ${score.id}`);
      }
    }
  }
  for (const score of scores.values()) must(!score.once || score.next !== undefined, `score ${score.id}`, 'ends without saying what follows');
  must(BUSES.every((b) => b in mix.buses), 'mix', 'is missing a bus');

  for (const c of characters.all()) {
    const where = `character ${c.id}`;
    for (const lines of [...Object.values(c.barks ?? {}), ...Object.values(c.orders ?? {})]) for (const text of lines) said(c.id, text, where);
  }
  for (const m of missions.all()) {
    const everything = [...m.briefing, ...m.beats.flatMap((b) => b.say), ...m.won, ...m.lost, ...(m.choice?.options.flatMap((o) => o.reply) ?? [])];
    for (const { who, text } of everything) said(who, text, `mission ${m.id}`);
  }
  for (const v of cockpitVoices.values()) for (const line of COCKPIT_LINES) said(`cockpit-${v.id}`, v.lines[line], `cockpit ${v.id}`);
  for (const v of enemyVoices.values()) for (const text of [...v.attack, ...v.hurt, ...v.lost, ...v.kill]) said(`enemy-${v.id}`, text, `enemy ${v.id}`);
}
