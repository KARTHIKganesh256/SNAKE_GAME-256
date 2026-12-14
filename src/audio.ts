type SoundName = "click" | "eat" | "level" | "death" | "win";
type Note = { start: number; end: number; duration: number; volume: number };

let audioContext: AudioContext | undefined;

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
    gain.gain.exponentialRampToValueAtTime(note.volume, audioContext.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + note.duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + note.duration + 0.02);
  } catch (error) {
    console.warn("Sound could not be played.", error);
  }
}
