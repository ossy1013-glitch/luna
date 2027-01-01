import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cake,
  Crown,
  Gift,
  Heart,
  PartyPopper,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

// Strictly active for 24 hours from deployment (2027-01-01 01:54 PST -> 2027-01-02 01:54 PST)
const BIRTHDAY_START_MS = Date.parse('2027-01-01T09:54:00Z');
const BIRTHDAY_DURATION_MS = 24 * 60 * 60 * 1000;
const BIRTHDAY_END_MS = BIRTHDAY_START_MS + BIRTHDAY_DURATION_MS;

type CelebrationPhase = 'malika' | 'tada' | 'koooky';

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  color: string;
  rotation: number;
  vr: number;
  gravity: number;
  drag: number;
  opacity: number;
  decay: number;
  shape: 'rect' | 'circle' | 'ribbon';
  wobble: number;
  wobbleSpeed: number;
}

interface SparkleStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

interface BalloonSpec {
  id: number;
  leftClass: string;
  color: string;
  highlight: string;
  delay: number;
  duration: number;
  sizeClass: string;
  driftX: number;
}

const CONFETTI_COLORS = [
  '#FCD34D', // gold
  '#F472B6', // pink
  '#FB7185', // rose
  '#C084FC', // lavender
  '#38BDF8', // sky
  '#FEF08A', // champagne
  '#F9A8D4', // blush
  '#34D399', // mint
  '#FFFFFF', // white sparkle
];

const BALLOONS: BalloonSpec[] = [
  { id: 1, leftClass: 'left-[4%]', color: '#EC4899', highlight: '#F9A8D4', delay: 0.0, duration: 7.4, sizeClass: 'w-14 h-18', driftX: 18 },
  { id: 2, leftClass: 'left-[13%]', color: '#F59E0B', highlight: '#FDE68A', delay: 0.6, duration: 8.6, sizeClass: 'w-12 h-16', driftX: -14 },
  { id: 3, leftClass: 'left-[24%]', color: '#A855F7', highlight: '#E9D5FF', delay: 1.2, duration: 7.8, sizeClass: 'w-11 h-14', driftX: 12 },
  { id: 4, leftClass: 'left-[74%]', color: '#FB7185', highlight: '#FECDD3', delay: 0.3, duration: 8.2, sizeClass: 'w-12 h-16', driftX: -18 },
  { id: 5, leftClass: 'left-[84%]', color: '#FBBF24', highlight: '#FEF08A', delay: 0.9, duration: 7.2, sizeClass: 'w-14 h-18', driftX: 14 },
  { id: 6, leftClass: 'left-[92%]', color: '#38BDF8', highlight: '#BAE6FD', delay: 1.6, duration: 8.9, sizeClass: 'w-11 h-14', driftX: -12 },
];

const AMBIENT_SPARKLES = [
  { id: 1, pos: 'top-[12%] left-[10%]', delay: 0.2, size: 'w-5 h-5' },
  { id: 2, pos: 'top-[18%] right-[12%]', delay: 0.9, size: 'w-6 h-6' },
  { id: 3, pos: 'top-[38%] left-[7%]', delay: 1.5, size: 'w-4 h-4' },
  { id: 4, pos: 'top-[44%] right-[8%]', delay: 0.4, size: 'w-5 h-5' },
  { id: 5, pos: 'bottom-[22%] left-[14%]', delay: 1.1, size: 'w-4 h-4' },
  { id: 6, pos: 'bottom-[26%] right-[15%]', delay: 0.6, size: 'w-5 h-5' },
  { id: 7, pos: 'top-[10%] left-[48%]', delay: 1.8, size: 'w-4 h-4' },
  { id: 8, pos: 'bottom-[18%] right-[40%]', delay: 1.3, size: 'w-4 h-4' },
];

function isWithinBirthdayWindow(now = Date.now()): boolean {
  return now >= BIRTHDAY_START_MS && now < BIRTHDAY_END_MS;
}

