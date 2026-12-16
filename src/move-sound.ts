// A short synthesized wooden click; no external audio assets.
let context: AudioContext | undefined;
export function unlockMoveAudio() {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    /* Audio is optional. */
  }
}
export function playMoveSound(capture = false) {
  try {
    if (
      localStorage.getItem("chess-sound") === "off" ||
      !context ||
      context.state !== "running"
    )
      return;
    const now = context.currentTime;
    const buffer = context.createBuffer(
      1,
      Math.floor(context.sampleRate * 0.07),
      context.sampleRate,
    );
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++)
      data[i] =
        (Math.random() * 2 - 1) * Math.exp(-i / (context.sampleRate * 0.012));
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = capture ? 850 : 1250;
    filter.Q.value = 0.7;
    const gain = context.createGain();
    gain.gain.value = 0.35;
    noise.connect(filter).connect(gain).connect(context.destination);
    noise.start(now);
    const tone = context.createOscillator();
    const envelope = context.createGain();
    tone.frequency.setValueAtTime(capture ? 220 : 310, now);
    tone.frequency.exponentialRampToValueAtTime(130, now + 0.05);
    envelope.gain.setValueAtTime(0.1, now);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    tone.connect(envelope).connect(context.destination);
    tone.start(now);
    tone.stop(now + 0.08);
  } catch {
    /* Never interrupt a move if audio is unavailable. */
  }
}
