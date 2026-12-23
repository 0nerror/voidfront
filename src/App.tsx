import { useState } from 'react';
import { FlightScreen } from '@/ui/flight/FlightScreen';
import { LabScreen } from '@/ui/lab/LabScreen';

type Screen = 'flight' | 'lab';

/** One screen at a time, each owning its engine, so only one WebGL context is ever alive. */
export function App() {
  const [screen, setScreen] = useState<Screen>(() => (new URLSearchParams(location.search).has('lab') ? 'lab' : 'flight'));
  return <main>{screen === 'lab' ? <LabScreen onExit={() => setScreen('flight')} /> : <FlightScreen onLab={() => setScreen('lab')} />}</main>;
}
