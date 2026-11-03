import { useEffect, useRef, type MutableRefObject } from 'react';

// Animated particle sphere for the AI assistant. It breathes slowly when idle,
// swells with the microphone level while listening and spins faster while the
// assistant is thinking. Purely decorative drawing on a canvas; the wrapping
// button carries the accessible name and the click action.

export type OrbMode = 'idle' | 'listening' | 'thinking';

interface Props {
  mode: OrbMode;
  level: MutableRefObject<number>;
  size?: number;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  onClick?: () => void;
}

const POINTS = 720;

export function VoiceOrb({ mode, level, size = 220, label, pressed, disabled, className, onClick }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const el = canvas.current;
    if (!el || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) return;
    const context = el.getContext('2d');
    if (!context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    el.width = size * ratio;
    el.height = size * ratio;
    context.scale(ratio, ratio);

    // Evenly spread points on a sphere (Fibonacci lattice), each with its own phase.
    const golden = Math.PI * (3 - Math.sqrt(5));
    const points = Array.from({ length: POINTS }, (_, i) => {
      const y = 1 - (i / (POINTS - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const theta = golden * i;
      return { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r, phase: Math.random() * Math.PI * 2 };
    });

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const centre = size / 2;
    const base = size * 0.32;
    let angle = 0;
    let energy = 0;
    let frame = 0;

    const draw = (time: number) => {
      const t = time / 1000;
      const current = modeRef.current;
      const target = current === 'listening' ? 0.25 + level.current * 1.6 : current === 'thinking' ? 0.55 : 0.12;
      energy += (target - energy) * 0.08;
      angle += current === 'thinking' ? 0.022 : 0.006 + energy * 0.01;

      context.clearRect(0, 0, size, size);
      // Soft glow behind the sphere.
      const glow = context.createRadialGradient(centre, centre, base * 0.2, centre, centre, base * (1.7 + energy * 0.4));
      glow.addColorStop(0, `rgba(138, 127, 214, ${0.30 + energy * 0.25})`);
      glow.addColorStop(0.55, `rgba(111, 179, 163, ${0.14 + energy * 0.12})`);
      glow.addColorStop(1, 'rgba(111, 179, 163, 0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, size, size);

      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      const tilt = 0.35, cosT = Math.cos(tilt), sinT = Math.sin(tilt);
      for (const p of points) {
        const wobble = 1 + Math.sin(t * (1.6 + energy * 3) + p.phase) * (0.02 + energy * 0.09) + Math.sin(t * 0.8) * 0.015;
        // rotate around Y, then tilt around X
        const x1 = p.x * cosA - p.z * sinA;
        const z1 = p.x * sinA + p.z * cosA;
        const y2 = p.y * cosT - z1 * sinT;
        const z2 = p.y * sinT + z1 * cosT;
        const radius = base * wobble;
        const perspective = 2.6 / (2.6 + z2);
        const sx = centre + x1 * radius * perspective;
        const sy = centre + y2 * radius * perspective;
        const depth = (z2 + 1) / 2; // 0 back .. 1 front
        const mix = (p.y + 1) / 2; // violet at the top, teal at the bottom
        const r = Math.round(111 + (138 - 111) * mix);
        const g = Math.round(179 + (127 - 179) * mix);
        const b = Math.round(163 + (214 - 163) * mix);
        context.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.25 + depth * 0.75})`;
        const dot = (0.7 + depth * 1.3) * (1 + energy * 0.4);
        context.fillRect(sx - dot / 2, sy - dot / 2, dot, dot);
      }
      if (!reduced) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [size, level]);

  const drawing = <canvas ref={canvas} aria-hidden="true" style={{ width: size, height: size, display: 'block' }} />;
  // Without an action the orb is pure decoration and stays out of the accessibility tree.
  if (!onClick) return <span className={className} aria-hidden="true" title={label} style={{ display: 'inline-block', width: size, height: size }}>{drawing}</span>;
  return <button type="button" className={className} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
    style={{ width: size, height: size }}>
    {drawing}
  </button>;
}
