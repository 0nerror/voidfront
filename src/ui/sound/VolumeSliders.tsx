import { VOLUMES } from '@/data/sound';
import { usePreferences } from '@/stores/preferences';
import { Slider } from '@/ui/controls';

const LABELS: Record<(typeof VOLUMES)[number], string> = {
  master: 'Master', music: 'Music', engines: 'Engines', weapons: 'Weapons', explosions: 'Explosions', environment: 'Environment', comms: 'Communications', interface: 'Interface',
};

/** Every volume the mixer has. */
export function VolumeSliders() {
  const volumes = usePreferences((s) => s.prefs.volumes);
  const set = usePreferences((s) => s.set);
  return VOLUMES.map((key) => <Slider key={key} label={LABELS[key]} value={volumes[key]} min={0} max={1} onChange={(v) => set({ volumes: { ...volumes, [key]: v } })} />);
}
