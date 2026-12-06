/**
 * Microphone recorder (AudioWorklet) for the Vocal Booth. Captures the first input channel from a given audio-context
 * frame on, and posts the samples to the page in chunks of ~46 ms, each stamped so the page knows exactly which
 * context frame the first recorded sample belongs to. That stamp is what lets the take line up with the backing track:
 * both run on the same context clock. The core class is also `require`d by the Node unit tests (see the bottom).
 * Not here: the microphone stream, latency compensation and effects (components/audioStudio/booth/).
 */
(function () {
  var CHUNK = 2048;

  function RecorderCore() {
    this.active = false;
    this.startFrame = 0;
    this.buffer = new Float32Array(CHUNK);
    this.fill = 0;
    this.firstFrame = -1;
    this.sent = 0;
    this.peak = 0;
    this.chunks = [];
  }

  RecorderCore.prototype.start = function (frame) {
    this.active = true;
    this.startFrame = frame;
    this.fill = 0;
    this.firstFrame = -1;
    this.sent = 0;
    this.peak = 0;
  };

  RecorderCore.prototype.flush = function () {
    if (this.fill === 0) return;
    var samples = this.buffer.slice(0, this.fill);
    this.chunks.push({ type: 'chunk', first: this.firstFrame, offset: this.sent, samples: samples, peak: this.peak });
    this.sent += this.fill;
    this.fill = 0;
    this.peak = 0;
  };

  /** `frame` is the context frame of channel[0]. Frames before `startFrame` are skipped. */
  RecorderCore.prototype.process = function (channel, frame) {
    if (!this.active || !channel) return;
    var from = 0;
    if (frame + channel.length <= this.startFrame) return;
    if (frame < this.startFrame) from = this.startFrame - frame;
    if (this.firstFrame < 0) this.firstFrame = frame + from;
    for (var i = from; i < channel.length; i += 1) {
      var v = channel[i];
      this.buffer[this.fill] = v;
      this.fill += 1;
      var a = v < 0 ? -v : v;
      if (a > this.peak) this.peak = a;
      if (this.fill === CHUNK) this.flush();
    }
  };

  RecorderCore.prototype.stop = function () {
    this.flush();
    this.active = false;
  };

  if (typeof AudioWorkletProcessor !== 'undefined') {
    class RecorderProcessor extends AudioWorkletProcessor {
      constructor() {
        super();
        this.core = new RecorderCore();
        this.port.onmessage = (event) => {
          if (event.data.type === 'start') this.core.start(event.data.frame);
          else if (event.data.type === 'stop') {
            this.core.stop();
            this.drain();
            this.port.postMessage({ type: 'stopped', first: this.core.firstFrame });
          }
        };
      }
      drain() {
        var chunks = this.core.chunks;
        this.core.chunks = [];
        for (var i = 0; i < chunks.length; i += 1) this.port.postMessage(chunks[i], [chunks[i].samples.buffer]);
      }
      process(inputs) {
        var input = inputs[0];
        if (this.core.active && input && input[0]) {
          this.core.process(input[0], currentFrame);
          if (this.core.chunks.length) this.drain();
        }
        return true;
      }
    }
    registerProcessor('cdc-recorder', RecorderProcessor);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { RecorderCore: RecorderCore };
})();
