// 播放器与背景之间共享的底鼓状态。故意不放进 vuex：每帧都在变，走响应式只会白白触发更新。
// 写：MusicPlayer 的分析循环（kickDetector）；读：背景的渲染循环。
export const audioPulse = {
  lastKick: -1,   // 最近一次底鼓的时间（performance.now() / 1000）
  strength: 0     // 那次底鼓的强度 0–1
};

// 底鼓包络：每次底鼓后按 0.22 秒的时间常数指数衰减
export function kickEnvelope(nowSec) {
  if (audioPulse.lastKick < 0) return 0;
  return audioPulse.strength * Math.exp(-(nowSec - audioPulse.lastKick) / 0.22);
}

export function resetAudioPulse() {
  audioPulse.lastKick = -1;
  audioPulse.strength = 0;
}
