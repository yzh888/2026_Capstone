// Lightweight confetti burst for success moments (payment completed, booking
// confirmed, review submitted). Draws on a temporary full-screen canvas that
// ignores pointer events and removes itself when done. Skipped when the user
// prefers reduced motion or the browser has no canvas support.

const COLORS = ['#356c63', '#6fb3a3', '#f2c14e', '#f28c6b', '#8a7fd6', '#4fa3d9'];

interface Piece {
  x: number; y: number; vx: number; vy: number;
  size: number; rotation: number; spin: number; color: string; shape: 'rect' | 'circle';
}

let running = false;

export function celebrate(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || running) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext?.('2d');
  if (!context) return;
  running = true;

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '9999',
  });
  document.body.appendChild(canvas);
  context.scale(ratio, ratio);

  // Two bursts from the lower left and lower right corners, aimed inwards.
  const pieces: Piece[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 90; i += 1) {
      const angle = (-Math.PI / 2) + side * (-0.25 - Math.random() * 0.55);
      const speed = 9 + Math.random() * 9;
      pieces.push({
        x: side < 0 ? width * 0.08 : width * 0.92,
        y: height * 0.95,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 6,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.3,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        shape: Math.random() < 0.7 ? 'rect' : 'circle',
      });
    }
  }

  const started = performance.now();
  const duration = 2600;
  const frame = (now: number) => {
    const elapsed = now - started;
    context.clearRect(0, 0, width, height);
    const fade = elapsed > duration - 600 ? Math.max(0, (duration - elapsed) / 600) : 1;
    for (const p of pieces) {
      p.vy += 0.32; // gravity
      p.vx *= 0.985; // air drag
      p.vy *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rotation += p.spin;
      context.save();
      context.globalAlpha = fade;
      context.translate(p.x, p.y);
      context.rotate(p.rotation);
      context.fillStyle = p.color;
      if (p.shape === 'rect') context.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      else { context.beginPath(); context.arc(0, 0, p.size / 3, 0, Math.PI * 2); context.fill(); }
      context.restore();
    }
    if (elapsed < duration) requestAnimationFrame(frame);
    else { canvas.remove(); running = false; }
  };
  requestAnimationFrame(frame);
}
