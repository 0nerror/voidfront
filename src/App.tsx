import { useState } from 'react';
import { FlightScreen } from '@/ui/flight/FlightScreen';
import { LabScreen } from '@/ui/lab/LabScreen';
import { SoundRoom } from '@/ui/sound/SoundRoom';

type Screen = 'flight' | 'lab' | 'sound';

function first(): Screen {
  const params = new URLSearchParams(location.search);
  return params.has('lab') ? 'lab' : params.has('sound') ? 'sound' : 'flight';
}

/** One screen at a time, each owning its engine, so only one WebGL context and one mixer are ever alive. */
export function App() {
  const [screen, setScreen] = useState<Screen>(first);
  const home = () => setScreen('flight');
  return (
    <main>
      {screen === 'lab' && <LabScreen onExit={home} />}
      {screen === 'sound' && <SoundRoom onExit={home} />}
      {screen === 'flight' && <FlightScreen onLab={() => setScreen('lab')} onSound={() => setScreen('sound')} />}
    </main>
  );
}
