import { useRef } from 'react';
import type { GraphicsLab } from '@/game/lab/GraphicsLab';
import { useLab } from '@/stores/labStore';
import { Loading } from '@/ui/Loading';
import { LabInterface } from './LabInterface';
import { LabViewport } from './LabViewport';

export function LabScreen({ onExit }: { onExit(): void }) {
  const labRef = useRef<GraphicsLab>(null);
  const progress = useLab((s) => s.progress);
  const label = useLab((s) => s.progressLabel);
  const error = useLab((s) => s.error);
  return (
    <>
      <LabViewport labRef={labRef} />
      {progress >= 1 && !error ? <LabInterface labRef={labRef} onExit={onExit} /> : <Loading progress={progress} label={label} error={error} />}
    </>
  );
}
