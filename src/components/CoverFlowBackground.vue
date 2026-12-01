<template>
  <div class="cover-flow-bg" ref="container" :style="{ opacity: visible ? 1 : 0 }">
    <canvas ref="canvas"></canvas>
  </div>
</template>

<script>
import { kickEnvelope } from '../utils/audioPulse';

/*
 * 播放背景（默认）：直接用封面当贴图流动，接口与 NewBgAlternative 一致。
 *   - 封面缩成 64×64 预模糊贴图，三层以不同速度旋转 + 两级流场扭曲后采样；
 *     颜色分布直接来自封面，不再提取色板（小面积的点缀色也能保留）。
 *   - 提饱和、按封面平均亮度自适应压暗、单像素亮度上限，保证白色歌词可读。
 *   - 底鼓（utils/kickDetector）来时色块边缘短暂变清晰。
 *   - 切歌两张贴图交叉淡化；1/4 分辨率渲染、30fps 上限。原生 WebGL，不依赖 three.js。
 * 参数来自 2026-12 本地对照页调出来的结果。
 */
const TUNING = {
  saturation: 1.05,
  brightness: 1.0,
  speed: 0.4,
  warp: 1.0,
  luminanceCap: 0.9,
  kickEdge: 0.4
};
const DOWNSCALE = 4;
const FRAME_INTERVAL = 1000 / 30;
const CROSSFADE_MS = 1500;
const TEX_SIZE = 64;

const VERT = `attribute vec2 position; varying vec2 vUv;
void main() { vUv = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }`;

