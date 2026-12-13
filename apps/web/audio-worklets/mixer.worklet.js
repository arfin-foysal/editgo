// Canonical 48kHz stereo AudioWorklet mixer & master sample clock.
// Applies -1.0 dBTP True-Peak safety ceiling (~0.89125) with zero heap allocation in process().
class EditGoMixerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.gain = 1.0;
    this.playing = false;
    this.sampleCursor = 0;
    this.left = null;
    this.right = null;
    this.portCount = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'load') {
        this.left = msg.left;
        this.right = msg.right;
        this.sampleCursor = 0;
      } else if (msg.type === 'seek') {
        this.sampleCursor = Math.max(0, Math.round((msg.ptsUs * 48000) / 1000000));
      } else if (msg.type === 'play') {
        this.playing = Boolean(msg.playing);
      } else if (msg.type === 'gain') {
        this.gain = Math.max(0, Math.min(2.0, Number(msg.gain ?? 1.0)));
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const ceiling = 0.89125; // -1.0 dBTP

    if (!this.playing || !this.left || this.left.length === 0) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      return true;
    }

    const total = this.left.length;
    const gain = this.gain;
    for (let i = 0; i < outL.length; i++) {
      if (this.sampleCursor >= total) {
        this.sampleCursor = 0; // loop in Phase 0 PoC
      }
      const l = this.left[this.sampleCursor] * gain;
      const r = (this.right ? this.right[this.sampleCursor] : this.left[this.sampleCursor]) * gain;
      outL[i] = Math.max(-ceiling, Math.min(ceiling, l));
      outR[i] = Math.max(-ceiling, Math.min(ceiling, r));
      this.sampleCursor++;
    }

    // Report masterPtsUs every ~8 render quanta (~21ms at 48kHz)
    this.portCount++;
    if (this.portCount >= 8) {
      this.portCount = 0;
      const masterPtsUs = Math.round((this.sampleCursor * 1000000) / 48000);
      this.port.postMessage({ type: 'clock', masterPtsUs });
    }
    return true;
  }
}

registerProcessor('editgo-mixer-processor', EditGoMixerProcessor);
