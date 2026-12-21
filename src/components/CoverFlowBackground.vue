<template>
  <div class="cover-flow-bg" ref="container">
    <canvas ref="canvas"></canvas>
    <!-- 没有合成步骤时（登录页等）用静止噪声图叠出同样的颗粒；那里的玻璃走 backdrop-filter，磨砂会把它抹掉 -->
    <div v-if="!glassCompositor && grainStrength > 0" class="cover-flow-grain" :style="grainStyle"></div>
  </div>
</template>

<script>
import { kickEnvelope } from '../utils/audioPulse';
import { createProgram } from '../utils/glProgram';
import GlassCompositor from '../utils/glassCompositor';

/*
 * 流动背景：待机和播放是同一块画布、同一套流动，只是颜色来源不同，用「封面混合度」在两者之间平滑过渡。
 *   - 流动：三层以不同速度旋转 + 两级流场扭曲后采样；1/4 分辨率渲染、30fps 上限，原生 WebGL。
 *   - 待机颜色（光谱单色系）：五个色块像一张抽象封面的构图，按冷夜的结构配色（深底、深浅不同的同色、
 *     一块相近色、淡色亮点），基础色相随时间沿光谱走一圈、鲜艳度来回游走，各块之间错开一点（= 时间差）。
 *     用 OKLCH 计算，任何色相下明暗一致。
 *   - 播放颜色：封面缩成 64×64 预模糊贴图，颜色分布直接来自封面；切歌两张贴图交叉淡化。
 *     底鼓（utils/kickDetector）来时色块边缘短暂变清晰。
 *   - 开始 / 停止播放：形状和流动不中断，同一片流动的颜色从光谱色过渡到封面色，反之亦然。
 *   - 统一后期：提饱和、亮封面自适应压暗、单像素亮度上限，保证白色歌词可读。
 *   - glassCompositor：面板的玻璃效果画在这块画布里（见 utils/glassCompositor.js）。
 * 参数来自 2026-12 的两个本地对照页。
 */
const TUNING = {
  saturation: 1.05,
  brightness: 1.0,
  speed: 0.165,
  warp: 1.0,
  luminanceCap: 0.9,
  kickEdge: 0.4
};
const SPECTRAL = {
  period: 60,      // 色相走完一圈的秒数
  hueStep: 8,      // 相邻色块的色相差（度）
  // 鲜艳度不固定：在 chromaMin–chromaMax 之间随时间来回游走（周期与色相错开，组合起来几乎不重复），
  // 各色块的游走也依次错开一点
  chromaMin: 1.0,
  chromaMax: 2.0,
  chromaPeriod: 41,
  grad: 0.12,      // 块内沿色相的渐变
  lift: 0.3,       // 小亮点在当前色上的提亮
  startHue: 0.65   // 起始色相（0–1，0.65 ≈ 蓝）
};
const DOWNSCALE = 4;
const FRAME_INTERVAL = 1000 / 30;
const CROSSFADE_MS = 1500;     // 切歌：新旧封面交叉淡化
const COVER_FADE_S = 1.2;      // 开始 / 停止播放：光谱色 ↔ 封面色
const TEX_SIZE = 64;
const SPECTRAL_LUM = 0.3;
// 静止颗粒（磨砂纸感）：每个像素 ±GRAIN 的明暗扰动，只加在面板外的背景上，微微一点质感
const GRAIN = 0.01;
// 叠加用的噪声图（128×128 灰度，中值 50% 灰），只生成一次
let grainTileUrl = null;
function grainTile() {
  if (grainTileUrl) return grainTileUrl;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (Math.random() + Math.random() - 1) * 127;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grainTileUrl = c.toDataURL();
  return grainTileUrl;
}      // 光谱色整体偏暗，用作自适应压暗的平均亮度（不触发压暗）

const VERT = `attribute vec2 position; varying vec2 vUv;
void main() { vUv = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }`;

