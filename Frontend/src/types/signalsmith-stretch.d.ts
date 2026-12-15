// Types for signalsmith-stretch (the package ships none). Only the parts the Audio Studio engine uses; see the
// package README for the full API.
declare module 'signalsmith-stretch' {
  export interface StretchSchedule {
    /** Audio-context time of the change. */
    output?: number;
    active?: boolean;
    /** Position in the input buffer, seconds. */
    input?: number;
    rate?: number;
    semitones?: number;
    tonalityHz?: number;
    formantSemitones?: number;
    formantCompensation?: boolean;
    formantBaseHz?: number;
    loopStart?: number;
    loopEnd?: number;
  }

  export interface StretchNode extends AudioWorkletNode {
    /** Current input position in seconds (updated through setUpdateInterval). */
    inputTime: number;
    schedule(change: StretchSchedule): Promise<unknown>;
    addBuffers(buffers: Float32Array[]): Promise<number>;
    dropBuffers(toSeconds?: number): Promise<unknown>;
    setUpdateInterval(seconds: number, callback?: (inputTime: number) => void): Promise<unknown>;
    latency(): Promise<number>;
  }

  export default function SignalsmithStretch(audioContext: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
}
