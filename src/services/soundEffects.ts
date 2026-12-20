let audioCtx: AudioContext | null = null;
let muted = false;

export function setSoundMuted(value: boolean) {
  muted = value;
}

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainVal, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const soundFX = {
  click: () => playTone(520, 0.06, 'triangle', 0.04),
  cardPlay: () => {
    playTone(320, 0.07, 'triangle', 0.06);
    playTone(480, 0.09, 'sine', 0.05, 0.03);
  },
  cardDraw: () => playTone(260, 0.09, 'sine', 0.045),
  unoAlert: () => {
    playTone(660, 0.12, 'triangle', 0.09);
    playTone(880, 0.18, 'triangle', 0.09, 0.11);
  },
  win: () => {
    playTone(523.25, 0.14, 'triangle', 0.08, 0);
    playTone(659.25, 0.14, 'triangle', 0.08, 0.12);
    playTone(783.99, 0.16, 'triangle', 0.08, 0.24);
    playTone(1046.5, 0.35, 'triangle', 0.09, 0.36);
  },
  nightFall: () => {
    playTone(196, 0.45, 'sine', 0.07, 0);
    playTone(146.83, 0.55, 'sine', 0.06, 0.18);
  },
  morningDawn: () => {
    playTone(392, 0.25, 'sine', 0.06, 0);
    playTone(523.25, 0.35, 'sine', 0.06, 0.14);
  },
  voteTick: () => playTone(440, 0.08, 'triangle', 0.05),
  eliminate: () => {
    playTone(155, 0.3, 'sawtooth', 0.05, 0);
    playTone(110, 0.4, 'sine', 0.07, 0.1);
  },
};
