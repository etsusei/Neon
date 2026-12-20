// 编译或链接失败时释放已经创建的资源，调用方决定使用哪一层降级。
export function createProgram(gl, vertex, fragment, attribute) {
  const program = gl.createProgram()
  if (!program) throw new Error('WebGL program unavailable')
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('WebGL shader unavailable')
      try {
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(shader) || 'WebGL shader compile failed')
        }
        gl.attachShader(program, shader)
      } finally {
        // 已挂载的 shader 会一直保留到 program 被释放。
        gl.deleteShader(shader)
      }
    }
    if (attribute) gl.bindAttribLocation(program, 0, attribute)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'WebGL program link failed')
    }
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}
