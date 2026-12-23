/** For the scripts that listen: record any bus of the running mixer in the page, and measure the recording. */
import { writeFileSync } from 'node:fs';

/** Runs in the page: records a bus or the master as mono, with a stereo peak. */
export const recorder = () => {
  const source = `registerProcessor('tape', class extends AudioWorkletProcessor {
    process([input]) { if (input.length) this.port.postMessage(input.map((c) => c.slice())); return true; }
  });`;
  let ready;
  window.__tape = async (which, seconds) => {
    const { context, mixer } = (window.__bench ?? window.__voidfront).audio.rig;
    await (ready ??= context.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))));
    const tapes = which.map((bus) => {
      const node = new AudioWorkletNode(context, 'tape', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      const chunks = [];
      node.port.onmessage = (e) => chunks.push(e.data);
      mixer.output(bus).connect(node);
      return { bus, node, chunks };
    });
    await new Promise((go) => setTimeout(go, seconds * 1000));
    const out = {};
    for (const { bus, node, chunks } of tapes) {
      mixer.output(bus).disconnect(node);
      let peak = 0;
      const mono = new Float32Array(chunks.length * 128);
      chunks.forEach(([l, r = l], k) => {
        for (let i = 0; i < 128; i++) {
          peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
          mono[k * 128 + i] = (l[i] + r[i]) / 2;
        }
      });
      const bytes = new Uint8Array(mono.buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      out[bus] = { peak, rate: context.sampleRate, data: btoa(text) };
    }
    return out;
  };
};

export const db = (x) => 20 * Math.log10(x + 1e-9);

export function save(file, samples, rate) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(file, wav);
}

/** Energy in bands, spectral centroid, and loudness in 50 ms steps. */
export function analyse({ data, peak, rate }) {
  const raw = Buffer.from(data, 'base64');
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const n = 4096;
  const bands = new Float64Array(n / 2);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let at = 0; at + n <= x.length; at += n / 2) {
    for (let i = 0; i < n; i++) {
      re[i] = x[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 1; k < n / 2; k++) bands[k] += re[k] ** 2 + im[k] ** 2;
  }
  let total = 0;
  let weighted = 0;
  const share = (lo, hi) => {
    let e = 0;
    for (let k = Math.ceil((lo * n) / rate); k < Math.min(n / 2, (hi * n) / rate); k++) e += bands[k];
    return e / total;
  };
  bands.forEach((e, k) => {
    total += e;
    weighted += (e * k * rate) / n;
  });
  const step = Math.round(rate * 0.05);
  const steps = [];
  for (let at = 0; at + step <= x.length; at += step) steps.push(rms(x.subarray(at, at + step)));
  return { x, rate, peak, rms: rms(x), centroid: weighted / total, low: share(20, 150), mid: share(150, 2000), high: share(2000, 16000), steps };
}
export const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k);
        const s = Math.sin(a * k);
        const p = i + k;
        const q = p + len / 2;
        const tr = re[q] * c - im[q] * s;
        const ti = re[q] * s + im[q] * c;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
      }
    }
  }
}