const FRAG = `precision highp float;
uniform sampler2D uTex;
uniform sampler2D uPrev;
uniform float uMix;
uniform float uTime;
uniform vec2 uResolution;
uniform float uSat;
uniform float uBright;
uniform float uWarp;
uniform float uAvgLum;
uniform float uCap;
uniform float uEdge;
varying vec2 vUv;

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x_ = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x_) - 0.5;
  vec3 ox = floor(x_ + 0.5);
  vec3 a0 = x_ - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

vec3 field(sampler2D tex, vec2 w, float t) {
  vec3 c1 = texture2D(tex, rot(w * 0.62, t * 0.9) + 0.5).rgb;
  vec3 c2 = texture2D(tex, rot(w * 0.85 + vec2(0.18, -0.12), -t * 1.3 + 1.7) + 0.5).rgb;
  vec3 c3 = texture2D(tex, rot(w * 0.48 + vec2(-0.14, 0.2), t * 0.6 + 3.1) + 0.5).rgb;
  // 底鼓：色块之间的过渡带短暂变窄，边缘变清晰
  float e = 0.26 * uEdge;
  float n1 = 0.5 + 0.5 * snoise(w * 0.9 + vec2(t * 0.7, -t * 0.5) + 11.0);
  float n2 = 0.5 + 0.5 * snoise(w * 0.8 - vec2(t * 0.4, t * 0.6) - 4.0);
  float m1 = smoothstep(0.15 + e, 0.85 - e, n1);
  float m2 = smoothstep(0.25 + e, 0.95 - e, n2);
  return mix(mix(c1, c2, m1), c3, m2 * 0.65);
}

void main() {
  vec2 p = vUv - 0.5;
  p.x *= uResolution.x / uResolution.y;
  float t = uTime * 0.05;
  vec2 q = vec2(snoise(p * 1.1 + vec2(t, -t * 0.7)), snoise(p * 1.1 + vec2(-t * 0.8, t) + 7.3));
  vec2 w = p + 0.26 * uWarp * q;
  vec2 r = vec2(snoise(w * 1.7 + vec2(3.1 + t * 1.3, 0.0)), snoise(w * 1.7 + vec2(0.0, -5.7 - t * 1.1)));
  w += 0.12 * uWarp * r;

  // 只有切歌交叉淡化的 1.5 秒里才需要算旧封面，平时只算一份（uMix 是统一变量，分支对所有像素一致）
  vec3 col = field(uTex, w, t);
  if (uMix < 0.999) col = mix(field(uPrev, w, t), col, uMix);
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat);
  // 亮封面整体多压一些（按封面平均亮度自适应），暗封面基本不动
  col = max(col, 0.0) * uBright * mix(1.0, 0.72, smoothstep(0.35, 0.75, uAvgLum));
  col = col / (1.0 + col * 0.45);
  // 单像素亮度上限：只缩放亮度不改色相
  float L = dot(col, vec3(0.299, 0.587, 0.114));
  col *= mix(1.0, uCap / max(L, uCap), 0.85);
  float v = 1.0 - smoothstep(0.35, 1.15, length(vUv - 0.5));
  col *= mix(0.72, 1.0, v);
  col += (fract(sin(dot(vUv * uResolution + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export default {
  name: 'CoverFlowBackground',
  props: {
    visible: { type: Boolean, default: false },
    coverImage: { type: String, default: '' }
  },
  emits: ['ready', 'palette-ready'],
  data() {
    return {
      // 是否已拿到过第一张封面；之前父层不显示本背景
      paletteReady: false
    };
  },
  created() {
    // WebGL 对象和渲染状态都不需要响应式
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.texCur = null;
    this.texPrev = null;
    this.lumCur = 0.3;
    this.lumPrev = 0.3;
    this.mixStart = -Infinity;
    this.isPaused = false;
    this.animationId = null;
    this.lastRenderTime = 0;
    this.lastFrameTime = 0;
    this.clock = 0;
    this.frameCount = 0;
    this.extractToken = 0;
    this.lyricDark = null;
    this.reportedLum = null;
  },
  watch: {
    coverImage(newCover, oldCover) {
      if (newCover && newCover !== oldCover) this.loadCover(newCover);
    }
  },
  mounted() {
    const canvas = this.$refs.canvas;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('resize', this.onResize);
    this.initGL();
    this.animate();
    // 异步组件：父层挂载时的暂停调用会落空，就绪后交给父层重新决定是否渲染
    this.$emit('ready');
    if (this.coverImage) this.loadCover(this.coverImage);
  },
  beforeUnmount() {
    this.pauseRendering();
    window.removeEventListener('resize', this.onResize);
    const canvas = this.$refs.canvas;
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', this.onContextLost);
      canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    if (this.gl) {
      this.gl.deleteTexture(this.texCur);
      this.gl.deleteTexture(this.texPrev);
      this.gl.deleteProgram(this.program);
      const lose = this.gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  },
  methods: {
    initGL() {
      const canvas = this.$refs.canvas;
      const gl = canvas.getContext('webgl', {
        antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false,
        powerPreference: 'low-power'
      });
      if (!gl) {
        console.error('[CoverFlowBackground] WebGL unavailable');
        return;
      }
      const compile = (type, src) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          console.error('[CoverFlowBackground]', gl.getShaderInfoLog(shader));
        }
        return shader;
      };
      const program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      gl.useProgram(program);

      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

      const names = ['uTex', 'uPrev', 'uMix', 'uTime', 'uResolution', 'uSat', 'uBright', 'uWarp', 'uAvgLum', 'uCap', 'uEdge'];
      this.uniforms = {};
      names.forEach(n => { this.uniforms[n] = gl.getUniformLocation(program, n); });

      this.gl = gl;
      this.program = program;
      this.texCur = this.createTexture();
      this.texPrev = this.createTexture();
      this.onResize();
    },

    createTexture() {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([20, 20, 24]));
      return tex;
    },

    // 封面 → 64×64 预模糊小图（贴图的双线性插值本身就是大半径模糊）
    makeCoverTexture(img) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TEX_SIZE;
      const ctx = canvas.getContext('2d');
      if ('filter' in ctx) {
        ctx.filter = 'blur(3px)';
        ctx.drawImage(img, -6, -6, TEX_SIZE + 12, TEX_SIZE + 12);
        ctx.filter = 'none';
      } else {
        // 旧版 Safari 不支持 canvas filter：先缩到很小再放大，效果接近
        const small = document.createElement('canvas');
        small.width = small.height = 20;
        small.getContext('2d').drawImage(img, 0, 0, 20, 20);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(small, 0, 0, TEX_SIZE, TEX_SIZE);
      }
      const data = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
      }
      return { canvas, avgLum: sum / (data.length / 4) };
    },

    loadCover(url) {
      // 快速切歌时只认最后一次请求
      const token = ++this.extractToken;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (token !== this.extractToken || !this.gl) return;
        const { canvas, avgLum } = this.makeCoverTexture(img);
        const gl = this.gl;
        [this.texCur, this.texPrev] = [this.texPrev, this.texCur];
        gl.bindTexture(gl.TEXTURE_2D, this.texCur);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
        this.lumPrev = this.lumCur;
        this.lumCur = avgLum;
        // 正在显示时交叉淡化（切歌）；暂停中或第一次直接到位并补画一帧，免得显示出来时还是旧画面
        if (this.isPaused || !this.paletteReady) {
          this.mixStart = -Infinity;
          this.render(performance.now());
        } else {
          this.mixStart = performance.now();
        }
        this.markReady();
      };
      img.onerror = (error) => {
        if (token !== this.extractToken) return;
        console.error('[CoverFlowBackground] Failed to load cover image:', error);
        this.markReady();
      };
      img.src = url;
    },

    markReady() {
      if (this.paletteReady) return;
      this.paletteReady = true;
      this.$emit('palette-ready');
    },

    render(now) {
      const gl = this.gl;
      if (!gl || gl.isContextLost()) return;
      const canvas = this.$refs.canvas;
      const u = this.uniforms;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texCur);
      gl.uniform1i(u.uTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texPrev);
      gl.uniform1i(u.uPrev, 1);
      const k = Math.min(1, Math.max(0, (now - this.mixStart) / CROSSFADE_MS));
      const eased = k * k * (3 - 2 * k);
      gl.uniform1f(u.uMix, eased);
      gl.uniform1f(u.uAvgLum, this.lumPrev + (this.lumCur - this.lumPrev) * eased);
      gl.uniform1f(u.uTime, this.clock);
      gl.uniform2f(u.uResolution, window.innerWidth, window.innerHeight);
      gl.uniform1f(u.uSat, TUNING.saturation);
      gl.uniform1f(u.uBright, TUNING.brightness);
      gl.uniform1f(u.uWarp, TUNING.warp);
      gl.uniform1f(u.uCap, TUNING.luminanceCap);
      gl.uniform1f(u.uEdge, Math.min(1, kickEnvelope(now / 1000) * TUNING.kickEdge));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 每秒从实际画面采样一次亮度，供沉浸歌词判断用深色还是浅色字
      if (++this.frameCount % 30 === 1) this.sampleLuminance();
    },

    sampleLuminance() {
      const gl = this.gl;
      const canvas = this.$refs.canvas;
      const w = canvas.width;
      const h = canvas.height;
      if (!w || !h) return;
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let sum = 0;
      let n = 0;
      for (let i = 0; i < pixels.length; i += 4 * 7) {
        sum += (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255;
        n++;
      }
      const lum = sum / n;
      // 变化超过 0.02 才上报，避免每秒都触发一次响应式更新
      if (this.reportedLum === null || Math.abs(lum - this.reportedLum) > 0.02) {
        this.reportedLum = lum;
        this.$store.commit('SetMusicBgLuminance', lum);
      }
      const isDark = lum < 0.58;
      if (isDark !== this.lyricDark) {
        this.lyricDark = isDark;
        this.$store.commit('SetLyricDarkMode', isDark);
      }
    },

    animate() {
      if (this.isPaused) return;
      this.animationId = requestAnimationFrame(this.animate);
      const now = performance.now();
      if (now - this.lastRenderTime < FRAME_INTERVAL) return;
      // 只在渲染时推进时间：暂停恢复后画面接着流，不会跳
      const dt = this.lastFrameTime ? Math.min(100, now - this.lastFrameTime) : 0;
      this.lastFrameTime = now;
      this.clock += (dt / 1000) * TUNING.speed;
      this.lastRenderTime = now - ((now - this.lastRenderTime) % FRAME_INTERVAL);
      this.render(now);
    },

    pauseRendering() {
      this.isPaused = true;
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
    },

    resumeRendering() {
      if (!this.isPaused) return;
      this.isPaused = false;
      this.lastFrameTime = 0;
      this.animate();
    },

    onResize() {
      const canvas = this.$refs.canvas;
      if (!canvas) return;
      canvas.width = Math.max(1, Math.floor(window.innerWidth / DOWNSCALE));
      canvas.height = Math.max(1, Math.floor(window.innerHeight / DOWNSCALE));
      if (this.isPaused) this.render(performance.now());
    },

    onContextLost(e) {
      e.preventDefault();
      if (this.animationId) cancelAnimationFrame(this.animationId);
      this.animationId = null;
    },

    onContextRestored() {
      this.initGL();
      if (this.coverImage) {
        this.paletteReady = false;
        this.loadCover(this.coverImage);
      }
      if (!this.isPaused) this.animate();
    }
  }
};
</script>

<style scoped>
.cover-flow-bg {
  position: fixed;
  /* 与 NewBgAlternative 一致：上下多铺出安全区，配合 scale 放大，iOS PWA 首帧视口偏移时不露黑边 */
  top: calc(-1 * env(safe-area-inset-top, 0px));
  left: 0;
  width: 100vw;
  height: 100vh;
  height: 100lvh;
  z-index: 0;
  pointer-events: none;
  transition: opacity 0.8s ease-in-out;
  transform: scale(1.25);
  transform-origin: center center;
  background: #141418;
}

.cover-flow-bg canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
