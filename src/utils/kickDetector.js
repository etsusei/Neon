import { audioPulse } from './audioPulse';

/*
 * 底鼓检测：只看 35–110Hz 能量的「突增」（频谱通量），而不是能量本身。
 * 底鼓从几乎无声瞬间炸开，突增大；贝斯是持续音，突增小。
 * 触发条件：
 *   1. 突增超过最近约 1 秒的均值 + 1.6 倍标准差（自适应响度）
 *   2. 突增达到最近约 2 秒峰值的 55%（挡住反拍贝斯，否则四分音符的鼓会变成八分音符的响应）
 *   3. 距上次触发至少 150ms
 * 需要一个不做平滑的 AnalyserNode（smoothingTimeConstant = 0），否则起音会被抹掉。
 */
export default class KickDetector {
  constructor() {
    this.reset();
  }

  reset() {
    this.hist = [];
    this.prev1 = 0;
    this.prev2 = 0;
    this.peakFlux = 0;
    this.lastHit = -1;
    this.lastT = 0;
    this.bins = null;
  }

  update(analyser, sampleRate) {
    if (!analyser) return;
    const now = performance.now() / 1000;
    const dt = this.lastT ? Math.min(0.1, now - this.lastT) : 0.016;
    this.lastT = now;

    if (!this.bins || this.bins.length !== analyser.frequencyBinCount) {
      this.bins = new Float32Array(analyser.frequencyBinCount);
    }
    analyser.getFloatFrequencyData(this.bins);

    const hz = sampleRate / analyser.fftSize;
    const lo = Math.max(1, Math.floor(35 / hz));
    const hi = Math.ceil(110 / hz);
    let energy = 0;
    for (let i = lo; i <= hi; i++) energy += Math.pow(10, this.bins[i] / 20);

    const flux = Math.max(0, energy - Math.min(this.prev1, this.prev2));
    this.prev2 = this.prev1;
    this.prev1 = energy;

    const h = this.hist;
    h.push(flux);
    if (h.length > 60) h.shift();
    let mean = 0;
    for (const v of h) mean += v;
    mean /= h.length;
    let variance = 0;
    for (const v of h) variance += (v - mean) * (v - mean);
    const threshold = mean + 1.6 * Math.sqrt(variance / h.length);

    this.peakFlux = Math.max(this.peakFlux * Math.pow(0.5, dt / 2), flux);

    if (h.length > 20 && flux > threshold && flux > 0.55 * this.peakFlux && flux > 0.02 && now - this.lastHit > 0.15) {
      this.lastHit = now;
      audioPulse.lastKick = now;
      audioPulse.strength = 0.65 + 0.35 * Math.min(1, flux / (threshold * 1.8));
    }
  }
}
