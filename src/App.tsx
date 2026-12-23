import { useRef } from 'react';
import type { GraphicsLab } from '@/game/lab/GraphicsLab';
import { useLab } from '@/stores/labStore';
import { LabInterface } from '@/ui/lab/LabInterface';
import { LabViewport } from '@/ui/lab/LabViewport';

export function App() {
  const labRef = useRef<GraphicsLab>(null);
  const progress = useLab((s) => s.progress);
  const label = useLab((s) => s.progressLabel);
  const error = useLab((s) => s.error);
  return (
    <main>
      <LabViewport labRef={labRef} />
      {progress >= 1 && !error && <LabInterface labRef={labRef} />}
      {(progress < 1 || error) && (
        <div className="loading" role="status">
          <h1>Voidfront</h1>
          {error ? (
            <p>{error}</p>
          ) : (
            <>
              <div className="bar">
                <i style={{ transform: `scaleX(${progress})` }} />
              </div>
              <p>{label}</p>
            </>
          )}
        </div>
      )}
    </main>
  );
}