const FRAG = `precision highp float;
uniform sampler2D uTex;        // 当前封面
uniform sampler2D uPrev;       // 上一张封面（切歌交叉淡化用）
uniform sampler2D uMask;       // 待机色块遮罩：R/G/B = 大色块 / 中色块 / 斜带
uniform sampler2D uMask2;      // 待机色块遮罩：R = 小亮点（其余为铺底）
uniform float uMix;            // 新旧封面混合
uniform float uCoverMix;       // 0 = 光谱色（待机），1 = 封面色（播放）
uniform float uTime;
uniform vec2 uResolution;
uniform float uSat;
uniform float uBright;
uniform float uWarp;
uniform float uAvgLum;
uniform float uCap;
uniform float uEdge;
uniform float uHue;
uniform float uHueStep;
uniform float uChromaMid;
uniform float uChromaAmp;
uniform float uChromaPhase;
uniform float uGrad;
uniform float uLift;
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

// OKLCH → sRGB（感知均匀：走到任何色相，画面明暗都一致）
vec3 oklch(float L, float C, float h) {
  float a = C * cos(h), b = C * sin(h);
  float l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  float m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  float s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  float l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  vec3 lin = vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                 -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                 -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  lin = clamp(lin, 0.0, 1.0);
  return mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
}
// 冷夜的结构：k = 0 铺底 / 1 大色块 / 2 中色块（相近色）/ 3 斜带 / 4 亮点
vec3 spectral(float k, float g) {
  float L, C, off;
  if (k < 0.5)      { L = 0.20; C = 0.035; off = 0.0; }
  else if (k < 1.5) { L = 0.30; C = 0.065; off = 1.0; }
  else if (k < 2.5) { L = 0.38; C = 0.045; off = -2.0; }
  else if (k < 3.5) { L = 0.56; C = 0.105; off = 0.5; }
  else              { L = 0.80; C = 0.070; off = -1.0; }
  float h = 6.2831853 * (uHue + g) + radians(uHueStep) * off;
  float chroma = uChromaMid + uChromaAmp * sin(uChromaPhase - k * 0.5);
  return oklch(L, C * chroma, h);
}
// 待机颜色：按遮罩把五个色块的颜色依次盖上去（边缘混合的是两个真实颜色，不会冒出中间色）
vec3 spectralAt(vec2 uv) {
  vec3 m = texture2D(uMask, uv).rgb;
  float spot = texture2D(uMask2, uv).r;
  float g = uGrad * 0.25 * (uv.x - uv.y);
  // 遮罩内部大部分像素只有一层颜色。只在有贡献时计算昂贵的 OKLCH 转换。
  vec3 col = vec3(0.0);
  if (spot < 1.0) {
    if (m.b < 1.0) {
      if (m.g < 1.0) {
        if (m.r < 1.0) col = spectral(0.0, g);
        if (m.r > 0.0) col = mix(col, spectral(1.0, g), m.r);
      }
      if (m.g > 0.0) col = mix(col, spectral(2.0, g), m.g);
    }
    if (m.b > 0.0) col = mix(col, spectral(3.0, g), m.b);
  }
  if (spot <= 0.0) return col;
  vec3 sc = spectral(4.0, g);
  sc += (1.0 - sc) * uLift;
  return mix(col, sc, spot);
}
// 播放颜色：封面；只有切歌交叉淡化的 1.5 秒里才采样旧封面
vec3 coverAt(vec2 uv) {
  vec3 c = texture2D(uTex, uv).rgb;
  if (uMix < 0.999) c = mix(texture2D(uPrev, uv).rgb, c, uMix);
  return c;
}
// 平时只算一种颜色来源，只有开始 / 停止播放的过渡里两种都算（统一变量分支，对所有像素一致）
vec3 sampleAt(vec2 uv) {
  if (uCoverMix >= 0.999) return coverAt(uv);
  vec3 s = spectralAt(uv);
  if (uCoverMix <= 0.001) return s;
  return mix(s, coverAt(uv), uCoverMix);
}

vec3 field(vec2 w, float t) {
  vec3 c1 = sampleAt(rot(w * 0.62, t * 0.9) + 0.5);
  vec3 c2 = sampleAt(rot(w * 0.85 + vec2(0.18, -0.12), -t * 1.3 + 1.7) + 0.5);
  vec3 c3 = sampleAt(rot(w * 0.48 + vec2(-0.14, 0.2), t * 0.6 + 3.1) + 0.5);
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

  vec3 col = field(w, t);
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat);
  // 亮封面整体多压一些（按平均亮度自适应），暗的基本不动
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

const UNIFORMS = ['uTex', 'uPrev', 'uMask', 'uMask2', 'uMix', 'uCoverMix', 'uTime', 'uResolution', 'uSat', 'uBright',
  'uWarp', 'uAvgLum', 'uCap', 'uEdge', 'uHue', 'uHueStep', 'uChromaMid', 'uChromaAmp', 'uChromaPhase', 'uGrad', 'uLift'];

const ease = k => k * k * (3 - 2 * k);

export default {
  name: 'CoverFlowBackground',
  props: {
    coverImage: { type: String, default: '' },
    // 是否显示封面颜色（播放中 / 展开播放器）；false 时是待机的光谱色。封面加载好之前保持光谱色
    coverActive: { type: Boolean, default: false },
    // 合成器模式：面板的玻璃效果画在这块画布里（见 utils/glassCompositor.js）
    glassCompositor: { type: Boolean, default: false },
    trackLuminance: { type: Boolean, default: true }
  },
  emits: ['ready', 'glass-failed', 'restored', 'luminance'],
  computed: {
    grainStrength() {
      return GRAIN;
    },
    // overlay 混合在暗背景上的扰动约为 不透明度 × 背景亮度（≈0.25），换算成与着色器相同的强度
    grainStyle() {
      return {
        backgroundImage: `url(${grainTile()})`,
        opacity: Math.min(1, GRAIN * 4)
      };
    }
  },
  created() {
    // WebGL 对象和渲染状态都不需要响应式
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.texCur = null;
    this.texPrev = null;
    this.texMask = null;
    this.texMask2 = null;
    this.coverLoaded = false;
    this.lumCur = 0.3;
    this.lumPrev = 0.3;
    this.mixStart = -Infinity;
    this.coverMix = 0;          // 当前的封面混合度（线性，着色器里再缓动）
    this.isPaused = false;
    this.animationId = null;
    this.lastRenderTime = 0;
    this.lastFrameTime = 0;
    this.clock = 0;             // 流动时钟（只在渲染时推进，暂停恢复后接着流）
    this.spectralClock = 0;     // 光谱色游走的秒数（同上）
    this.frameCount = 0;
    this.extractToken = 0;
    this.coverRequest = null;
    this.lumPixels = null;
    this.reportedLum = null;
    this.compositor = null;
    this.buffer = null;
    this.positionLoc = 0;
    this.sceneW = 1;
    this.sceneH = 1;
  },
  watch: {
    coverImage(newCover, oldCover) {
      if (newCover !== oldCover) this.loadCover(newCover);
    },
    glassCompositor() {
      this.setupCompositor();
      this.onResize();
    }
  },
  mounted() {
    const canvas = this.$refs.canvas;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('resize', this.onResize);
    this.startRenderer();
  },
  beforeUnmount() {
    this.pauseRendering();
    window.removeEventListener('resize', this.onResize);
    const canvas = this.$refs.canvas;
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', this.onContextLost);
      canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    const gl = this.gl;
    this.disposeGL();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  },
  methods: {
    startRenderer(restoring = false) {
      try {
        this.initGL();
      } catch (error) {
        this.disposeGL();
        this.$emit('glass-failed');
        // 无 WebGL 时保留原先 #141418 底色，通知父层使用浅色前景和 CSS 玻璃。
        this.$emit('luminance', 0.08);
        return;
      }
      if (restoring) this.$emit('restored');
      if (!this.isPaused) this.animate();
      this.$emit('ready');
      if (this.coverImage) this.loadCover(this.coverImage);
    },

    disposeGL() {
      this.cancelCover();
      if (this.animationId != null) cancelAnimationFrame(this.animationId);
      this.animationId = null;
      const gl = this.gl;
      if (gl && !gl.isContextLost()) {
        this.compositor?.dispose();
        for (const tex of [this.texCur, this.texPrev, this.texMask, this.texMask2]) {
          if (tex) gl.deleteTexture(tex);
        }
        if (this.program) gl.deleteProgram(this.program);
        if (this.buffer) gl.deleteBuffer(this.buffer);
      }
      this.gl = this.program = this.compositor = this.buffer = null;
      this.texCur = this.texPrev = this.texMask = this.texMask2 = null;
      this.uniforms = {};
      this.coverLoaded = false;
      this.coverMix = this.lastFrameTime = this.frameCount = 0;
      this.lumPixels = this.reportedLum = null;
    },

    initGL() {
      const canvas = this.$refs.canvas;
      const gl = canvas.getContext('webgl', {
        antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false,
        powerPreference: 'low-power'
      });
      if (!gl) throw new Error('WebGL unavailable');
      this.gl = gl;
      const program = this.program = createProgram(gl, VERT, FRAG);
      gl.useProgram(program);

      const buffer = gl.createBuffer();
      if (!buffer) throw new Error('WebGL buffer unavailable');
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      this.buffer = buffer;
      this.positionLoc = position;

      this.uniforms = {};
      UNIFORMS.forEach(n => { this.uniforms[n] = gl.getUniformLocation(program, n); });

      this.texCur = this.createTexture();
      this.texPrev = this.createTexture();
      this.texMask = this.createTexture();
      this.texMask2 = this.createTexture();
      this.uploadMasks();
      this.compositor = null;
      this.setupCompositor();
      this.onResize();
    },

    setupCompositor() {
      if (!this.gl) return;
      if (this.glassCompositor && !this.compositor) {
        try {
          this.compositor = new GlassCompositor(this.gl);
        } catch (e) {
          console.error(e);
          this.compositor = null;
          this.$emit('glass-failed');
        }
      } else if (!this.glassCompositor && this.compositor) {
        this.compositor.dispose();
        this.compositor = null;
      }
    },

    createTexture() {
      const gl = this.gl;
      const tex = gl.createTexture();
      if (!tex) throw new Error('WebGL texture unavailable');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([20, 20, 24]));
      return tex;
    },

    // 待机的色块遮罩：像一张抽象封面的构图。texMask 的 R/G/B = 大色块 / 中色块 / 斜带，
    // texMask2 的 R = 小亮点，其余是铺底。边缘只轻微柔化，流动起来和真实封面一样有块面和边界感
    uploadMasks() {
      const gl = this.gl;
      const draw = (fn) => {
        const c = document.createElement('canvas');
        c.width = c.height = TEX_SIZE;
        const g = c.getContext('2d');
        g.fillStyle = '#000';
        g.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
        if ('filter' in g) g.filter = 'blur(1.4px)';
        g.globalCompositeOperation = 'lighter';
        fn(g);
        return c;
      };
      const mask = draw(g => {
        g.fillStyle = '#f00'; g.beginPath(); g.ellipse(20, 40, 30, 21, -0.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#0f0'; g.beginPath(); g.ellipse(47, 18, 19, 14, 0.6, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#00f'; g.save(); g.translate(40, 46); g.rotate(-0.75); g.fillRect(-30, -5.5, 60, 11); g.restore();
      });
      const spot = draw(g => { g.fillStyle = '#f00'; g.beginPath(); g.ellipse(51, 40, 6.5, 5.5, 0, 0, Math.PI * 2); g.fill(); });
      gl.bindTexture(gl.TEXTURE_2D, this.texMask);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, mask);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, spot);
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

    cancelCover() {
      this.extractToken++;
      if (this.coverRequest) {
        this.coverRequest.onload = this.coverRequest.onerror = null;
        this.coverRequest = null;
      }
    },

    loadCover(url) {
      this.cancelCover();
      if (!url || !this.gl) {
        this.coverLoaded = false;
        return;
      }
      const token = this.extractToken;
      const img = this.coverRequest = new Image();
      img.crossOrigin = 'anonymous';
      const failed = () => {
        if (token !== this.extractToken) return;
        this.coverRequest = null;
        // 沿用原有淡出曲线回到光谱色，不再一直显示上一首的封面。
        this.coverLoaded = false;
      };
      img.onload = () => {
        if (token !== this.extractToken || !this.gl) return;
        const gl = this.gl;
        try {
          const { canvas, avgLum } = this.makeCoverTexture(img);
          gl.bindTexture(gl.TEXTURE_2D, this.texPrev);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
          [this.texCur, this.texPrev] = [this.texPrev, this.texCur];
          this.lumPrev = this.lumCur;
          this.lumCur = avgLum;
        } catch {
          failed();
          return;
        }
        const instant = !this.coverLoaded || this.coverMix <= 0.001 || this.isPaused;
        this.coverRequest = null;
        this.coverLoaded = true;
        this.mixStart = instant ? -Infinity : performance.now();
        if (this.isPaused) this.render(performance.now());
      };
      img.onerror = failed;
      img.src = url;
    },

    // 封面混合度的目标：要显示封面色、且封面已经加载好
    coverTarget() {
      return this.coverActive && this.coverLoaded ? 1 : 0;
    },

    render(now) {
      const gl = this.gl;
      if (!gl || gl.isContextLost()) return;
      const canvas = this.$refs.canvas;
      const u = this.uniforms;
      // 合成器会切换着色器和顶点数据，每帧先把自己的装回来
      gl.useProgram(this.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.enableVertexAttribArray(this.positionLoc);
      gl.vertexAttribPointer(this.positionLoc, 2, gl.FLOAT, false, 0, 0);
      let targetW = canvas.width;
      let targetH = canvas.height;
      let rect;
      if (this.compositor) {
        rect = this.syncCanvasSize(canvas);
        try {
          this.compositor.beginScene(this.sceneW, this.sceneH);
          targetW = this.sceneW;
          targetH = this.sceneH;
        } catch {
          // 设备不支持离屏目标时保留背景着色器，只降级玻璃。
          this.compositor.dispose();
          this.compositor = null;
          this.$emit('glass-failed');
          canvas.width = targetW = this.sceneW;
          canvas.height = targetH = this.sceneH;
        }
      }
      if (!this.compositor) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      [[this.texCur, 'uTex'], [this.texPrev, 'uPrev'], [this.texMask, 'uMask'], [this.texMask2, 'uMask2']].forEach(([tex, name], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(u[name], i);
      });
      gl.activeTexture(gl.TEXTURE0);

      const k = Math.min(1, Math.max(0, (now - this.mixStart) / CROSSFADE_MS));
      const swapEased = ease(k);
      const coverEased = ease(this.coverMix);
      const coverLum = this.lumPrev + (this.lumCur - this.lumPrev) * swapEased;
      gl.uniform1f(u.uMix, swapEased);
      gl.uniform1f(u.uCoverMix, coverEased);
      gl.uniform1f(u.uAvgLum, SPECTRAL_LUM + (coverLum - SPECTRAL_LUM) * coverEased);
      gl.uniform1f(u.uTime, this.clock);
      gl.uniform2f(u.uResolution, window.innerWidth, window.innerHeight);
      gl.uniform1f(u.uSat, TUNING.saturation);
      gl.uniform1f(u.uBright, TUNING.brightness);
      gl.uniform1f(u.uWarp, TUNING.warp);
      gl.uniform1f(u.uCap, TUNING.luminanceCap);
      gl.uniform1f(u.uEdge, coverEased * Math.min(1, kickEnvelope(now / 1000) * TUNING.kickEdge));
      const sec = this.spectralClock;
      gl.uniform1f(u.uHue, SPECTRAL.startHue + sec / SPECTRAL.period);
      gl.uniform1f(u.uHueStep, SPECTRAL.hueStep);
      gl.uniform1f(u.uChromaMid, (SPECTRAL.chromaMin + SPECTRAL.chromaMax) / 2);
      gl.uniform1f(u.uChromaAmp, (SPECTRAL.chromaMax - SPECTRAL.chromaMin) / 2);
      gl.uniform1f(u.uChromaPhase, (2 * Math.PI * sec) / SPECTRAL.chromaPeriod);
      gl.uniform1f(u.uGrad, SPECTRAL.grad);
      gl.uniform1f(u.uLift, SPECTRAL.lift);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 每秒从实际画面采样一次亮度（读当前绑定的目标：合成模式下是小的场景纹理），父层据此切换界面字色
      if (this.trackLuminance && ++this.frameCount % 30 === 1) this.sampleLuminance(targetW, targetH);
      if (this.compositor) this.compositor.composite(canvas, GRAIN, rect);
    },

    sampleLuminance(w, h) {
      const gl = this.gl;
      if (!w || !h) return;
      // 保留原采样点和阈值，避免接近临界亮度时界面文字变色。
      if (this.lumPixels?.length !== w * h * 4) this.lumPixels = new Uint8Array(w * h * 4);
      const pixels = this.lumPixels;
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
        this.$emit('luminance', lum);
      }
    },

    animate() {
      if (this.isPaused || !this.gl || this.gl.isContextLost()) return;
      this.animationId = requestAnimationFrame(this.animate);
      const now = performance.now();
      if (now - this.lastRenderTime < FRAME_INTERVAL) return;
      // 只在渲染时推进时间：暂停恢复后画面接着流，不会跳
      const dt = this.lastFrameTime ? Math.min(100, now - this.lastFrameTime) / 1000 : 0;
      this.lastFrameTime = now;
      this.clock += dt * TUNING.speed;
      this.spectralClock += dt;
      // 光谱色 ↔ 封面色：按时间线性逼近目标，着色器里再缓动
      const target = this.coverTarget();
      const step = dt / COVER_FADE_S;
      this.coverMix = target > this.coverMix ? Math.min(target, this.coverMix + step) : Math.max(target, this.coverMix - step);
      this.lastRenderTime = now - ((now - this.lastRenderTime) % FRAME_INTERVAL);
      this.render(now);
    },

    pauseRendering() {
      this.isPaused = true;
      if (this.animationId != null) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }
    },

    resumeRendering() {
      if (!this.isPaused) return;
      this.isPaused = false;
      this.lastFrameTime = 0;
      // 暂停期间（看不见）播放状态可能变了：颜色直接到位，再按当前状态立刻画一帧
      this.coverMix = this.coverTarget();
      this.render(performance.now());
      this.animate();
    },

    onResize() {
      const canvas = this.$refs.canvas;
      if (!canvas || !this.gl) return;
      this.sceneW = Math.max(1, Math.floor(window.innerWidth / DOWNSCALE));
      this.sceneH = Math.max(1, Math.floor(window.innerHeight / DOWNSCALE));
      if (this.compositor) {
        this.syncCanvasSize(canvas);
      } else {
        canvas.width = this.sceneW;
        canvas.height = this.sceneH;
      }
      if (this.isPaused) this.render(performance.now());
    },

    // 合成模式：画布按显示尺寸（含 scale(1.25)）1:1 CSS 像素分配，面板边缘才清楚。
    // 每帧检查：隐藏（深色模式 display:none）期间量到的是 0，重新显示时不会有 resize 事件
    syncCanvasSize(canvas) {
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
      }
      return rect;
    },

    onContextLost(e) {
      e.preventDefault();
      this.disposeGL();
      this.$emit('glass-failed');
      this.$emit('luminance', 0.08);
    },

    onContextRestored() {
      if (this.$refs.canvas && !this.gl) this.startRenderer(true);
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
  transform: scale(1.25);
  transform-origin: center center;
  background: #141418;
}

.cover-flow-bg canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.cover-flow-grain {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-repeat: repeat;
  background-size: 128px 128px;
  image-rendering: pixelated;
  mix-blend-mode: overlay;
}
</style>
