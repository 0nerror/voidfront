import { useEffect, useState, type RefObject } from 'react';
import { FlightGame, type FlightSettings } from '@/game/flight/FlightGame';
import { useFlight } from '@/stores/flightStore';
import { usePreferences, type Preferences } from '@/stores/preferences';

declare global {
  interface Window {
    /** Present only with ?capture, for scripted stills and tests. */
    __voidfront?: FlightGame;
  }
}

export const SECTOR = 'inner-approach';
export const SHIP = 'tcn-halberd';

const toSettings = ({ bindings, sensitivity, invertPitch, recentre, autoLevel, view, shake, supersample }: Preferences): FlightSettings => ({
  bindings, sensitivity, invertPitch, recentre, autoLevel, view, shake, supersample,
});

/** Creates the engine for a canvas, wires it to the stores, and tears it down again. */
export function useFlightGame(canvasRef: RefObject<HTMLCanvasElement | null>): FlightGame | null {
  const [game, setGame] = useState<FlightGame | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const params = new URLSearchParams(location.search);
    const capture = params.has('capture');
    const preferences = usePreferences.getState();
    useFlight.setState({ progress: 0, progressLabel: 'Starting', error: null, notice: null, phase: 'title', stats: null });
    const fail = (error: string) => useFlight.setState({ error });
    let engine: FlightGame;
    try {
      engine = new FlightGame(
        canvas,
        SECTOR,
        SHIP,
        toSettings(preferences.prefs),
        preferences.prefs.best[SECTOR] ?? null,
        {
          onProgress: (progress, progressLabel) => useFlight.setState({ progress, progressLabel }),
          onPhase: (phase) => useFlight.setState({ phase }),
          onView: (view) => preferences.set({ view }),
          onNotice: (notice) => useFlight.setState({ notice }),
          onBest: (splits) => preferences.set({ best: { ...usePreferences.getState().prefs.best, [SECTOR]: splits } }),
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
        if (capture) window.__voidfront = engine;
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
