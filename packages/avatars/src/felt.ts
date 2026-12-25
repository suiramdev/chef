import { lookOf } from "./cast";
import { feltFragment, feltVertex } from "./felt-shader";
import type { Moment } from "./figure";
import { detail, type Layout } from "./layout";
import { wave } from "./moves";
import { mostCorners } from "./shapes";

export interface Patch {
  readonly left: number;
  readonly bottom: number;
  readonly span: number;
  readonly room: number;
}

export const hatLobes = [
  [-21, 23, 16],
  [1, 32, 19.5],
  [22, 25, 15.5],
] as const;

const sheetWidth = 2048;
const swellSeconds = 1.2;
const pile = { reach: 1.2, strand: 0.6, swirl: 0.6 } as const;

interface Uniforms {
  readonly origin: WebGLUniformLocation | null;
  readonly window: WebGLUniformLocation | null;
  readonly span: WebGLUniformLocation | null;
  readonly hat: WebGLUniformLocation | null;
  readonly warp: WebGLUniformLocation | null;
  readonly lobes: WebGLUniformLocation | null;
  readonly corners: WebGLUniformLocation | null;
  readonly cornerCount: WebGLUniformLocation | null;
  readonly headPlace: WebGLUniformLocation | null;
  readonly headScale: WebGLUniformLocation | null;
  readonly skin: WebGLUniformLocation | null;
  readonly pile: WebGLUniformLocation | null;
  readonly run: WebGLUniformLocation | null;
  readonly foldDepth: WebGLUniformLocation | null;
}

const coarseness = (size: number): number => {
  if (size <= detail.small) return 1.9;
  if (size <= detail.medium) return 1.45;

  return size < 90 ? 1.15 : 1;
};

const channels = (color: string) =>
  [1, 3, 5].map((from) => Number.parseInt(color.slice(from, from + 2), 16) / 255);

const swollen = (swell: number, time: number) =>
  hatLobes.flatMap(([x, y, radius], index) => {
    const growth = swell * Math.max(0, wave(time, swellSeconds, (-index / hatLobes.length) * 0.8));

    return [x * (1 + growth * 0.25), y + growth * radius * 0.5, radius * (1 + growth * 0.55)];
  });

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);

  if (!shader) throw new Error("WebGL gave no shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader) ?? "The felt shader did not compile.");

  return shader;
}

export class Felt {
  readonly width = sheetWidth;
  readonly canvas = document.createElement("canvas");
  private readonly gl: WebGL2RenderingContext;
  private uniforms: Uniforms;

  constructor() {
    const gl = this.canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });

    if (!gl) throw new Error("WebGL 2 is not available.");
    this.gl = gl;
    this.uniforms = this.link();
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  restore() {
    this.uniforms = this.link();
  }

  clear(height: number) {
    const { gl, canvas } = this;

    if (canvas.width !== sheetWidth || canvas.height < height) {
      canvas.width = sheetWidth;
      canvas.height = height;
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
  }

  draw(
    { avatar, pose, time, runsOnCuff }: Moment,
    layout: Layout,
    size: number,
    { left, bottom, span, room }: Patch,
  ) {
    const { gl, uniforms } = this;
    const { head, headPlace, headScale, hatPlace, hatScale } = layout;
    const corners = new Float32Array(mostCorners * 2);
    const coarse = coarseness(size);
    const margin = 50 - 50 * room;

    corners.set(head.corners.flat());
    gl.viewport(left, bottom, span, span);
    gl.scissor(left, bottom, span, span);
    gl.uniform2f(uniforms.origin, left, bottom);
    gl.uniform2f(uniforms.window, margin, margin);
    gl.uniform1f(uniforms.span, span);
    gl.uniform4f(uniforms.hat, hatPlace.x, hatPlace.y, hatPlace.turn, hatScale);
    gl.uniform3f(uniforms.warp, pose.lean, 1 - pose.stretch * 0.42, 1 + pose.stretch);
    gl.uniform3fv(uniforms.lobes, swollen(pose.swell, time));
    gl.uniform2fv(uniforms.corners, corners);
    gl.uniform1i(uniforms.cornerCount, head.corners.length);
    gl.uniform3f(uniforms.headPlace, headPlace.x, headPlace.y, headPlace.turn);
    gl.uniform3f(uniforms.headScale, ...headScale, head.rounding);
    gl.uniform3fv(uniforms.skin, channels(lookOf(avatar).color));
    gl.uniform3f(
      uniforms.pile,
      pile.reach * (coarse > 1.2 ? 0.85 : 1),
      pile.strand * coarse,
      pile.swirl,
    );

    gl.uniform1f(uniforms.run, runsOnCuff ? (time / 1.1) % 1 : -1);
    gl.uniform1f(
      uniforms.foldDepth,
      size <= detail.small ? 0 : 0.45 * Math.min(1, Math.max(0, (pose.stretch + 0.4) * 8)),
    );

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private link(): Uniforms {
    const { gl } = this;
    const program = gl.createProgram();

    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, feltVertex));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, feltFragment));
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "The felt program did not link.");

    gl.useProgram(program);

    const at = (name: string) => gl.getUniformLocation(program, name);

    return {
      origin: at("origin"),
      window: at("window"),
      span: at("span"),
      hat: at("hat"),
      warp: at("warp"),
      lobes: at("lobes"),
      corners: at("corners"),
      cornerCount: at("cornerCount"),
      headPlace: at("headPlace"),
      headScale: at("headScale"),
      skin: at("skin"),
      pile: at("pile"),
      run: at("run"),
      foldDepth: at("foldDepth"),
    };
  }
}

let felt: Felt | null | undefined;

export function openFelt(): Felt | null {
  if (felt !== undefined) return felt;

  try {
    felt = new Felt();
  } catch {
    felt = null;
  }

  return felt;
}
