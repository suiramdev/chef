const vertexShader = `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
precision highp float;

uniform vec2 resolution;
uniform float cell;
uniform sampler2D source;
uniform vec2 sourceSize;
uniform bool hasSource;
out vec4 color;

const float bayer[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
const float levels = 5.0;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 point) {
  vec2 whole = floor(point);
  vec2 part = fract(point);
  vec2 blend = part * part * (3.0 - 2.0 * part);

  return mix(
    mix(hash(whole), hash(whole + vec2(1.0, 0.0)), blend.x),
    mix(hash(whole + vec2(0.0, 1.0)), hash(whole + vec2(1.0, 1.0)), blend.x),
    blend.y
  );
}

float clouds(vec2 point) {
  float value = 0.0;
  float weight = 0.5;

  for (int octave = 0; octave < 5; octave++) {
    value += weight * noise(point);
    point = point * 2.03 + vec2(17.0, 9.0);
    weight *= 0.5;
  }

  return value;
}

// Chef's own wallpaper: an indigo dusk with a warm horizon and drifting clouds.
vec3 dusk(vec2 uv) {
  float aspect = resolution.x / resolution.y;
  vec3 sky = mix(vec3(0.04, 0.05, 0.18), vec3(0.24, 0.22, 0.7), smoothstep(0.0, 0.35, uv.y));
  sky = mix(sky, vec3(0.62, 0.36, 0.78), smoothstep(0.2, 0.42, uv.y));
  sky = mix(sky, vec3(1.0, 0.62, 0.4), smoothstep(0.22, 0.4, uv.y));
  sky = mix(sky, vec3(0.16, 0.1, 0.28), smoothstep(0.42, 0.7, uv.y));
  float sun = distance(uv * vec2(aspect, 1.0), vec2(0.7 * aspect, 0.3));
  sky += vec3(1.0, 0.78, 0.52) * (exp(-sun * 9.0) * 0.9 + exp(-sun * 2.5) * 0.25);
  float cover = smoothstep(0.42, 0.78, clouds(uv * vec2(aspect, 1.0) * vec2(1.6, 3.6)));
  vec3 lit = mix(vec3(0.82, 0.8, 1.0), vec3(1.0, 0.86, 0.72), smoothstep(0.2, 0.7, uv.y));
  vec3 shade = mix(vec3(0.16, 0.14, 0.4), vec3(0.5, 0.3, 0.5), uv.y);
  vec3 cloud = mix(shade, lit, smoothstep(0.42, 0.95, clouds(uv * vec2(aspect, 1.0) * vec2(1.6, 3.6) + vec2(0.04, -0.06))));

  return mix(sky, cloud, cover * 0.85);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y);
  vec2 index = floor(pixel / cell);
  vec2 center = (index + 0.5) * cell;
  vec2 uv = center / resolution;
  vec3 picture;

  if (hasSource) {
    float canvasAspect = resolution.x / resolution.y;
    float sourceAspect = sourceSize.x / sourceSize.y;
    vec2 cover = canvasAspect > sourceAspect
      ? vec2(1.0, sourceAspect / canvasAspect)
      : vec2(canvasAspect / sourceAspect, 1.0);
    picture = texture(source, (uv - 0.5) * cover + 0.5).rgb;
  } else {
    picture = dusk(uv);
  }

  int bayerIndex = int(mod(index.x, 4.0)) + int(mod(index.y, 4.0)) * 4;
  float threshold = (bayer[bayerIndex] + 0.5) / 16.0;
  vec3 snapped = clamp(floor(picture * levels + threshold) / levels, 0.0, 1.0);
  float radius = cell * 0.42;
  float coverage = 1.0 - smoothstep(radius - 0.7, radius + 0.7, length(pixel - center));
  color = vec4(snapped * coverage, coverage);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);

  if (!shader) throw new Error("Couldn't create a shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader) ?? "Couldn't compile a shader.");

  return shader;
}

export class DitherRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly uniforms: Record<
    "resolution" | "cell" | "source" | "sourceSize" | "hasSource",
    WebGLUniformLocation | null
  >;

  private sourceSize: [number, number] | null = null;
  private disposed = false;

  static create(canvas: HTMLCanvasElement): DitherRenderer | null {
    const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true });

    return gl ? new DitherRenderer(gl) : null;
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader));
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "Couldn't link the dither program.");

    this.program = program;
    this.uniforms = {
      resolution: gl.getUniformLocation(program, "resolution"),
      cell: gl.getUniformLocation(program, "cell"),
      source: gl.getUniformLocation(program, "source"),
      sourceSize: gl.getUniformLocation(program, "sourceSize"),
      hasSource: gl.getUniformLocation(program, "hasSource"),
    };

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setSource(frame: TexImageSource | null, width = 0, height = 0) {
    const gl = this.gl;

    if (this.disposed) return;
    if (!frame || width === 0 || height === 0) {
      this.sourceSize = null;

      return;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    this.sourceSize = [width, height];
  }

  draw(cell: number) {
    const gl = this.gl;
    const { width, height } = gl.canvas;

    if (this.disposed || width === 0 || height === 0) return;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniform2f(this.uniforms.resolution, width, height);
    gl.uniform1f(this.uniforms.cell, cell);
    gl.uniform1i(this.uniforms.source, 0);
    gl.uniform2f(this.uniforms.sourceSize, ...(this.sourceSize ?? [1, 1]));
    gl.uniform1i(this.uniforms.hasSource, this.sourceSize ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.disposed = true;
    this.gl.deleteTexture(this.texture);
    this.gl.deleteProgram(this.program);
  }
}
