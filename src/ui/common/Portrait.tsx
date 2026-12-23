import { characters, factions } from '@/data/registry';
import type { CharacterDef } from '@/data/story';

const INK = '#070512';

/** Darken (or, below zero, lighten) a hex colour. */
function shade(hex: string, by: number): string {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => {
    const c = (n >> shift) & 255;
    return Math.round(by >= 0 ? c * (1 - by) : c + (255 - c) * -by);
  };
  return `rgb(${part(16)} ${part(8)} ${part(0)})`;
}

type Look = CharacterDef['portrait'];

/** Hair behind the head. */
function Back({ style, hair }: Look) {
  const dark = shade(hair, 0.3);
  switch (style) {
    case 'long':
      return <path d="M27 40C23 15 77 15 73 40C75 60 79 74 74 86L26 86C21 74 25 60 27 40Z" fill={dark} />;
    case 'bun':
      return <circle cx="63" cy="14" r="11" fill={dark} />;
    case 'braids':
      return (
        <g fill={dark}>
          <path d="M27 38C18 48 22 60 17 72C21 80 28 78 29 70C30 60 28 54 32 46Z" />
          <path d="M73 38C82 48 78 60 83 72C79 80 72 78 71 70C70 60 72 54 68 46Z" />
        </g>
      );
    case 'curls':
      return (
        <g fill={dark}>
          {[[27, 38, 9], [25, 50, 8], [73, 38, 9], [75, 50, 8], [33, 24, 10], [67, 24, 10], [50, 18, 12]].map(([x, y, r]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r={r} />
          ))}
        </g>
      );
    case 'fronds':
      return (
        <g fill={dark}>
          <path d="M34 28C22 20 12 26 6 18C10 34 18 42 28 44Z" />
          <path d="M66 28C78 20 88 26 94 18C90 34 82 42 72 44Z" />
          <path d="M30 42C20 44 14 54 8 54C16 64 26 60 31 54Z" />
          <path d="M70 42C80 44 86 54 92 54C84 64 74 60 69 54Z" />
        </g>
      );
    case 'hood':
      return <path d="M50 4C20 6 16 40 18 62C20 78 14 86 12 100L88 100C86 86 80 78 82 62C84 40 80 6 50 4Z" fill={hair} />;
    default:
      return null;
  }
}

/** Hair over the brow. */
function Front({ style, hair }: Look) {
  const light = shade(hair, -0.18);
  switch (style) {
    case 'crop':
      return <path d="M29 38C26 14 74 14 71 38L68 30C60 25 40 25 32 30Z" fill={hair} />;
    case 'swept':
      return (
        <g>
          <path d="M28 42C22 10 66 4 76 22C78 30 74 38 72 42C71 34 68 30 62 28C50 32 38 28 33 30C31 34 30 38 28 42Z" fill={hair} />
          <path d="M38 18C48 12 60 13 68 20C58 17 48 19 40 24Z" fill={light} stroke="none" />
        </g>
      );
    case 'bun':
      return <path d="M29 40C25 12 75 12 71 40C68 28 58 24 50 24C42 24 32 28 29 40Z" fill={hair} />;
    case 'long':
      return <path d="M28 46C22 12 76 10 73 46C70 34 62 27 46 24C42 32 32 36 28 46Z" fill={hair} />;
    case 'braids':
      return <path d="M28 40C24 13 76 13 72 40C68 28 60 24 50 20C40 24 32 28 28 40Z" fill={hair} />;
    case 'curls':
      return (
        <g fill={hair}>
          {[[36, 25, 7], [46, 22, 7], [56, 22, 7], [65, 26, 7]].map(([x, y, r]) => (
            <circle key={x} cx={x} cy={y} r={r} />
          ))}
        </g>
      );
    case 'crest':
      return (
        <g>
          <path d="M42 27C36 10 48 0 60 2C54 8 62 12 58 26Z" fill={hair} />
          <path d="M31 34C32 24 38 22 44 24M69 34C68 24 62 22 57 24" fill="none" stroke={hair} strokeWidth="3" />
        </g>
      );
    case 'fronds':
      return <path d="M30 34C32 16 44 20 50 8C56 20 68 16 70 34C62 26 56 28 50 24C44 28 38 26 30 34Z" fill={hair} />;
    case 'hood':
      return <path d="M50 10C28 10 26 36 27 50C22 30 26 8 50 7C74 8 78 30 73 50C74 36 72 10 50 10Z" fill={shade(hair, 0.35)} />;
    case 'bald':
      return <path d="M40 22C46 18 54 18 60 21" fill="none" stroke="rgb(255 255 255 / 0.4)" strokeWidth="2.5" />;
  }
}

