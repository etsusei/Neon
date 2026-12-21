<template>
  <div class="new-bg-alternative" ref="container" :style="{ opacity: visible ? 1 : 0 }"></div>
</template>

<script>
import GlassCompositor from '../utils/glassCompositor';
import * as THREE from 'three';
import { markRaw } from 'vue';
import { mapState } from 'vuex';
import { extractPaletteFromImage, getAverageLuminance } from '../utils/extractPaletteFromImage';

const DEFAULT_COLORS = [
  '#f15a22',
  '#0a0e27',
  '#f15a22',
  '#0a0e27',
  '#f15a22',
  '#0a0e27'
];

function colorFromHex(hex, fallback) {
  try {
    return new THREE.Color(hex || fallback);
  } catch (error) {
    return new THREE.Color(fallback);
  }
}

export default {
  name: 'NewBgAlternative',
  emits: ['ready', 'glass-failed', 'palette-ready', 'suspended', 'render-failed'],
  props: {
    glassCompositor: Boolean,
    // Controls fade visibility while play/pause switches backgrounds.
    visible: {
      type: Boolean,
      default: false
    },
    // Album cover URL used for palette extraction.
    coverImage: {
      type: String,
      default: ''
    },
    // Tester-only overrides. Normal app usage gets colors from coverImage.
    colors: {
      type: Array,
      default: () => null
    },
    speed: {
      type: Number,
      default: 0.35
    },
    grainIntensity: {
      type: Number,
      default: 0.0
    },
    intensity: {
      type: Number,
      default: 1.0
    },
    gradientSize: {
      type: Number,
      default: 1.0
    },
    mixSmooth: {
      type: Number,
      default: 0.20
    }
  },
  data() {
    return {
      downscale: 4,
      fpsInterval: 1000 / 30,
      lastRenderTime: 0,
      scene: null,
      camera: null,
      renderer: null,
      compositor: null,
      sceneTarget: null,
      material: null,
      mesh: null,
      clock: null,
      animationId: null,
      isPaused: false,
      contextLost: false,
      coverRequest: null,

      // Target colors are lerped into uniforms for smooth track changes.
      targetColors: {
        color1: new THREE.Color(DEFAULT_COLORS[0]),
        color2: new THREE.Color(DEFAULT_COLORS[1]),
        color3: new THREE.Color(DEFAULT_COLORS[2]),
        color4: new THREE.Color(DEFAULT_COLORS[3]),
        color5: new THREE.Color(DEFAULT_COLORS[4]),
        color6: new THREE.Color(DEFAULT_COLORS[5])
      },

      colorTransitionSpeed: 0.05,
      // 是否已经拿到过封面色板；拿到之前父层不显示本背景，避免露出默认的橙红色
      paletteReady: false,
      extractToken: 0,

      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        uColor1: { value: new THREE.Color(DEFAULT_COLORS[0]) },
        uColor2: { value: new THREE.Color(DEFAULT_COLORS[1]) },
        uColor3: { value: new THREE.Color(DEFAULT_COLORS[2]) },
        uColor4: { value: new THREE.Color(DEFAULT_COLORS[3]) },
        uColor5: { value: new THREE.Color(DEFAULT_COLORS[4]) },
        uColor6: { value: new THREE.Color(DEFAULT_COLORS[5]) },
        uSpeed: { value: 0.35 },
        uIntensity: { value: 1.0 },
        uGrainIntensity: { value: 0.0 },
        uGradientSize: { value: 1.0 },
        uMixSmooth: { value: 0.20 }
      }
    };
  },
  computed: {
    ...mapState(['audioIntensity'])
  },
  watch: {
    glassCompositor(enabled) {
      if (!enabled) this.releaseCompositor();
      this.onResize();
    },
    // Tester mode: direct color props override cover-derived colors.
    colors: {
      handler(newColors) {
        if (newColors) {
          const parsed = DEFAULT_COLORS.map((fallback, index) => colorFromHex(newColors[index], fallback));
          parsed.forEach((color, index) => {
            this.targetColors[`color${index + 1}`] = color;
          });
        }
      },
      deep: true
    },
    speed(value) {
      this.uniforms.uSpeed.value = value;
    },
    grainIntensity(value) {
      this.uniforms.uGrainIntensity.value = value;
    },
    intensity(value) {
      this.uniforms.uIntensity.value = value;
    },
    gradientSize(value) {
      this.uniforms.uGradientSize.value = value;
    },
    mixSmooth(value) {
      this.uniforms.uMixSmooth.value = value;
    },
    // Audio response: slightly soften the field on beats instead of flashing brightness.
    audioIntensity(newIntensity) {
      if (this.uniforms && this.uniforms.uMixSmooth) {
        const baseSoftness = this.mixSmooth;
        const breathAmount = 0.04;
        this.uniforms.uMixSmooth.value = baseSoftness + newIntensity * breathAmount;
      }
    },
    coverImage(newCover, oldCover) {
      if (newCover === oldCover) return;
      if (newCover) this.extractAndApplyColors(newCover);
      else this.cancelCover();
    }
  },
  mounted() {
    this.$nextTick(() => {
      if (this.$refs.container) {
        try {
          this.initThree();
          this.applySettings();
          if (!this.visible && !this.coverImage) this.pauseRendering();
          else this.animate();
        } catch {
          this.pauseRendering();
          this.$emit('render-failed');
          return;
        }
        const canvas = this.renderer.domElement;
        canvas.addEventListener('webglcontextlost', this.onContextLost);
        canvas.addEventListener('webglcontextrestored', this.onContextRestored);
        window.addEventListener('resize', this.onResize);
        // 本组件是异步加载的，父层挂载时的暂停调用会落空；就绪后交给父层重新决定是否渲染
        this.$emit('ready');
        // 异步挂载时封面可能早已就位（watch 不会再触发），这里补一次取色
        if (this.coverImage) this.extractAndApplyColors(this.coverImage);
      }
    });
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.onResize);
    this.cancelCover();
    this.pauseRendering();
    this.releaseCompositor();
    if (this.mesh) {
      this.mesh.geometry.dispose();
    }
    if (this.material) {
      this.material.dispose();
    }
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
      this.renderer.dispose();
      if (this.renderer.domElement && this.renderer.domElement.parentNode) {
        this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
      }
    }
  },
  methods: {
    onContextLost(e) {
      e.preventDefault();
      this.contextLost = true;
      // 在 Three.js 重建内部缓存之前解绑旧几何和材质的销毁监听器。
      // 恢复后的第一次 render 会用保留的 CPU 数据重新上传。
      this.mesh?.geometry.dispose();
      this.material?.dispose();
      this.releaseCompositor();
      if (this.animationId != null) cancelAnimationFrame(this.animationId);
      this.animationId = null;
      this.$emit('suspended');
    },
    onContextRestored() {
      this.contextLost = false;
      if (this.paletteReady) this.$emit('palette-ready');
      if (!this.isPaused) this.animate();
    },
    releaseCompositor() {
      if (!this.contextLost) this.compositor?.dispose();
      this.sceneTarget?.dispose();
      this.sceneTarget = this.compositor = null;
    },
    drawScene() {
      const renderer = this.renderer;
      const canvas = renderer.domElement;
      const rw = Math.max(1, Math.floor(window.innerWidth / this.downscale));
      const rh = Math.max(1, Math.floor(window.innerHeight / this.downscale));
      if (this.glassCompositor) {
        const rect = canvas.getBoundingClientRect();
        const width = Math.round(rect.width), height = Math.round(rect.height);
        if (!width || !height) return;
        try {
          if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
          const gl = renderer.getContext();
          if (!this.compositor) {
            this.compositor = markRaw(new GlassCompositor(gl));
            this.sceneTarget = markRaw(new THREE.WebGLRenderTarget(rw, rh, { depthBuffer: false }));
          }
          // Three.js 直接写入合成器已有的低分辨率纹理。没有跨画布拷贝或像素回读。
          this.compositor.beginScene(rw, rh);
          this.sceneTarget.setSize(rw, rh);
          renderer.setRenderTargetFramebuffer(this.sceneTarget, this.compositor.scene.fbo);
          renderer.setRenderTarget(this.sceneTarget);
          renderer.render(this.scene, this.camera);
          // 在同一上下文切换 Three.js 与原生 WebGL，不能覆盖 Three.js 的顶点数组。
          renderer.resetState();
          gl.bindVertexArray(null);
          this.compositor.composite(canvas, 0, rect);
          renderer.resetState();
          return;
        } catch {
          renderer.resetState();
          this.releaseCompositor();
          this.$emit('glass-failed');
        }
      }
      if (canvas.width !== rw || canvas.height !== rh) renderer.setSize(rw, rh, false);
      renderer.render(this.scene, this.camera);
    },
    initThree() {
      this.scene = markRaw(new THREE.Scene());
      this.camera = markRaw(new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      this.renderer = markRaw(new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance'
      }));

      // 背景用原来的 1/4 分辨率，开启玻璃合成时只把最后一层按显示尺寸输出。
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';

      this.$refs.container.appendChild(this.renderer.domElement);

      this.material = markRaw(new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `
          varying vec2 vUv;

          void main() {
            vUv = uv;
            gl_Position = vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;

          uniform float uTime;
          uniform vec2 uResolution;
          uniform vec3 uColor1;
          uniform vec3 uColor2;
          uniform vec3 uColor3;
          uniform vec3 uColor4;
          uniform vec3 uColor5;
          uniform vec3 uColor6;
          uniform float uSpeed;
          uniform float uIntensity;
          uniform float uGrainIntensity;
          uniform float uGradientSize;
          uniform float uMixSmooth;

          varying vec2 vUv;

          // ---- Simplex 2D noise ----
          vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

          float snoise(vec2 v) {
            const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                    -0.577350269189626, 0.024390243902439);
            vec2 i  = floor(v + dot(v, C.yy));
            vec2 x0 = v -   i + dot(i, C.xx);
            vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
            vec4 x12 = x0.xyxy + C.xxzz;
            x12.xy -= i1;
            i = mod(i, 289.0);
            vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0))
                + i.x + vec3(0.0, i1.x, 1.0));
            vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
            m = m * m;
            m = m * m;
            vec3 x_ = 2.0 * fract(p * C.www) - 1.0;
            vec3 h = abs(x_) - 0.5;
            vec3 ox = floor(x_ + 0.5);
            vec3 a0 = x_ - ox;
            m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
            vec3 g;
            g.x  = a0.x  * x0.x  + h.x  * x0.y;
            g.yz = a0.yz * x12.xz + h.yz * x12.yw;
            return 130.0 * dot(m, g);
          }

          // ---- Film grain ----
          float grain(vec2 uv, float time) {
            vec2 grainUv = uv * uResolution * 0.5;
            float grainValue = fract(sin(dot(grainUv + time, vec2(12.9898, 78.233))) * 43758.5453);
            return grainValue * 2.0 - 1.0;
          }

          // ---- Palette safety: lift pure black slightly ----
          vec3 safePaletteColor(vec3 color) {
            float luminance = dot(color, vec3(0.299, 0.587, 0.114));
            float lift = max(0.08 - luminance, 0.0);
            return clamp(color + vec3(lift), vec3(0.0), vec3(1.0));
          }

          // ---- IDW weight function ----
          float idwWeight(vec2 uv, vec2 center, float softness, float power) {
            float d = length(uv - center);
            return 1.0 / pow(d + softness, power);
          }

          void main() {
            vec2 uv = vUv;
            float time = uTime;

            // Simplex noise UV distortion for organic movement
            float noiseTime = time * uSpeed * 0.2;
            float noiseVal1 = snoise(uv * 1.4 + noiseTime);
            float noiseVal2 = snoise(uv * 1.4 + noiseTime + 100.0);
            vec2 distortedUv = uv + vec2(noiseVal1, noiseVal2) * 0.04;

            // 6 animated anchor points, one per palette color.
            vec2 center1 = vec2(
              0.5 + sin(time * uSpeed * 0.40) * 0.40,
              0.5 + cos(time * uSpeed * 0.50) * 0.40
            );
            vec2 center2 = vec2(
              0.5 + cos(time * uSpeed * 0.60) * 0.45,
              0.5 + sin(time * uSpeed * 0.45) * 0.45
            );
            vec2 center3 = vec2(
              0.5 + sin(time * uSpeed * 0.35) * 0.42,
              0.5 + cos(time * uSpeed * 0.55) * 0.42
            );
            vec2 center4 = vec2(
              0.5 + cos(time * uSpeed * 0.50) * 0.38,
              0.5 + sin(time * uSpeed * 0.40) * 0.43
            );
            vec2 center5 = vec2(
              0.5 + sin(time * uSpeed * 0.70) * 0.35,
              0.5 + cos(time * uSpeed * 0.60) * 0.37
            );
            vec2 center6 = vec2(
              0.5 + cos(time * uSpeed * 0.45) * 0.44,
              0.5 + sin(time * uSpeed * 0.65) * 0.40
            );

            // Safe palette colors
            vec3 c1 = safePaletteColor(uColor1);
            vec3 c2 = safePaletteColor(uColor2);
            vec3 c3 = safePaletteColor(uColor3);
            vec3 c4 = safePaletteColor(uColor4);
            vec3 c5 = safePaletteColor(uColor5);
            vec3 c6 = safePaletteColor(uColor6);

            // IDW parameters
            float softness = max(uMixSmooth, 0.005);
            float power = mix(1.5, 4.0, clamp(uGradientSize, 0.0, 1.0));

            // Subtle animated weight pulsing for organic feel
            float pulse1 = 0.90 + 0.10 * sin(time * uSpeed * 1.0);
            float pulse2 = 0.90 + 0.10 * cos(time * uSpeed * 1.2);
            float pulse3 = 0.90 + 0.10 * sin(time * uSpeed * 0.8);
            float pulse4 = 0.90 + 0.10 * cos(time * uSpeed * 1.3);
            float pulse5 = 0.90 + 0.10 * sin(time * uSpeed * 1.1);
            float pulse6 = 0.90 + 0.10 * cos(time * uSpeed * 0.9);

            // Calculate IDW weights
            float w1 = idwWeight(distortedUv, center1, softness, power) * pulse1;
            float w2 = idwWeight(distortedUv, center2, softness, power) * pulse2;
            float w3 = idwWeight(distortedUv, center3, softness, power) * pulse3;
            float w4 = idwWeight(distortedUv, center4, softness, power) * pulse4;
            float w5 = idwWeight(distortedUv, center5, softness, power) * pulse5;
            float w6 = idwWeight(distortedUv, center6, softness, power) * pulse6;

            // Normalized weighted blend
            float totalWeight = w1 + w2 + w3 + w4 + w5 + w6;
            vec3 color = (c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4 + c5 * w5 + c6 * w6) / totalWeight;

            // Post-processing: intensity / saturation
            float luminance = dot(color, vec3(0.299, 0.587, 0.114));
            color = mix(vec3(luminance), color, uIntensity);

            // Subtle gamma for richer darks
            color = pow(color, vec3(0.95));

            // Film grain
            color += grain(uv, uTime) * uGrainIntensity;

            // Subtle color shifting over time
            float timeShift = uTime * 0.5;
            color.r += sin(timeShift) * 0.015;
            color.g += cos(timeShift * 1.4) * 0.015;
            color.b += sin(timeShift * 1.2) * 0.015;

            // Cinematic vignette: subtle edge darkening.
            float vignette = 1.0 - smoothstep(0.3, 1.2, length(uv - 0.5));
            color *= mix(0.6, 1.0, vignette);

            // Brightness ceiling: prevent eye-straining bright spots.
            color = min(color, vec3(0.8));

            // Dithering: break color banding with tiny triangular noise.
            vec3 dither = vec3(
              fract(sin(dot(uv * uResolution + uTime, vec2(12.9898, 78.233))) * 43758.5453),
              fract(sin(dot(uv * uResolution + uTime, vec2(93.9898, 67.345))) * 24634.6345),
              fract(sin(dot(uv * uResolution + uTime, vec2(45.1234, 53.789))) * 37245.8734)
            );
            color += (dither - 0.5) / 255.0;

            // Final clamp
            color = clamp(color, vec3(0.0), vec3(1.0));

            gl_FragColor = vec4(color, 1.0);
          }
        `
      }));

      const geometry = markRaw(new THREE.PlaneGeometry(2, 2));
      this.mesh = markRaw(new THREE.Mesh(geometry, this.material));
      this.scene.add(this.mesh);
      this.clock = markRaw(new THREE.Clock());
    },

    applySettings() {
      // Tester mode can provide colors directly.
      if (this.colors) {
        const parsed = DEFAULT_COLORS.map((fallback, index) => colorFromHex(this.colors[index], fallback));
        parsed.forEach((color, index) => {
          this.targetColors[`color${index + 1}`] = color;
          this.uniforms[`uColor${index + 1}`].value.copy(color);
        });
      }
      this.uniforms.uSpeed.value = this.speed;
      this.uniforms.uGrainIntensity.value = this.grainIntensity;
      this.uniforms.uIntensity.value = this.intensity;
      this.uniforms.uGradientSize.value = this.gradientSize;
      this.uniforms.uMixSmooth.value = this.mixSmooth;
    },

    animate() {
      if (this.isPaused || this.contextLost || !this.renderer) return;

      this.animationId = requestAnimationFrame(this.animate);

      const now = Date.now();
      const elapsed = now - (this.lastRenderTime || 0);

      // Frame-rate limit.
      if (elapsed < this.fpsInterval) return;

      this.lastRenderTime = now - (elapsed % this.fpsInterval);

      this.uniforms.uTime.value = this.clock.getElapsedTime();

      // Smoothly transition colors.
      this.updateColorTransition();

      this.drawScene();
    },

    // Lerp uniforms toward the target palette.
    updateColorTransition() {
      for (let i = 1; i <= 6; i++) {
        this.uniforms[`uColor${i}`].value.lerp(this.targetColors[`color${i}`], this.colorTransitionSpeed);
      }
    },

    cancelCover() {
      this.extractToken++;
      if (this.coverRequest) {
        this.coverRequest.onload = this.coverRequest.onerror = null;
        this.coverRequest = null;
      }
    },
    extractAndApplyColors(imageUrl) {
      this.cancelCover();
      const token = this.extractToken;
      const img = this.coverRequest = markRaw(new Image());
      img.crossOrigin = 'anonymous';
      const apply = colors => {
        if (token !== this.extractToken) return;
        this.coverRequest = null;
        colors.forEach((color, i) => {
          this.targetColors[`color${i + 1}`] = color;
        });
        if (this.isPaused || !this.paletteReady) this.snapColors();
        this.markPaletteReady();
        const luminance = getAverageLuminance(colors);
        this.$store.commit('SetLyricDarkMode', luminance < 0.4);
        this.$store.commit('SetMusicBgLuminance', luminance * 0.9);
      };
      // 失败时恢复组件原有默认色，而非沿用上一首的色板。
      const fallback = () => apply(DEFAULT_COLORS.map(hex => new THREE.Color(hex)));
      img.onload = () => {
        if (token !== this.extractToken) return;
        try {
          apply(extractPaletteFromImage(img));
        } catch {
          fallback();
        }
      };
      img.onerror = fallback;
      img.src = imageUrl;
    },

    snapColors() {
      for (let i = 1; i <= 6; i++) {
        this.uniforms[`uColor${i}`].value.copy(this.targetColors[`color${i}`]);
      }
      if (!this.contextLost && this.renderer && this.scene && this.camera) {
        this.drawScene();
      }
    },

    markPaletteReady() {
      if (this.paletteReady) return;
      this.paletteReady = true;
      if (!this.contextLost) this.$emit('palette-ready');
    },

    // Render controls.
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
      if (this.clock) {
        this.clock.start();
      }
      this.animate();
    },

    onResize() {
      if (!this.renderer) return;
      this.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);

      // setSize 会清空绘制缓冲，必须立即补画一帧（无论是否暂停），
      // 否则窗口拖动期间会露出黑底来回闪
      if (!this.contextLost && this.renderer && this.scene && this.camera) {
        this.drawScene();
      }
    }
  }
};
</script>

<style scoped>
.new-bg-alternative {
  position: fixed;
  /* 上下多铺出安全区，配合 scale 放大：iOS PWA 首帧视口偏移时不露黑边 */
  top: calc(-1 * env(safe-area-inset-top, 0px));
  left: 0;
  width: 100vw;
  height: 100vh;
  height: 100lvh; /* 大视口单位：不受地址栏/首帧视口收缩影响 */
  z-index: 0;
  pointer-events: none;
  transition: opacity 0.8s ease-in-out;
  transform: scale(1.25);
  transform-origin: center center;
}

.new-bg-alternative :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
}
</style>
