/**
 * A looping piece of music that fades in and out and picks up where it left off: the disco
 * ball's soundtrack. Played with the Web Audio API so the loop is seamless (an <audio>
 * element leaves a gap at the loop point).
 *
 * The loop runs from `loopStart` to `loopEnd` within `src` (seconds). They needn't be the
 * file's ends: a compressed file (MP3, AAC) starts with a little encoder padding that has
 * to be skipped, and an export can run a few milliseconds past the last bar.
 *
 * play() fades in (loading the file the first time, and resuming from where it was
 * paused); pause() fades out and then stops, remembering the position. Browsers only allow
 * sound after a user gesture, so play() has to be called from a click.
 */

const VOLUME = 0.5;
const FADE_IN = 1.2; // seconds
const FADE_OUT = 1.6;

export function createLoop(src: string, loopStart: number, loopEnd: number) {
  let ctx: AudioContext | null = null;
  let gain: GainNode;
  let buffer: Promise<AudioBuffer | null> | null = null;
  let source: AudioBufferSourceNode | null = null;
  let startedAt = 0; // ctx time the current source started
  let startOffset = loopStart; // where in the file it started from
  let paused = loopStart; // where to resume from
  let stopTimer = 0;
  let wanted = false; // play() called and not since paused

  const loopLen = loopEnd - loopStart;
  /** Current position in the file, wrapped into the loop. */
  const position = () => loopStart + ((((startOffset - loopStart + ctx!.currentTime - startedAt) % loopLen) + loopLen) % loopLen);

  const load = () =>
    fetch(src)
      .then((r) => r.arrayBuffer())
      .then((data) => ctx!.decodeAudioData(data))
      .catch(() => null);

  const fadeTo = (value: number, seconds: number) => {
    const now = ctx!.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(value, now + seconds);
  };

  return {
    async play() {
      wanted = true;
      if (!ctx) {
        ctx = new AudioContext();
        gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(ctx.destination);
        buffer = load();
      }
      void ctx.resume();
      clearTimeout(stopTimer);
      if (!source) {
        const audio = await buffer;
        if (!audio || !wanted || source) return; // failed to load, paused meanwhile, or started by another call
        source = ctx.createBufferSource();
        source.buffer = audio;
        source.loop = true;
        source.loopStart = loopStart;
        source.loopEnd = loopEnd;
        source.connect(gain);
        startOffset = paused;
        startedAt = ctx.currentTime;
        source.start(0, paused);
      }
      fadeTo(VOLUME, FADE_IN);
    },
    pause() {
      wanted = false;
      if (!ctx || !source) return;
      fadeTo(0, FADE_OUT);
      clearTimeout(stopTimer);
      stopTimer = window.setTimeout(() => {
        if (!source) return;
        paused = position();
        source.stop();
        source.disconnect();
        source = null;
        void ctx?.suspend();
      }, FADE_OUT * 1000 + 50);
    },
  };
}