function Feature({ feature, eyes, hair, skin }: Look) {
  switch (feature) {
    case 'scar':
      return <path d="M60 32L66 52M59 40L66 38M62 47L68 45" fill="none" stroke={shade(skin, 0.5)} strokeWidth="1.8" />;
    case 'visor':
      return (
        <g>
          <path d="M28 40L72 40L69 51L55 52L50 48L45 52L31 51Z" fill={eyes} />
          <path d="M33 43L48 43L44 47L34 47Z" fill="rgb(255 255 255 / 0.6)" stroke="none" />
        </g>
      );
    case 'beard':
      return <path d="M30 54C31 76 42 84 50 84C58 84 69 76 70 54C66 64 60 62 50 62C40 62 34 64 30 54ZM43 67C47 65 53 65 57 67C54 70 46 70 43 67Z" fill={shade(hair, 0.1)} fillRule="evenodd" />;
    case 'goggles':
      return (
        <g>
          <path d="M28 27L72 27" stroke={INK} strokeWidth="5" />
          <circle cx="40" cy="27" r="8" fill={eyes} />
          <circle cx="60" cy="27" r="8" fill={eyes} />
          <path d="M36 25L42 22M56 25L62 22" stroke="rgb(255 255 255 / 0.75)" strokeWidth="2.4" fill="none" />
        </g>
      );
    case 'markings':
      return <path d="M50 24L50 36M33 56L42 60M34 61L41 64M67 56L58 60M66 61L59 64" fill="none" stroke={eyes} strokeWidth="2.4" />;
    case 'mask':
      return (
        <g>
          <path d="M31 56L50 52L69 56L64 76L50 84L36 76Z" fill={shade(eyes, 0.45)} />
          <path d="M43 66L43 76M50 64L50 78M57 66L57 76" stroke={INK} strokeWidth="2.2" />
        </g>
      );
    case 'monocle':
      return (
        <g>
          <circle cx="60" cy="45" r="8" fill={eyes} fillOpacity="0.75" />
          <path d="M68 47L74 50L74 36" fill="none" strokeWidth="2.4" />
        </g>
      );
    case 'lines':
      return <path d="M34 53L39 56M66 53L61 56M42 72L40 67M58 72L60 67M44 30L56 30" fill="none" stroke={shade(skin, 0.4)} strokeWidth="1.5" />;
    case 'none':
      return null;
  }
}

/** A bust drawn from a character's data: flat colour, one shadow shape, black ink. */
export function Portrait({ who, size = 88 }: { who: string; size?: number }) {
  if (!characters.has(who)) return null;
  const c = characters.get(who);
  const { portrait: look } = c;
  const { slots } = factions.get(c.faction).livery;
  const suit = slots.secondary.base;
  const chin = 74 + look.jaw * 9;
  const wide = 15 + look.jaw * 7;
  const face = `M29 38C29 22 71 22 71 38C72 50 ${50 + wide + 3} 60 ${50 + wide} 67C${50 + wide - 4} ${chin - 2} 56 ${chin} 50 ${chin}C44 ${chin} ${50 - wide + 4} ${chin - 2} ${50 - wide} 67C${50 - wide - 3} 60 28 50 29 38Z`;
  const tilt = look.brow * 3;
  const masked = look.feature === 'visor';
  const id = `clip-${c.id}`;
  return (
    <svg className="portrait" viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={c.name}>
      <rect width="100" height="100" fill={shade(suit, 0.62)} />
      <path d="M0 100L58 0L100 0L100 100Z" fill={shade(suit, 0.42)} />
      <g stroke={INK} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
        <Back {...look} />
        <path d="M4 104C6 88 24 84 38 80L62 80C76 84 94 88 96 104Z" fill={suit} />
        <path d="M37 78L50 92L63 78L66 84L52 102L48 102L34 84Z" fill={slots.primary.base} />
        <path d="M18 90L28 87L30 96L20 99Z" fill={slots.accent.base} />
        <path d="M40 66L40 82L50 91L60 82L60 66Z" fill={shade(look.skin, 0.25)} />
        <clipPath id={id}>
          <path d={face} />
        </clipPath>
        <path d={face} fill={look.skin} />
        <g clipPath={`url(#${id})`} stroke="none">
          <path d="M66 18C58 36 66 54 57 66C55 74 52 80 48 90L90 90L90 18Z" fill={shade(look.skin, 0.26)} />
        </g>
        <path d={face} fill="none" />
        {!masked && (
          <g>
            <path d="M35 45C38 41 44 41 46 45C43 48 38 48 35 45Z" fill="#fff" strokeWidth="1.6" />
            <path d="M54 45C56 41 62 41 65 45C62 48 57 48 54 45Z" fill="#fff" strokeWidth="1.6" />
            <circle cx="41" cy="44.6" r="2.5" fill={look.eyes} strokeWidth="1.4" />
            <circle cx="59" cy="44.6" r="2.5" fill={look.eyes} strokeWidth="1.4" />
            <path d={`M34 ${38 - tilt}L46 ${38 + tilt}M54 ${38 + tilt}L66 ${38 - tilt}`} fill="none" strokeWidth="3.2" stroke={look.style === 'bald' || look.style === 'hood' ? shade(look.skin, 0.55) : shade(look.hair, 0.45)} />
          </g>
        )}
        <path d="M51 46L54 57L49 58" fill="none" strokeWidth="1.8" />
        <path d={`M43 ${67 + tilt * 0.3}C47 ${68.5 - tilt * 0.4} 53 ${68.5 - tilt * 0.4} 57 ${66.5 + tilt * 0.3}`} fill="none" strokeWidth="2.2" />
        <Front {...look} />
        <Feature {...look} />
      </g>
    </svg>
  );
}
