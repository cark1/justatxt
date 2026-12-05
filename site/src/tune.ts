// The menu bar's easter egg: turn the volume up and a tune plays.
// It is Korobeiniki, a 19th-century Russian folk song, or Jingle Bells (1857) around Christmas:
// both in the public domain, played with plain oscillators. No audio file is downloaded.

const HZ = {
  G4: 392,
  'G#4': 415.3,
  A4: 440,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  'G#5': 830.61,
  A5: 880
} as const

type Note = [keyof typeof HZ | null, number] // pitch (null = rest), length in beats

const A: Note[] = [
  ['E5', 1], ['B4', 0.5], ['C5', 0.5], ['D5', 1], ['C5', 0.5], ['B4', 0.5],
  ['A4', 1], ['A4', 0.5], ['C5', 0.5], ['E5', 1], ['D5', 0.5], ['C5', 0.5],
  ['B4', 1.5], ['C5', 0.5], ['D5', 1], ['E5', 1],
  ['C5', 1], ['A4', 1], ['A4', 2],
  [null, 0.5], ['D5', 1], ['F5', 0.5], ['A5', 1], ['G5', 0.5], ['F5', 0.5],
  ['E5', 1.5], ['C5', 0.5], ['E5', 1], ['D5', 0.5], ['C5', 0.5],
  ['B4', 1], ['B4', 0.5], ['C5', 0.5], ['D5', 1], ['E5', 1],
  ['C5', 1], ['A4', 1], ['A4', 1], [null, 1]
]
const B: Note[] = [
  ['E5', 2], ['C5', 2], ['D5', 2], ['B4', 2], ['C5', 2], ['A4', 2], ['G#4', 2], ['B4', 1], [null, 1],
  ['E5', 2], ['C5', 2], ['D5', 2], ['B4', 2], ['C5', 1], ['E5', 1], ['A5', 2], ['G#5', 2], [null, 2]
]

// Jingle Bells: the chorus ("Jingle bells, jingle bells…") and the verse ("Dashing through the snow…")
const CHORUS: Note[] = [
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1], ['D5', 2], ['G5', 2],
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 3], [null, 1]
]
const VERSE: Note[] = [
  ['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1], ['G4', 3], ['G4', 0.5], ['G4', 0.5],
  ['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1], ['A4', 4],
  ['A4', 1], ['F5', 1], ['E5', 1], ['D5', 1], ['B4', 4],
  ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['E5', 4],
  ['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1], ['G4', 4],
  ['G4', 1], ['E5', 1], ['D5', 1], ['C5', 1], ['A4', 3], ['A4', 1],
  ['A4', 1], ['F5', 1], ['E5', 1], ['D5', 1], ['G5', 1], ['G5', 1], ['G5', 1], ['G5', 1],
  ['A5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 2], ['G5', 2]
]

interface Tune {
  notes: Note[]
  /** Seconds per beat. */
  beat: number
}
const KOROBEINIKI: Tune = { notes: [...A, ...A, ...B], beat: 60 / 144 }
const JINGLE_BELLS: Tune = { notes: [...CHORUS, ...VERSE], beat: 60 / 190 }

/** From December 1st to January 6th it is Christmas time. */
export const isChristmasTime = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)

/** Add ?xmas to the address to hear the Christmas tune on any day. */
const forcedXmas = () => new URLSearchParams(location.search).has('xmas')

const LOUDEST = 0.12 // square waves are harsh: full volume stays gentle

export function createTune() {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let timer: number | undefined
  let song = KOROBEINIKI
  let at = 0 // index of the next note
  let when = 0 // and the time it starts
  let volume = 0

  function note(freq: number, t: number, len: number) {
    const osc = ctx!.createOscillator()
    const env = ctx!.createGain()
    osc.type = 'square'
    osc.frequency.value = freq
    env.gain.setValueAtTime(0.0001, t)
    env.gain.linearRampToValueAtTime(1, t + 0.01)
    env.gain.setValueAtTime(1, t + len * 0.7)
    env.gain.exponentialRampToValueAtTime(0.0001, t + len * 0.95)
    osc.connect(env).connect(master!)
    osc.start(t)
    osc.stop(t + len)
  }

  /** Queue the notes of the next moments; called often, so the tab can throttle timers safely. */
  function schedule() {
    while (when < ctx!.currentTime + 0.4) {
      const [pitch, beats] = song.notes[at]
      if (pitch) note(HZ[pitch], when, beats * song.beat)
      when += beats * song.beat
      at = (at + 1) % song.notes.length
    }
  }

  function run() {
    if (timer !== undefined || !ctx) return
    // chosen each time the music starts over, not once per visit
    if (at === 0 && when === 0) song = forcedXmas() || isChristmasTime() ? JINGLE_BELLS : KOROBEINIKI
    void ctx.resume()
    when = Math.max(when, ctx.currentTime + 0.05)
    schedule()
    timer = window.setInterval(schedule, 100)
  }

  function pause() {
    clearInterval(timer)
    timer = undefined
  }

  document.addEventListener('visibilitychange', () => {
    if (!ctx || volume <= 0) return
    if (document.hidden) {
      pause()
      void ctx.suspend()
    } else run()
  })

  return {
    /** Browsers only allow sound after a click: call this from one, before any volume is set. */
    unlock() {
      if (ctx) return
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AC) return
      ctx = new AC()
      master = ctx.createGain()
      master.gain.value = 0
      master.connect(ctx.destination)
    },
    /** 0 (silent, the tune stops and starts over next time) to 1. */
    setVolume(v: number) {
      volume = Math.min(Math.max(v, 0), 1)
      if (!ctx || !master) return
      master.gain.setTargetAtTime(volume * LOUDEST, ctx.currentTime, 0.02)
      if (volume > 0) return run()
      pause()
      at = 0
      when = 0
    }
  }
}
