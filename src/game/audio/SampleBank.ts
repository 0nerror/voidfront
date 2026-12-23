import { bank, instruments, loops, type Take } from '@/data/sound';

export interface Slice {
  buffer: AudioBuffer;
  /** Seconds into the buffer. */
  start: number;
  seconds: number;
}

export interface Loop {
  buffer: AudioBuffer;
  start: number;
  /** Length that repeats without a seam. */
  loop: number;
}

type Folder = 'fx' | 'loop' | 'music' | 'voice';
/** Instruments and loops are decoded at this rate, which costs nothing audible and saves a quarter of the memory. */
const RATES: Record<Folder, number> = { fx: 44100, loop: 32000, music: 32000, voice: 24000 };
/** Phones have less memory, and speakers that lose nothing by it. */
const LEAN: Record<Folder, number> = { fx: 32000, loop: 24000, music: 22050, voice: 22050 };
const rates = globalThis.matchMedia?.('(pointer: coarse)').matches ? LEAN : RATES;
const MOST_AT_ONCE = 6;
/** A sound that starts sharply, to measure the decoder by. */
const RULER = 'click';

/** Reads a file. Replaced in tests. */
export type Fetcher = (path: string) => Promise<ArrayBuffer>;

const overNetwork: Fetcher = async (path) => {
  const response = await fetch(new URL(`audio/${path}.mp3`, document.baseURI));
  if (!response.ok) throw new Error(`${response.status}`);
  return response.arrayBuffer();
};

/**
 * Recordings, fetched and decoded when first wanted. Asking for one that is not here yet returns
 * null and starts it on its way, so a slow connection means a missing sound and never a stall.
 * Decoding needs no permission to play, so it can start before the player has clicked anything.
 */
export class SampleBank {
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  /** Seconds this browser's decoder puts in front of every file. The same for all, so measured once. */
  private delay = 0;
  private readonly queue: Array<() => void> = [];
  private busy = 0;
  private closed = false;

  constructor(private readonly read: Fetcher = overNetwork) {}

  /** One take of an effect. */
  effect(id: string, take: number): Slice | null {
    const entry = bank[id];
    const buffer = entry && this.get('fx', id);
    if (!buffer) return null;
    const [start, seconds] = entry.takes[take % entry.takes.length]!;
    return { buffer, start: start + this.delay, seconds };
  }

  loop(id: string): Loop | null {
    const entry = loops[id];
    const buffer = entry && this.get('loop', id);
    if (!buffer) return null;
    // Begin a little inside the file, clear of the quiet before it
    return { buffer, start: entry.start + this.delay + 0.02, loop: entry.loop };
  }

  instrument(id: string): { buffer: AudioBuffer; shift: number } | null {
    const entry = instruments[id];
    const buffer = entry && this.get('music', id);
    return buffer ? { buffer, shift: this.delay } : null;
  }

  voice(take: Take): Slice | null {
    const buffer = this.get('voice', take.file);
    // The recordings have quiet either side, so a small shift costs nothing but the start must not be cut
    return buffer && { buffer, start: Math.max(0, take.start - 0.03), seconds: take.seconds + 0.1 };
  }

  /** Fetch ahead of need. Resolves when all have arrived or failed. */
  async warm(folder: Folder, ids: Iterable<string>): Promise<void> {
    await Promise.all([...ids].map((id) => this.load(folder, id)));
  }

  /** Forget decoded audio of one kind that is not in `wanted`. */
  keepOnly(folder: Folder, wanted: ReadonlySet<string>): void {
    for (const key of [...this.buffers.keys()]) {
      if (key.startsWith(`${folder}/`) && !wanted.has(key.slice(folder.length + 1))) this.buffers.delete(key);
    }
  }

  /** Files that could not be had. */
  get missing(): string[] {
    return [...this.buffers].filter(([, b]) => b === null).map(([key]) => key);
  }

  /** Megabytes of decoded audio held. */
  get size(): number {
    let bytes = 0;
    for (const b of this.buffers.values()) if (b) bytes += b.length * b.numberOfChannels * 4;
    return bytes / 1e6;
  }

  dispose(): void {
    this.closed = true;
    this.buffers.clear();
    for (const go of this.queue.splice(0)) go();
  }

  private get(folder: Folder, id: string): AudioBuffer | null {
    const held = this.buffers.get(`${folder}/${id}`);
    if (held === undefined) void this.load(folder, id);
    return held ?? null;
  }

  private load(folder: Folder, id: string): Promise<AudioBuffer | null> {
    const key = `${folder}/${id}`;
    const held = this.buffers.get(key);
    if (held !== undefined) return Promise.resolve(held);
    let job = this.pending.get(key);
    if (!job) this.pending.set(key, (job = this.fetch(folder, key)));
    return job;
  }

  private async fetch(folder: Folder, key: string): Promise<AudioBuffer | null> {
    if (this.busy >= MOST_AT_ONCE) await new Promise<void>((go) => this.queue.push(go));
    this.busy++;
    let buffer: AudioBuffer | null = null;
    try {
      const file = this.closed ? null : await this.read(key);
      if (file) buffer = await new OfflineAudioContext(1, 1, rates[folder]).decodeAudioData(file);
    } catch (e) {
      // A sound that will not load is silence, not an error
      if (!this.closed) console.warn(`No sound for ${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.busy--;
    this.queue.shift()?.();
    this.pending.delete(key);
    if (buffer && key === `fx/${RULER}`) this.delay = measureShift(buffer, bank[RULER]!.onset);
    if (!this.closed) this.buffers.set(key, buffer);
    return buffer;
  }
}

/** How far a decoder moved a sound, measured against where its onset should be. */
export function measureShift(buffer: AudioBuffer, onset: number): number {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  let peak = 0;
  for (const data of channels) for (const v of data) peak = Math.max(peak, Math.abs(v));
  let first = 0;
  const top = peak * 0.1;
  while (first < buffer.length && channels.every((data) => Math.abs(data[first]!) < top)) first++;
  const shift = first / buffer.sampleRate - onset;
  return Math.abs(shift) < 0.004 || Math.abs(shift) > 0.09 ? 0 : shift;
}
