/**
 * Integrated loudness (ITU-R BS.1770-4 / EBU R128): K-weighting, 400 ms blocks with 75 % overlap, -70 LUFS absolute
 * gate and -10 LU relative gate. Streams through the samples with two biquads per channel and one running energy
 * sum, so a 10 minute track needs no extra copy of the audio. Not here: applying the gain (exporter.ts).
 * Filter coefficients are computed for the real sample rate (the pyloudnorm formulation of the BS.1770 filters).
 */

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

// Bilinear transform of the two analog BS.1770 stages for ANY sample rate, in the form the open-source libebur128 uses;
// at 48 kHz it reproduces the coefficients printed in the standard exactly (checked in the unit test: the filter gain at
// 997 Hz is +0.691 dB, which is what the "-0.691" in the loudness formula compensates).
function highShelf(fs: number, f0: number, gainDb: number, q: number): Biquad {
  const k = Math.tan((Math.PI * f0) / fs);
  const vh = Math.pow(10, gainDb / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;
  return {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

function highPass(fs: number, f0: number, q: number): Biquad {
  const k = Math.tan((Math.PI * f0) / fs);
  const a0 = 1 + k / q + k * k;
  return { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
}

/** Mean-square energy of the K-weighted signal for every 100 ms step, summed over the channels. */
function stepEnergies(channels: Float32Array[], sampleRate: number): { energies: Float64Array; steps: number } {
  const stepLen = Math.round(sampleRate * 0.1);
  const frames = channels[0]?.length ?? 0;
  const steps = Math.floor(frames / stepLen);
  const energies = new Float64Array(steps);
  const shelf = highShelf(sampleRate, 1681.974450955533, 3.999843853973347, 0.7071752369554196);
  const hp = highPass(sampleRate, 38.13547087602444, 0.5003270373238773);
  for (const data of channels) {
    // Direct form I state per stage.
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; // shelf
    let u1 = 0, u2 = 0, v1 = 0, v2 = 0; // high-pass (input = shelf output)
    for (let s = 0; s < steps; s += 1) {
      let sum = 0;
      const end = (s + 1) * stepLen;
      for (let i = s * stepLen; i < end; i += 1) {
        const x = data[i];
        const y = shelf.b0 * x + shelf.b1 * x1 + shelf.b2 * x2 - shelf.a1 * y1 - shelf.a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        const v = hp.b0 * y + hp.b1 * u1 + hp.b2 * u2 - hp.a1 * v1 - hp.a2 * v2;
        u2 = u1; u1 = y; v2 = v1; v1 = v;
        sum += v * v;
      }
      energies[s] += sum / stepLen;
    }
  }
  return { energies, steps };
}

const toLufs = (power: number) => -0.691 + 10 * Math.log10(power);

/** Integrated loudness in LUFS, or -Infinity for silence / audio shorter than one step. */
export function integratedLoudness(channels: Float32Array[], sampleRate: number): number {
  if (!channels.length) return -Infinity;
  const { energies, steps } = stepEnergies(channels, sampleRate);
  if (steps === 0) return -Infinity;
  // 400 ms blocks = 4 steps; very short audio is measured as one block.
  const blockSteps = Math.min(4, steps);
  const blocks: number[] = [];
  for (let i = 0; i + blockSteps <= steps; i += 1) {
    let sum = 0;
    for (let j = 0; j < blockSteps; j += 1) sum += energies[i + j];
    blocks.push(sum / blockSteps);
  }
  const absolute = blocks.filter((p) => p > 0 && toLufs(p) > -70);
  if (!absolute.length) return -Infinity;
  const relativeThreshold = toLufs(absolute.reduce((a, b) => a + b, 0) / absolute.length) - 10;
  const gated = absolute.filter((p) => toLufs(p) > relativeThreshold);
  if (!gated.length) return -Infinity;
  return toLufs(gated.reduce((a, b) => a + b, 0) / gated.length);
}

/** Sample peak in dBFS (not true peak: no oversampling). */
export function samplePeakDb(channels: Float32Array[]): number {
  let peak = 0;
  for (const data of channels) for (let i = 0; i < data.length; i += 1) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