function formatRemaining(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalMinutes = Math.floor(clamped / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${Math.max(1, minutes)}m left`;
  }
  return `${hours}h ${minutes.toString().padStart(2, '0')}m left`;
}

function playTadaFanfare(ctxRef: { current: AudioContext | null }): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    // Bright upbeat two-step "Ta-da!" fanfare (G4 -> C5/E5/G5/C6 chord shimmer)
    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      gainPeak: number,
      type: OscillatorType = 'triangle',
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
    };

    // "Ta-" pickup
    playTone(392.0, 0.0, 0.16, 0.08, 'triangle'); // G4
    playTone(523.25, 0.0, 0.16, 0.05, 'sine'); // C5

    // "-DA!" celebratory major chord flourish
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, idx) => {
      playTone(f, 0.16 + idx * 0.028, 0.85, idx === 3 ? 0.09 : 0.065, idx % 2 === 0 ? 'triangle' : 'sine');
    });

    // Sparkle bell accents
    playTone(1318.51, 0.32, 0.55, 0.04, 'sine'); // E6
    playTone(1567.98, 0.42, 0.65, 0.035, 'sine'); // G6
  } catch {
    // Ignore Web Audio autoplay/platform restrictions cleanly
  }
}

export function BirthdayOverlay() {
  const [visible, setVisible] = useState<boolean>(() => isWithinBirthdayWindow());
  const [phase, setPhase] = useState<CelebrationPhase>('malika');
  const [runId, setRunId] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [remainingText, setRemainingText] = useState(() =>
    formatRemaining(BIRTHDAY_END_MS - Date.now()),
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const confettiRef = useRef<ConfettiPiece[]>([]);
  const sparklesRef = useRef<SparkleStar[]>([]);
  const burstRef = useRef<{
    center: (count?: number) => void;
    cannons: () => void;
    shower: (count?: number) => void;
  } | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Enforce hard 24-hour auto-expiration even if the tab stays open
  useEffect(() => {
    if (!visible) return;
    const msLeft = BIRTHDAY_END_MS - Date.now();
    if (msLeft <= 0) {
      setVisible(false);
      return;
    }

    const expireTimer = window.setTimeout(() => {
      setVisible(false);
    }, Math.min(msLeft, 2147483647));

    const countdownInterval = window.setInterval(() => {
      const left = BIRTHDAY_END_MS - Date.now();
      if (left <= 0) {
        setVisible(false);
      } else {
        setRemainingText(formatRemaining(left));
      }
    }, 30000);

    return () => {
      window.clearTimeout(expireTimer);
      window.clearInterval(countdownInterval);
    };
  }, [visible]);

  // Escape key closes overlay
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setVisible(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  // Lightweight 60fps confetti & sparkle canvas engine
  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const pickColor = () => CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
    const pickShape = (): ConfettiPiece['shape'] => {
      const r = Math.random();
      if (r < 0.5) return 'rect';
      if (r < 0.8) return 'ribbon';
      return 'circle';
    };

    const spawnBurst = (originX: number, originY: number, count: number, angleCenter: number, spread: number, speedMin: number, speedMax: number) => {
      for (let i = 0; i < count; i += 1) {
        const angle = angleCenter + (Math.random() - 0.5) * spread;
        const speed = speedMin + Math.random() * (speedMax - speedMin);
        confettiRef.current.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          width: 6 + Math.random() * 8,
          height: 4 + Math.random() * 6,
          color: pickColor(),
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.28,
          gravity: 0.14 + Math.random() * 0.08,
          drag: 0.985,
          opacity: 1,
          decay: 0.0028 + Math.random() * 0.0028,
          shape: pickShape(),
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.06 + Math.random() * 0.09,
        });
      }

      const starCount = Math.floor(count * 0.35);
      for (let i = 0; i < starCount; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.5 + Math.random() * 5.5;
        sparklesRef.current.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2 + Math.random() * 4.5,
          color: Math.random() > 0.4 ? '#FEF08A' : '#FFFFFF',
          alpha: 1,
          life: 0,
          maxLife: 45 + Math.random() * 35,
        });
      }
    };

    burstRef.current = {
      center: (count = 100) => {
        spawnBurst(width * 0.5, height * 0.45, count, -Math.PI / 2, Math.PI * 2, 3.5, 11.5);
      },
      cannons: () => {
        spawnBurst(0, height * 0.72, 95, -Math.PI * 0.32, Math.PI * 0.34, 9, 17);
        spawnBurst(width, height * 0.72, 95, -Math.PI * 0.68, Math.PI * 0.34, 9, 17);
        spawnBurst(width * 0.5, height * 0.38, 70, -Math.PI / 2, Math.PI * 1.9, 4, 12);
      },
      shower: (count = 14) => {
        for (let i = 0; i < count; i += 1) {
          confettiRef.current.push({
            x: Math.random() * width,
            y: -16 - Math.random() * 40,
            vx: (Math.random() - 0.5) * 2.2,
            vy: 1.8 + Math.random() * 2.2,
            width: 5 + Math.random() * 7,
            height: 4 + Math.random() * 5,
            color: pickColor(),
            rotation: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 0.14,
            gravity: 0.04,
            drag: 0.996,
            opacity: 0.95,
            decay: 0.0022,
            shape: pickShape(),
            wobble: Math.random() * Math.PI * 2,
            wobbleSpeed: 0.05 + Math.random() * 0.06,
          });
        }
      },
    };

    const drawStar = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const outerAngle = (i * Math.PI) / 2;
        const innerAngle = outerAngle + Math.PI / 4;
        if (i === 0) {
          ctx.moveTo(Math.cos(outerAngle) * r * 2, Math.sin(outerAngle) * r * 2);
        } else {
          ctx.lineTo(Math.cos(outerAngle) * r * 2, Math.sin(outerAngle) * r * 2);
        }
        ctx.lineTo(Math.cos(innerAngle) * r * 0.55, Math.sin(innerAngle) * r * 0.55);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const tick = () => {
      ctx.clearRect(0, 0, width, height);

      const pieces = confettiRef.current;
      for (let i = pieces.length - 1; i >= 0; i -= 1) {
        const p = pieces[i];
        p.wobble += p.wobbleSpeed;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx + Math.sin(p.wobble) * 0.6;
        p.y += p.vy;
        p.rotation += p.vr;
        p.opacity -= p.decay;

        if (p.opacity <= 0.02 || p.y > height + 40) {
          pieces.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = Math.max(0, p.opacity);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.width * 0.36, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'ribbon') {
          const flip = Math.cos(p.wobble * 1.4);
          ctx.fillRect(-p.width * 0.6, -p.height * 0.25 * flip, p.width * 1.2, Math.max(2, p.height * 0.5));
        } else {
          ctx.fillRect(-p.width / 2, -p.height / 2, p.width, p.height);
        }
        ctx.restore();
      }

      const stars = sparklesRef.current;
      for (let i = stars.length - 1; i >= 0; i -= 1) {
        const s = stars[i];
        s.life += 1;
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.96;
        s.vy *= 0.96;
        const progress = s.life / s.maxLife;
        if (progress >= 1) {
          stars.splice(i, 1);
          continue;
        }
        drawStar(s.x, s.y, s.size * (1 - progress * 0.5), s.color, 1 - progress);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      burstRef.current = null;
    };
  }, [visible]);

  // Orchestrate the celebratory multi-beat sequence: Malika -> TA-DA! -> Koooky
  useEffect(() => {
    if (!visible) return;
    setPhase('malika');

    const initialBurstTimer = window.setTimeout(() => {
      burstRef.current?.center(110);
    }, 180);

    const tadaTimer = window.setTimeout(() => {
      setPhase('tada');
      burstRef.current?.cannons();
      if (soundEnabledRef.current) {
        playTadaFanfare(audioCtxRef);
      }
    }, 2600);

    const koookyTimer = window.setTimeout(() => {
      setPhase('koooky');
      burstRef.current?.center(85);
    }, 3650);

    const gentleShowerInterval = window.setInterval(() => {
      if (confettiRef.current.length < 130) {
        burstRef.current?.shower(8);
      }
    }, 1400);

    return () => {
      window.clearTimeout(initialBurstTimer);
      window.clearTimeout(tadaTimer);
      window.clearTimeout(koookyTimer);
      window.clearInterval(gentleShowerInterval);
    };
  }, [visible, runId]);

  const handleReplay = useCallback(() => {
    if (soundEnabledRef.current) {
      // Unlock audio context immediately on user click
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx && !audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current?.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
      } catch {
        // ignore
      }
    }
    confettiRef.current = [];
    sparklesRef.current = [];
    setRunId((n) => n + 1);
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        playTadaFanfare(audioCtxRef);
      }
      return next;
    });
  }, []);

  const handleTriggerSparkle = useCallback(() => {
    burstRef.current?.cannons();
    if (soundEnabledRef.current) {
      playTadaFanfare(audioCtxRef);
    }
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="birthday-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
          role="dialog"
          aria-modal="true"
          aria-label="Birthday celebration for Malika"
          className="fixed inset-0 z-[120] overflow-hidden flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_#4c1d95_0%,_#1e1033_46%,_#0a0612_100%)] text-white select-none"
        >
        {/* Ambient glowing celebration orbs */}
        <motion.div
          animate={{ scale: [1, 1.18, 1], opacity: [0.35, 0.55, 0.35] }}
          transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -top-28 -left-24 w-96 h-96 rounded-full bg-fuchsia-500/40 blur-3xl"
        />
        <motion.div
          animate={{ scale: [1.1, 0.94, 1.1], opacity: [0.3, 0.5, 0.3] }}
          transition={{ duration: 6.2, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -bottom-24 -right-20 w-[28rem] h-[28rem] rounded-full bg-amber-400/35 blur-3xl"
        />
        <motion.div
          animate={{ scale: [1, 1.14, 1], opacity: [0.22, 0.4, 0.22] }}
          transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 w-[34rem] h-[34rem] rounded-full bg-pink-500/25 blur-3xl"
        />

        {/* Twinkling ambient stars */}
        {AMBIENT_SPARKLES.map((item) => (
          <motion.div
            key={item.id}
            animate={{ scale: [0.6, 1.25, 0.6], opacity: [0.25, 1, 0.25], rotate: [0, 20, 0] }}
            transition={{ duration: 2.8, delay: item.delay, repeat: Infinity, ease: 'easeInOut' }}
            className={`pointer-events-none absolute ${item.pos} text-amber-200`}
          >
            <Sparkles className={item.size} />
          </motion.div>
        ))}

        {/* Rising glossy balloons */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {BALLOONS.map((balloon) => (
            <motion.div
              key={`${runId}-${balloon.id}`}
              initial={{ y: '115vh', x: 0, opacity: 0 }}
              animate={{
                y: '-25vh',
                x: [0, balloon.driftX, -balloon.driftX * 0.6, balloon.driftX * 0.3, 0],
                opacity: [0, 0.92, 0.92, 0.85, 0],
              }}
              transition={{
                duration: balloon.duration,
                delay: balloon.delay,
                repeat: Infinity,
                repeatDelay: 0.6,
                ease: 'easeInOut',
              }}
              className={`absolute bottom-0 ${balloon.leftClass}`}
            >
              <svg
                viewBox="0 0 60 95"
                className={`${balloon.sizeClass} drop-shadow-[0_12px_20px_rgba(0,0,0,0.35)]`}
                aria-hidden="true"
              >
                <path
                  d="M30 62 Q24 72 32 80 T29 94"
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="1.6"
                />
                <ellipse cx="30" cy="30" rx="22" ry="27" fill={balloon.color} />
                <polygon points="26,57 34,57 30,62" fill={balloon.color} />
                <ellipse
                  cx="22"
                  cy="20"
                  rx="6"
                  ry="10"
                  transform="rotate(-22 22 20)"
                  fill={balloon.highlight}
                  opacity="0.6"
                />
              </svg>
            </motion.div>
          ))}
        </div>

        {/* Full-screen confetti & sparkles canvas */}
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 z-10"
          aria-hidden="true"
        />

        {/* Top-right controls */}
        <div className="absolute top-5 right-5 z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? 'Mute sound (click to turn off)' : 'Enable Ta-da! sound'}
            aria-label={soundEnabled ? 'Mute celebration sound' : 'Play celebration sound'}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-white/20 cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setVisible(false)}
            title="Close celebration"
            aria-label="Close birthday animation"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Center celebratory stage */}
        <div className="relative z-20 mx-auto flex max-w-2xl flex-col items-center px-6 text-center">
          <AnimatePresence mode="wait">
            {phase === 'malika' && (
              <motion.div
                key={`malika-${runId}`}
                initial={{ opacity: 0, scale: 0.72, y: 36 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 1.12, y: -24 }}
                transition={{ type: 'spring', stiffness: 240, damping: 18 }}
                className="flex flex-col items-center"
              >
                <motion.div
                  initial={{ scale: 0, rotate: -18 }}
                  animate={{ scale: 1, rotate: [0, -8, 8, 0] }}
                  transition={{
                    scale: { type: 'spring', stiffness: 300, damping: 14, delay: 0.08 },
                    rotate: { duration: 1.8, repeat: Infinity, ease: 'easeInOut', delay: 0.4 },
                  }}
                  className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl border border-amber-200/40 bg-gradient-to-br from-amber-300 via-yellow-400 to-rose-400 text-purple-950 shadow-[0_0_50px_rgba(251,191,36,0.55)]"
                >
                  <Crown className="h-10 w-10" strokeWidth={2.2} />
                </motion.div>

                <motion.p
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.18 }}
                  className="mb-3 text-xs font-semibold uppercase tracking-[0.28em] text-amber-200/90 sm:text-sm"
                >
                  A Special Birthday Surprise
                </motion.p>

                <motion.h1
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.24, type: 'spring', stiffness: 220, damping: 16 }}
                  className="bg-gradient-to-r from-amber-200 via-pink-200 to-fuchsia-200 bg-clip-text text-5xl font-extrabold leading-tight tracking-tight text-transparent drop-shadow-[0_6px_30px_rgba(244,114,182,0.5)] sm:text-7xl"
                >
                  Happy Birthday
                  <span className="mt-1 block bg-gradient-to-r from-yellow-300 via-pink-300 to-rose-300 bg-clip-text text-transparent">
                    Malika!
                  </span>
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.55 }}
                  className="mt-5 max-w-md text-base font-medium text-purple-100/85 sm:text-lg"
                >
                  Wishing you a sparkling day full of laughter, magic, and sweet memories.
                </motion.p>
              </motion.div>
            )}

            {phase === 'tada' && (
              <motion.div
                key={`tada-${runId}`}
                initial={{ opacity: 0, scale: 0.3, rotate: -14 }}
                animate={{ opacity: 1, scale: 1.08, rotate: 0 }}
                exit={{ opacity: 0, scale: 1.45 }}
                transition={{ type: 'spring', stiffness: 360, damping: 14 }}
                className="relative flex flex-col items-center"
              >
                {/* Explosive golden starburst ring */}
                <motion.div
                  initial={{ scale: 0.2, opacity: 0.9 }}
                  animate={{ scale: 2.3, opacity: 0 }}
                  transition={{ duration: 0.95, ease: 'easeOut' }}
                  className="pointer-events-none absolute inset-0 m-auto h-44 w-44 rounded-full border-4 border-amber-300/80 shadow-[0_0_80px_rgba(251,191,36,0.9)]"
                />
                <motion.div
                  initial={{ scale: 0.2, opacity: 0.8 }}
                  animate={{ scale: 1.9, opacity: 0 }}
                  transition={{ duration: 0.8, delay: 0.08, ease: 'easeOut' }}
                  className="pointer-events-none absolute inset-0 m-auto h-44 w-44 rounded-full border-2 border-pink-300/80"
                />

                <div className="mb-3 flex items-center gap-4 text-amber-300">
                  <motion.div
                    animate={{ rotate: [-15, 10, -15], scale: [1, 1.2, 1] }}
                    transition={{ duration: 0.45, repeat: Infinity }}
                  >
                    <PartyPopper className="h-12 w-12 -scale-x-100 sm:h-16 sm:w-16" />
                  </motion.div>
                  <motion.div
                    animate={{ rotate: [15, -10, 15], scale: [1, 1.2, 1] }}
                    transition={{ duration: 0.45, repeat: Infinity }}
                  >
                    <PartyPopper className="h-12 w-12 sm:h-16 sm:w-16" />
                  </motion.div>
                </div>

                <h2 className="bg-gradient-to-r from-yellow-200 via-amber-300 to-pink-300 bg-clip-text text-7xl font-black tracking-tight text-transparent drop-shadow-[0_0_45px_rgba(251,191,36,0.8)] sm:text-8xl">
                  TA-DA!
                </h2>
              </motion.div>
            )}

            {phase === 'koooky' && (
              <motion.div
                key={`koooky-${runId}`}
                initial={{ opacity: 0, scale: 0.7, y: 30 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 250, damping: 16 }}
                className="flex flex-col items-center"
              >
                <motion.button
                  type="button"
                  onClick={handleTriggerSparkle}
                  title="Tap for more confetti!"
                  initial={{ scale: 0, y: 12 }}
                  animate={{ scale: 1, y: [0, -7, 0] }}
                  transition={{
                    scale: { type: 'spring', stiffness: 320, damping: 15 },
                    y: { duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.3 },
                  }}
                  className="mb-5 flex h-24 w-24 items-center justify-center rounded-full border border-pink-200/40 bg-gradient-to-br from-pink-400 via-fuchsia-500 to-amber-400 text-white shadow-[0_0_65px_rgba(236,72,153,0.65)] transition hover:scale-105 cursor-pointer"
                >
                  <Cake className="h-12 w-12" strokeWidth={2} />
                </motion.button>

                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.14 }}
                  className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.26em] text-pink-200/90 sm:text-sm"
                >
                  <PartyPopper className="h-4 w-4 text-amber-300" />
                  <span>Ta-da! Surprise For You</span>
                  <Heart className="h-4 w-4 fill-rose-400 text-rose-400" />
                </motion.div>

                <motion.h1
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.2, type: 'spring', stiffness: 240, damping: 16 }}
                  className="bg-gradient-to-r from-pink-200 via-yellow-200 to-sky-200 bg-clip-text text-5xl font-extrabold leading-tight tracking-tight text-transparent drop-shadow-[0_6px_34px_rgba(236,72,153,0.55)] sm:text-7xl"
                >
                  Happy Birthday
                  <motion.span
                    animate={{ scale: [1, 1.045, 1] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="mt-1 block bg-gradient-to-r from-amber-300 via-pink-300 to-violet-300 bg-clip-text text-transparent"
                  >
                    Koooky!
                  </motion.span>
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.42 }}
                  className="mt-4 max-w-md text-base font-medium text-purple-100/90 sm:text-lg"
                >
                  Cheers to our favorite birthday star! May every wish you make today come true.
                </motion.p>

                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.65 }}
                  className="mt-5 flex items-center gap-2 text-xs text-amber-200/80"
                >
                  <Gift className="h-3.5 w-3.5" />
                  <span>Special 24-hour birthday edition · {remainingText}</span>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom interactive controls */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
            className="mt-10 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              onClick={handleReplay}
              className="flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-md transition hover:scale-[1.03] hover:bg-white/20 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Replay
            </button>
            <button
              type="button"
              onClick={() => setVisible(false)}
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-300 via-pink-300 to-fuchsia-300 px-6 py-2.5 text-sm font-bold text-purple-950 shadow-[0_8px_30px_rgba(244,114,182,0.45)] transition hover:scale-[1.04] hover:brightness-105 cursor-pointer"
            >
              Open LUNA
            </button>
          </motion.div>
        </div>
      </motion.div>
      )}
    </AnimatePresence>
  );
}
