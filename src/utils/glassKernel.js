// 和圆角路径共用同一组高斯采样半径。直边上，13 个采样点只有 7 种法线距离。
const inner = 0.95
const diagonal = 1.35 / Math.SQRT2
const outer = 2.1
const distances = [0, inner, -inner, diagonal, -diagonal, outer, -outer]
const taps = [
  [0, 0], [inner, 0], [0, inner], [-inner, 0], [0, -inner],
  [diagonal, diagonal], [-diagonal, diagonal], [-diagonal, -diagonal], [diagonal, -diagonal],
  [outer, 0], [0, outer], [-outer, 0], [0, -outer]
]
const weight = (x, y) => Math.exp(-0.5 * (x * x + y * y))
const total = taps.reduce((sum, [x, y]) => sum + weight(x, y), 0)
const glsl = n => n.toFixed(10)

// 编译时展开采样核，避免每个片元重复计算三角函数和指数。越界采样仍由原图补足。
export const blurTaps = taps.map(([x, y]) => `
    {
      vec2 q = p + vec2(${glsl(x)}, ${glsl(y)}) * uFrost;
      if (q.x >= box.x && q.x <= box.z && q.y >= box.y && q.y <= box.w) {
        vec2 src = mirrorInto(q + displacement(q, shape, rad), box);
        acc += scene(src) * ${glsl(weight(x, y))};
        wIn += ${glsl(weight(x, y))};
      }
    }`).join('')

export const weightSum = glsl(total)

// 以法线深度为索引，缓存折射及首次镜像后的坐标。只依赖光学参数，面板平移、
// 缩放、半径和屏幕尺寸变化均无需重建。4 行 RGBA8，每个坐标用高低两字节表示。
export function buildEdgeMap({ opts, lutNorm, offsetScale }, width = 4096) {
  const { bezelWidth, frost } = opts
  const reach = outer * frost
  // 最靠近边缘的区域有裁切和陡峭的折射变化，交给逐点路径。
  const first = Math.ceil(reach + 2)
  const last = bezelWidth + 3 * frost
  const range = Math.max(offsetScale, last + reach, 1)
  const pixels = new Uint8Array(width * 4 * 4)
  const lut = Uint8Array.from(lutNorm, value => Math.round(value * 255))
  const step = (last - first) / (width - 1)
  for (let i = 0; i < width; i++) {
    const depth = first + i * step
    for (let k = 0; k < distances.length; k++) {
      const d = depth + distances[k] * frost
      const index = Math.min(d / bezelWidth, 1) * (lut.length - 1)
      const lo = Math.floor(index)
      const hi = Math.min(lut.length - 1, lo + 1)
      const magnitude = lut[lo] + (index - lo) * (lut[hi] - lut[lo])
      const folded = Math.abs(d - magnitude * offsetScale / 255)
      const value = Math.round(folded * 65535 / range)
      const pos = (k >= 4 ? width * 8 : 0) + i * 4 + (k % 4)
      pixels[pos] = value >>> 8
      pixels[pos + width * 4] = value & 255
    }
  }
  return { pixels, width, first, scale: 1 / (width * step), bias: 0.5 / width, range }
}

export const straightEdgeShader = `
uniform highp sampler2D uEdgeMap;
uniform vec4 uEdgeParams;  // first, scale, bias, range
vec4 readDepths(float x, float y) {
  vec4 high = texture2D(uEdgeMap, vec2(x, y));
  vec4 low = texture2D(uEdgeMap, vec2(x, y + 0.25));
  return (high * 256.0 + low) * (uEdgeParams.w / 257.0);
}

// normal 指向面板内部。窄面板折射后可能越过另一条边，需按 mirrorInto 的顺序再镜像。
vec3 straightGlass(vec2 p, float depth, vec2 normal, vec4 box) {
  float u = (depth - uEdgeParams.x) * uEdgeParams.y + uEdgeParams.z;
  vec4 a = readDepths(u, 0.125);
  vec4 b = readDepths(u, 0.625);
  float extent = dot(box.zw - box.xy, abs(normal));
  if (normal.x + normal.y > 0.0) {
    a = min(a, 2.0 * extent - a);
    b = min(b, 2.0 * extent - b);
  }
  a = clamp(a, 0.0, extent);
  b = clamp(b, 0.0, extent);
  vec2 root = p - normal * depth;
  vec2 tangent = vec2(-normal.y, normal.x) * uFrost;
  vec2 mid = root + normal * a.x;
  vec2 i = tangent * ${glsl(inner)};
  vec2 d = tangent * ${glsl(diagonal)};
  vec2 o = tangent * ${glsl(outer)};
  vec3 ring1 = scene(mid + i) + scene(mid - i) + scene(root + normal * a.y) + scene(root + normal * a.z);
  vec3 ring2 = scene(root + normal * a.w + d) + scene(root + normal * a.w - d)
             + scene(root + normal * b.x + d) + scene(root + normal * b.x - d);
  vec3 ring3 = scene(mid + o) + scene(mid - o) + scene(root + normal * b.y) + scene(root + normal * b.z);
  return (scene(mid) + ring1 * ${glsl(weight(inner, 0))} + ring2 * ${glsl(weight(diagonal, diagonal))}
          + ring3 * ${glsl(weight(outer, 0))}) / ${weightSum};
}
`
