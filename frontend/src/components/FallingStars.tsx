import React, { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';

interface Star {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  tailDuration: number;
  age: number;
  ttl: number;
  maxAlpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  rgb: string;
  coreRgb: string;
}

const DARK_PALETTE = [
  { rgb: '147, 197, 253', coreRgb: '255, 255, 255' }, // Soft electric blue + white core
  { rgb: '96, 165, 250', coreRgb: '239, 246, 255' },  // Electric blue
  { rgb: '103, 232, 249', coreRgb: '255, 255, 255' }, // Cyan starlight
  { rgb: '226, 232, 240', coreRgb: '255, 255, 255' }, // Pure silver-white
];

const LIGHT_PALETTE = [
  { rgb: '37, 99, 235', coreRgb: '96, 165, 250' },    // Vivid electric blue
  { rgb: '14, 165, 233', coreRgb: '125, 211, 252' },  // Sky cyan
  { rgb: '79, 70, 229', coreRgb: '129, 140, 248' },   // Crisp indigo
  { rgb: '59, 130, 246', coreRgb: '191, 219, 254' },  // Azure starlight
];

export const FallingStars: React.FC = () => {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const starsRef = useRef<Star[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastScrollYRef = useRef<number>(typeof window !== 'undefined' ? window.scrollY : 0);
  const lastSpawnTimeRef = useRef<number>(0);
  const scrollAccumRef = useRef<number>(0);
  const viewportRef = useRef<{ width: number; height: number; dpr: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
    dpr: 1,
  });
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        starsRef.current = [];
        ctx.clearRect(0, 0, viewportRef.current.width, viewportRef.current.height);
      }
    };
    motionQuery.addEventListener('change', handleMotionChange);

    const updateCanvasSize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      viewportRef.current = { width, height, dpr };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    updateCanvasSize();
    lastScrollYRef.current = Math.max(0, window.scrollY);

    const spawnStars = (count: number) => {
      const { width, height } = viewportRef.current;
      const isMobile = width < 640;
      const maxStars = isMobile ? 16 : 28;
      const palette = themeRef.current === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
      const baseSpeed = Math.max(125, Math.min(230, height * 0.28));

      for (let i = 0; i < count; i++) {
        if (starsRef.current.length >= maxStars) break;
        const swatch = palette[Math.floor(Math.random() * palette.length)];
        const radius = isMobile ? 1.2 + Math.random() * 1.2 : 1.3 + Math.random() * 1.5;

        starsRef.current.push({
          x: 16 + Math.random() * Math.max(40, width - 32),
          y: -6 - Math.random() * 14,
          vx: (Math.random() - 0.5) * 34,
          vy: baseSpeed * (0.8 + Math.random() * 0.65),
          radius,
          tailDuration: 0.14 + Math.random() * 0.12,
          age: 0,
          ttl: 1.65 + Math.random() * 1.15,
          maxAlpha: themeRef.current === 'dark' ? 0.58 + Math.random() * 0.28 : 0.45 + Math.random() * 0.25,
          twinklePhase: Math.random() * Math.PI * 2,
          twinkleSpeed: 5 + Math.random() * 5,
          rgb: swatch.rgb,
          coreRgb: swatch.coreRgb,
        });
      }
    };

    const drawLoop = (now: number) => {
      const stars = starsRef.current;
      if (stars.length === 0 || document.hidden) {
        rafRef.current = null;
        if (stars.length === 0) {
          ctx.clearRect(0, 0, viewportRef.current.width, viewportRef.current.height);
        }
        return;
      }

      const dt = lastFrameRef.current ? Math.min((now - lastFrameRef.current) / 1000, 0.05) : 0.016;
      lastFrameRef.current = now;

      const { width, height } = viewportRef.current;
      ctx.clearRect(0, 0, width, height);

      const alive: Star[] = [];

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.age += dt;
        if (s.age >= s.ttl) continue;

        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy *= 1 + 0.12 * dt; // Gentle acceleration as it falls
        s.twinklePhase += s.twinkleSpeed * dt;

        const life = s.age / s.ttl;
        const fadeIn = Math.min(1, life / 0.12);
        const fadeOut = life > 0.52 ? Math.pow(1 - (life - 0.52) / 0.48, 1.55) : 1;
        const bottomEdgeFade = Math.max(0, Math.min(1, (height * 0.92 - s.y) / (height * 0.22)));
        const twinkle = 0.85 + 0.15 * Math.sin(s.twinklePhase);
        const alpha = s.maxAlpha * fadeIn * fadeOut * bottomEdgeFade * twinkle;

        if (s.y > height + 30 || (life > 0.15 && alpha <= 0.005)) continue;

        alive.push(s);

        const scale = 0.65 + 0.35 * fadeOut;
        const r = s.radius * scale;

        // Tapered glowing tail
        const tailX = s.x - s.vx * s.tailDuration;
        const tailY = s.y - s.vy * s.tailDuration;
        const tailGrad = ctx.createLinearGradient(tailX, tailY, s.x, s.y);
        tailGrad.addColorStop(0, `rgba(${s.rgb}, 0)`);
        tailGrad.addColorStop(1, `rgba(${s.rgb}, ${(alpha * 0.52).toFixed(3)})`);

        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(s.x, s.y);
        ctx.strokeStyle = tailGrad;
        ctx.lineWidth = Math.max(1, r * 1.15);
        ctx.lineCap = 'round';
        ctx.stroke();

        // Soft radial halo
        const glowRadius = r * 4.4;
        const glowGrad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glowRadius);
        glowGrad.addColorStop(0, `rgba(${s.coreRgb}, ${(alpha * 0.9).toFixed(3)})`);
        glowGrad.addColorStop(0.32, `rgba(${s.rgb}, ${(alpha * 0.48).toFixed(3)})`);
        glowGrad.addColorStop(1, `rgba(${s.rgb}, 0)`);

        ctx.beginPath();
        ctx.arc(s.x, s.y, glowRadius, 0, Math.PI * 2);
        ctx.fillStyle = glowGrad;
        ctx.fill();

        // Crisp star core
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(0.9, r * 0.85), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.coreRgb}, ${Math.min(1, alpha * 1.15).toFixed(3)})`;
        ctx.fill();

        // Subtle 4-point star sparkle on larger stars
        if (s.radius > 1.85 && alpha > 0.15) {
          const flare = r * 3.1;
          ctx.beginPath();
          ctx.moveTo(s.x - flare, s.y);
          ctx.lineTo(s.x + flare, s.y);
          ctx.moveTo(s.x, s.y - flare);
          ctx.lineTo(s.x, s.y + flare);
          ctx.strokeStyle = `rgba(${s.coreRgb}, ${(alpha * 0.45).toFixed(3)})`;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }

      starsRef.current = alive;
      if (alive.length > 0) {
        rafRef.current = window.requestAnimationFrame(drawLoop);
      } else {
        rafRef.current = null;
        ctx.clearRect(0, 0, width, height);
      }
    };

    const ensureLoop = () => {
      if (rafRef.current === null && starsRef.current.length > 0 && !document.hidden) {
        lastFrameRef.current = performance.now();
        rafRef.current = window.requestAnimationFrame(drawLoop);
      }
    };

    const handleScroll = () => {
      const currentY = Math.max(0, window.scrollY);
      const delta = currentY - lastScrollYRef.current;
      lastScrollYRef.current = currentY;

      if (reducedMotion || delta <= 0 || document.hidden) return;

      scrollAccumRef.current += delta;
      const now = performance.now();
      const isMobile = viewportRef.current.width < 640;
      const minInterval = isMobile ? 60 : 45;
      const threshold = isMobile ? 16 : 12;

      if (scrollAccumRef.current >= threshold && now - lastSpawnTimeRef.current >= minInterval) {
        const count = Math.min(isMobile ? 2 : 3, Math.max(1, Math.floor(scrollAccumRef.current / 35)));
        scrollAccumRef.current = 0;
        lastSpawnTimeRef.current = now;
        spawnStars(count);
        ensureLoop();
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      } else if (starsRef.current.length > 0) {
        ensureLoop();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', updateCanvasSize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      motionQuery.removeEventListener('change', handleMotionChange);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', updateCanvasSize);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30"
    />
  );
};
