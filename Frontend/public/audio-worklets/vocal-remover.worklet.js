/**
 * Free vocal remover (AudioWorklet): Mid/Side tricks, no AI. Works only when the lead vocal sits in the CENTRE of the
 * stereo image (most pop / karaoke-style mixes) and cannot work on a mono file. Same file for the live preview and the
 * offline export, and `require`d by the Node unit tests (see the bottom).
 * Modes (the `mode` parameter): 0 off, 1 classic, 2 keep bass, 3 vocal band.
 *   classic    out = Side = (L - R) / 2, both ears: everything that is identical in L and R disappears.
 *   keep bass  Side + the centre below ~120 Hz (24 dB/oct low-pass): the kick and bass line do not vanish with the voice.
 *   vocal band the centre loses only 200 Hz - 5 kHz (where voices live); stereo instruments and the stereo image stay.
 * Not here: AI separation (a later stage, needs a server GPU) and the routing (engine/graph.ts).
 */
(function () {
  function Biquad(type, sampleRate, f0, q) {
    var w0 = (2 * Math.PI * f0) / sampleRate;
    var alpha = Math.sin(w0) / (2 * q);
    var cos = Math.cos(w0);
    var a0 = 1 + alpha;
    if (type === 'lowpass') {
      this.b0 = (1 - cos) / 2 / a0; this.b1 = (1 - cos) / a0; this.b2 = (1 - cos) / 2 / a0;
    } else {
      this.b0 = (1 + cos) / 2 / a0; this.b1 = -(1 + cos) / a0; this.b2 = (1 + cos) / 2 / a0;
    }
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
    this.z1 = 0;
    this.z2 = 0;
  }
  Biquad.prototype.process = function (x) {
    var y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  };

  var BUTTERWORTH_Q = 0.7071067811865476;

  function VocalRemoverCore(sampleRate) {
    // The filters always run (cheap) so switching modes never starts from stale state.
    this.bassA = new Biquad('lowpass', sampleRate, 120, BUTTERWORTH_Q);
    this.bassB = new Biquad('lowpass', sampleRate, 120, BUTTERWORTH_Q);
    this.bandHigh = new Biquad('highpass', sampleRate, 200, BUTTERWORTH_Q);
    this.bandLow = new Biquad('lowpass', sampleRate, 5000, BUTTERWORTH_Q);
  }

  VocalRemoverCore.prototype.process = function (inL, inR, outL, outR, n, mode) {
    for (var i = 0; i < n; i += 1) {
      var l = inL[i];
      var r = inR[i];
      var mid = (l + r) * 0.5;
      var side = (l - r) * 0.5;
      var bass = this.bassB.process(this.bassA.process(mid));
      var band = this.bandLow.process(this.bandHigh.process(mid));
      if (mode === 1) {
        outL[i] = side; outR[i] = side;
      } else if (mode === 2) {
        outL[i] = side + bass; outR[i] = side + bass;
      } else if (mode === 3) {
        var rest = mid - band;
        outL[i] = rest + side; outR[i] = rest - side;
      } else {
        outL[i] = l; outR[i] = r;
      }
    }
  };

  if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
    var silence = new Float32Array(128);
    class VocalRemoverProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [{ name: 'mode', defaultValue: 0, minValue: 0, maxValue: 3, automationRate: 'k-rate' }];
      }
      constructor() {
        super();
        this.core = new VocalRemoverCore(sampleRate);
      }
      process(inputs, outputs, parameters) {
        var input = inputs[0] || [];
        var output = outputs[0];
        var inL = input[0] || silence;
        var inR = input[1] || inL;
        var outL = output[0];
        var outR = output[1] || output[0];
        this.core.process(inL, inR, outL, outR, outL.length, Math.round(parameters.mode[0]));
        return true;
      }
    }
    registerProcessor('cdc-vocal-remover', VocalRemoverProcessor);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { VocalRemoverCore: VocalRemoverCore };
})();
