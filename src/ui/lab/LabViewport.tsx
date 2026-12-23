import { useEffect, useRef, type RefObject } from 'react';
import { GraphicsLab } from '@/game/lab/GraphicsLab';
import { useLab } from '@/stores/labStore';

declare global {
  interface Window {
    /** Present only with ?capture, for scripted stills. */
    __voidfrontLab?: GraphicsLab;
  }
}

/** Mounts the engine on a canvas and forwards input. Renders once; the engine does the rest. */
export function LabViewport({ labRef }: { labRef: RefObject<GraphicsLab | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const params = new URLSearchParams(location.search);
    const capture = params.has('capture');
    const store = useLab.getState();
    store.setProgress(0, 'Starting');
    let live = true;
    let lab: GraphicsLab;
    try {
      lab = new GraphicsLab(
        canvas,
        store.settings,
        { onProgress: store.setProgress, onStats: store.setStats },
        capture ? { adaptive: false, nebulaSize: Number(params.get('nebula') ?? 768), shadowSize: 2048 } : {},
      );
    } catch (e) {
      store.setError(`This browser could not start WebGL 2. ${e instanceof Error ? e.message : ''}`);
      return;
    }
    labRef.current = lab;
    const resize = () => lab.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const unsubscribe = useLab.subscribe((s, prev) => {
      if (s.settings !== prev.settings) lab.apply(s.settings);
    });
    lab.load().then(
      () => {
        if (!live) return;
        if (capture) window.__voidfrontLab = lab;
        else lab.loop.start();
      },
      (e: unknown) => store.setError(e instanceof Error ? e.message : String(e)),
    );

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      lab.isDragging = true;
      pinch = spread();
    };
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) lab.drag(dx, dy);
      else {
        const now = spread();
        if (pinch > 0 && now > 0) lab.zoom(pinch / now);
        pinch = now;
      }
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      lab.isDragging = pointers.size > 0;
      pinch = spread();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      lab.zoom(Math.exp(e.deltaY * 0.0012));
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });

    return () => {
      live = false;
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      observer.disconnect();
      unsubscribe();
      lab.dispose();
      labRef.current = null;
    };
  }, [labRef]);

  return <canvas ref={canvasRef} className="viewport" aria-label="Voidfront graphics test scene. Drag to look around." />;
}
