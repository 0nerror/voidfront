# Voidfront: The Shattered Gate

**[▶ Play Voidfront free in your browser](https://0nerror.github.io/voidfront/)**

A 3D space combat game drawn like an inked comic book, built with TypeScript, Three.js and React.
Four campaigns of six missions, one for each side of a war over a broken gate, with a squadron that remembers
what you did and six ways for it to end. Buy ships, fit them out, give your wing orders, and take warships apart
system by system. There is also a quick dogfight and a timed course. It runs offline once built, and saves in the
browser.

```bash
npm install
npm run dev
```

Needs Node.js 22 or newer and a browser with WebGL 2.

| | |
| --- | --- |
| Steer | Mouse, or arrow keys |
| Guns | Left mouse, or Space |
| Missile | Right mouse, or F. Z changes type |
| Flare | Middle mouse, or G |
| Target | T for the one ahead, Tab for the next. Y steps through the systems of a large ship |
| Orders to your wing | 1 attack my target, 2 cover me, 3 fight at will, 4 report, 5 go home |
| Throttle | W / S, or mouse wheel |
| Roll, yaw | Q / E, A / D |
| Boost, glide | Hold Left Shift, hold C |
| Cockpit view | V |
| Pause | Esc or P |

Out of missiles near a friendly carrier? Keep close beside it for three seconds to rearm.

Gamepads and touch also work, and every control can be changed in the options.

Sound: wear headphones if you can. Eight volumes are in the options, and the sound room on the title screen plays everything
in the game on demand.

- [DEVELOPMENT.md](DEVELOPMENT.md): architecture, decisions, how to add content
- [GAME_DESIGN.md](GAME_DESIGN.md): design notes. **Contains story spoilers.**
- [CHANGELOG.md](CHANGELOG.md)
- [Sound credits](tools/audio/SOURCES.md): recordings are public domain; the ship's voice is synthetic

## License

Free to play, use, copy, share and change, for anything noncommercial. **You may not sell the game or use it to make money.** If you share a copy, include the license or a link to it, and keep the copyright notice.

Copyright 2026 0nerror. [PolyForm Noncommercial License 1.0.0](LICENSE.txt). Libraries, fonts and sound recordings are other people's work under [their own free licenses](THIRD-PARTY.txt), and are not covered by this license.
