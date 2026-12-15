/**
 * Look-ahead peak limiter (AudioWorklet). One source of truth for BOTH the live preview and the offline export, and
 * the same file is `require`d by the Node unit tests (see the bottom), so what is tested is what runs.
 *
 * How it keeps every sample under the ceiling without clicks:
 *   1. windowed max of |x| over the last N+1 input samples  -> the loudest sample about to be played
 *   2. raw gain = ceiling / max (or 1)
 *   3. windowed MIN of the raw gain over N+1 samples        -> the gain is already low N samples BEFORE the peak
 *   4. box average over N+1 samples                          -> turns the step into a linear ramp (no zipper noise)
 *   5. release limit: the gain may rise only slowly          -> no pumping on bass notes
 *   The audio is delayed by N samples (5 ms) so the ramp finishes exactly when the peak arrives.
 * It is a SAMPLE-peak limiter (no oversampling): inter-sample peaks can exceed the ceiling by a fraction of a dB.
 * Not here: the loudness (LUFS) maths (engine/lufs.ts) and the routing (engine/graph.ts).
 */
(function () {
  var LOOKAHEAD_SECONDS = 0.005;
  var RELEASE_SECONDS = 0.08;

  // Sliding window extreme with a monotonic deque stored in two ring buffers (O(1) amortised, no allocation).
  function SlidingExtreme(window, sign) {
    this.window = window;
    this.cap = window + 2;
    this.vals = new Float64Array(this.cap);
    this.idx = new Float64Array(this.cap);
    this.head = 0;
    this.tail = 0;
    this.count = 0;
    this.n = 0;
    this.sign = sign; // 1 = max, -1 = min
  }
  SlidingExtreme.prototype.push = function (v) {
    var s = this.sign;
    while (this.count > 0) {
      var last = (this.tail - 1 + this.cap) % this.cap;
      if (s * this.vals[last] <= s * v) { this.tail = last; this.count -= 1; } else break;
    }
    this.vals[this.tail] = v;
    this.idx[this.tail] = this.n;
    this.tail = (this.tail + 1) % this.cap;
    this.count += 1;
    while (this.idx[this.head] <= this.n - this.window) { this.head = (this.head + 1) % this.cap; this.count -= 1; }
    this.n += 1;
    return this.vals[this.head];
  };

  function LookaheadLimiterCore(sampleRate) {
    this.N = LookaheadLimiterCore.latencyFrames(sampleRate);
    this.delayL = new Float32Array(this.N);
    this.delayR = new Float32Array(this.N);
    this.w = 0;
    this.maxQ = new SlidingExtreme(this.N + 1, 1);
    this.minQ = new SlidingExtreme(this.N + 1, -1);
    this.ring = new Float64Array(this.N + 1).fill(1);
    this.ringIndex = 0;
    this.sum = this.N + 1;
    this.gain = 1;
    this.releaseStep = 1 / (RELEASE_SECONDS * sampleRate);
  }
  LookaheadLimiterCore.latencyFrames = function (sampleRate) { return Math.max(1, Math.round(LOOKAHEAD_SECONDS * sampleRate)); };

  /** Processes n samples. `ceiling` is linear (0.891 = -1 dB). With `bypass` the audio is only delayed. */
  LookaheadLimiterCore.prototype.process = function (inL, inR, outL, outR, n, ceiling, bypass) {
    var N = this.N;
    for (var i = 0; i < n; i += 1) {
      var l = inL[i];
      var r = inR[i];
      var peak = Math.max(Math.abs(l), Math.abs(r));
      var windowMax = this.maxQ.push(peak);
      var raw = windowMax > ceiling ? ceiling / windowMax : 1;
      var lowest = this.minQ.push(raw);
      this.sum += lowest - this.ring[this.ringIndex];
      this.ring[this.ringIndex] = lowest;
      this.ringIndex = (this.ringIndex + 1) % (N + 1);
      var average = this.sum / (N + 1);
      var g = Math.min(average, this.gain + this.releaseStep);
      this.gain = g;
      var dl = this.delayL[this.w];
      var dr = this.delayR[this.w];
      this.delayL[this.w] = l;
      this.delayR[this.w] = r;
      this.w = (this.w + 1) % N;
      outL[i] = bypass ? dl : dl * g;
      outR[i] = bypass ? dr : dr * g;
    }
  };

  if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
    var silence = new Float32Array(128);
    class LimiterProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [
          { name: 'ceiling', defaultValue: 0.8912509381337456, minValue: 0.01, maxValue: 1, automationRate: 'k-rate' },
          { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
        ];
      }
      constructor() {
        super();
        this.core = new LookaheadLimiterCore(sampleRate);
      }
      process(inputs, outputs, parameters) {
        var input = inputs[0] || [];
        var output = outputs[0];
        var inL = input[0] || silence;
        var inR = input[1] || inL;
        var outL = output[0];
        var outR = output[1] || output[0];
        this.core.process(inL, inR, outL, outR, outL.length, parameters.ceiling[0], parameters.bypass[0] >= 0.5);
        return true;
      }
    }
    registerProcessor('cdc-limiter', LimiterProcessor);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { LookaheadLimiterCore: LookaheadLimiterCore };
})();
