type SoundName = "click" | "eat" | "level" | "death" | "win";
type Note = { start: number; end: number; duration: number; volume: number };

let audioContext: AudioContext | undefined;
let soundVolume = 0.65;
let ambientGain: GainNode | undefined;

export function setSoundVolume(volume: number): void {
  soundVolume = Math.max(0, Math.min(1, volume));
  if (ambientGain && audioContext) {
    ambientGain.gain.setTargetAtTime(soundVolume * .014, audioContext.currentTime, .12);
  }
}

export function startAmbient(muted: boolean): () => void {
  if (muted) return () => undefined;
  const AudioContextConstructor = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return () => undefined;
  try {
    audioContext ??= new AudioContextConstructor();
    if (audioContext.state === "suspended") void audioContext.resume();
    const sampleRate = audioContext.sampleRate;
    const buffer = audioContext.createBuffer(1, sampleRate * 3, sampleRate);
    const samples = buffer.getChannelData(0);
    let seed = 0x7f4a7c15;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      samples[i] = (seed / 0x80000000 - 1) * .18;
    }
    const source = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const gain = audioContext.createGain();
    source.buffer = buffer;
    source.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = 420;
    gain.gain.value = soundVolume * .014;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioContext.destination);
    source.start();
    ambientGain = gain;

    const chirpTimer = window.setInterval(() => {
      if (!audioContext || audioContext.state !== "running" || soundVolume === 0) return;
      const start = audioContext.currentTime;
      const oscillator = audioContext.createOscillator();
      const chirpGain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(1750, start);
      oscillator.frequency.exponentialRampToValueAtTime(2350, start + .08);
      oscillator.frequency.exponentialRampToValueAtTime(1950, start + .18);
      chirpGain.gain.setValueAtTime(.0001, start);
      chirpGain.gain.exponentialRampToValueAtTime(soundVolume * .003, start + .025);
      chirpGain.gain.exponentialRampToValueAtTime(.0001, start + .2);
      oscillator.connect(chirpGain);
      chirpGain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + .22);
    }, 6200);
    return () => {
      window.clearInterval(chirpTimer);
      source.stop();
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
      if (ambientGain === gain) ambientGain = undefined;
    };
  } catch (error) {
    console.warn("Forest ambience could not be started.", error);
    return () => undefined;
  }
}

const NOTES: Record<SoundName, Note> = {
  click: { start: 520, end: 620, duration: 0.06, volume: 0.035 },
  eat: { start: 680, end: 930, duration: 0.13, volume: 0.065 },
  level: { start: 760, end: 1180, duration: 0.23, volume: 0.07 },
  death: { start: 260, end: 95, duration: 0.32, volume: 0.07 },
  win: { start: 740, end: 1320, duration: 0.32, volume: 0.07 },
};

export function playSound(name: SoundName, muted: boolean): void {
  if (muted) return;
  const AudioContextConstructor = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return;
  try {
    audioContext ??= new AudioContextConstructor();
    if (audioContext.state === "suspended") void audioContext.resume();
    const note = NOTES[name];
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = name === "death" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(note.start, audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(note.end, audioContext.currentTime + note.duration);
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0001, note.volume * soundVolume), audioContext.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + note.duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + note.duration + 0.02);
  } catch (error) {
    console.warn("Sound could not be played.", error);
  }
}
