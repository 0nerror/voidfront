import { useEffect, useState, type RefObject } from 'react';
import { FlightGame, type FlightSettings } from '@/game/flight/FlightGame';
import { instantAction } from '@/game/career/sortie';
import { useCareer } from '@/stores/careerStore';
import { useFlight } from '@/stores/flightStore';
import { captureKit } from './capture';
import { usePreferences, type Preferences } from '@/stores/preferences';

const toSettings = ({ bindings, sensitivity, invertPitch, recentre, autoLevel, view, shake, supersample, volumes, cinematics }: Preferences): FlightSettings => ({
  bindings, sensitivity, invertPitch, recentre, autoLevel, view, shake, supersample, volumes, cinematics,
});

/** Creates the engine for a canvas, wires it to the stores, and tears it down again. */
export function useFlightGame(canvasRef: RefObject<HTMLCanvasElement | null>): FlightGame | null {
  const [game, setGame] = useState<FlightGame | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const params = new URLSearchParams(location.search);
    const capture = params.has('capture');
    const preferences = usePreferences.getState();
    useFlight.setState({ progress: 0, progressLabel: 'Starting', error: null, notice: null, result: null, line: null, reading: null, phase: 'loading', stats: null });
    const fail = (error: string) => useFlight.setState({ error });
    let engine: FlightGame;
    try {
      engine = new FlightGame(
        canvas,
        instantAction((capture && params.get('sector')) || 'ambush-belt', 'normal'),
        toSettings(preferences.prefs),
        () => usePreferences.getState().prefs.best,
        {
          onProgress: (progress, progressLabel) => useFlight.setState({ progress, progressLabel }),
          onPhase: (phase) => useFlight.setState(phase === 'loading' ? { phase, line: null, notice: null } : { phase }),
          onView: (view) => preferences.set({ view }),
          onNotice: (notice) => useFlight.setState({ notice }),
          onBest: (sector, splits) => preferences.set({ best: { ...usePreferences.getState().prefs.best, [sector]: splits } }),
          onResult: (sector, difficulty, result) => {
            const { clears } = usePreferences.getState().prefs;
            const previous = clears[sector]?.[difficulty];
            const record = result.won && (previous === undefined || result.time < previous);
            if (record) preferences.set({ clears: { ...clears, [sector]: { ...clears[sector], [difficulty]: result.time } } });
            useFlight.setState({ result: { ...result, sector, difficulty, record } });
          },
          onMission: (result) => {
            void useCareer.getState().close(result);
            useFlight.setState({ result: null, line: null });
          },
          onLine: (line) => useFlight.setState({ line }),
          onRecite: (reading) => useFlight.setState({ reading }),
          onTrouble: fail,
          onStats: (stats) => useFlight.setState({ stats }),
        },
        capture ? { adaptive: false, nebulaSize: Number(params.get('nebula') ?? 768) } : {},
      );
    } catch (e) {
      fail(`This browser could not start WebGL 2. ${e instanceof Error ? e.message : ''}`);
      return;
    }
    const resize = () => engine.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const unsubscribe = usePreferences.subscribe((s) => engine.apply(toSettings(s.prefs)));
    let live = true;
    engine.load().then(
      () => {
        if (!live) return;
        if (capture) Object.assign(window, { __voidfront: engine, __kit: captureKit });
        else engine.loop.start();
        setGame(engine);
      },
      (e: unknown) => live && fail(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
      observer.disconnect();
      unsubscribe();
      engine.dispose();
      setGame(null);
    };
  }, [canvasRef]);

  return game;
}
