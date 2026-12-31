import { clamp, outCubic, rnd, seg, type Box, type Color, type Point } from './math';

const VERTEX = `#version 300 es
precision highp float; uniform vec2 uRes; vec4 clip(vec2 p){ return vec4((p/uRes*2.-1.)*vec2(1.,-1.),0.,1.); }`;
// On a dark page light adds to what's there. On a light one it would vanish,
// so it tints instead, and the brightest parts get darker, not whiter.
const FRAGMENT = `#version 300 es
precision highp float; out vec4 o; uniform float uDay,uFade;
vec3 hotter(vec3 c,float k){ return mix(mix(c,vec3(1.),k),c*(1.-.42*k),uDay); }`;

/** Discs and rings of light. */
const LIGHT = [`
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec4 b; out vec2 vQ; out vec4 vC;
void main(){ vQ=q; vC=b; gl_Position=clip(a.xy+q*a.z); }`, `
in vec2 vQ; in vec4 vC;
void main(){ float d=length(vQ); float i;
 if(vC.a<1.5){ i=(exp(-d*d*5.)-.0067)*step(d,1.); }
 else { i=exp(-pow((d-.86)/.06,2.))*step(d,1.); }
 i=max(i,0.); float m=max(vC.r,max(vC.g,vC.b)); o=vec4(vC.rgb*i,min(m*i,1.)*uDay); if(uDay>.5) o*=.62; }`] as const;

/** Round shapes that melt into each other, with a glossy surface. Clears outwards from where it landed. */
const LIQUID = [`
layout(location=0) in vec2 q; uniform vec4 uBox; out vec2 vP;
void main(){ vP=mix(uBox.xy,uBox.zw,q*.5+.5); gl_Position=clip(vP); }`, `
in vec2 vP; uniform vec4 uB[3]; uniform float uBA[3]; uniform vec3 uD[16]; uniform int uNB,uND;
uniform float uR,uK,uReveal,uSpan,uBand,uGlow,uWob,uT,uEdge; uniform vec2 uOrigin; uniform vec3 uColor; uniform float uCell; uniform vec3 uN[3];
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*h*k/6.; }
float box(vec2 p,vec4 b){ vec2 h=b.zw; float r=min(uR,min(h.x,h.y)); vec2 q=abs(p-b.xy)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float field(vec2 p){ float d=1e4;
 for(int i=0;i<uNB;i++) d=smin(d,box(p,uB[i]),2.);
 for(int i=0;i<uND;i++) if(uD[i].z>.05) d=smin(d,length(p-uD[i].xy)-uD[i].z,min(uK,uD[i].z*2.4));
 return d+uWob*(sin(p.x*.06+uT*19.)+.6*sin(p.x*.13-uT*26.)); }
void main(){ float d=field(vP); if(d>34.){ o=vec4(0.); return; }
 float wa=1e-6,wt=0.;
 for(int i=0;i<uNB;i++){ float w=exp(-max(box(vP,uB[i])+4.,-8.)/4.); wa+=w; wt+=w*uBA[i]; }
 for(int i=0;i<uND;i++) if(uD[i].z>.05){ float w=exp(-max(length(vP-uD[i].xy)-uD[i].z,-8.)/4.); wa+=w; wt+=w; }
 float al=clamp(wt/wa,0.,1.)*uFade;
 vec2 e=vec2(1.,0.); vec2 g=vec2(field(vP+e.xy)-d,field(vP+e.yx)-d);
 vec2 w=vP*.045; vec2 sw=vec2(sin(w.y*1.9+uT*5.+sin(w.x*1.3-uT*3.)*1.4),cos(w.x*1.6-uT*4.+sin(w.y*2.1+uT*3.4)*1.3));
 float deepIn=smoothstep(uEdge*.2,uEdge*1.1,-d);
 float h=clamp(-d/uEdge,0.,1.); float nz=sqrt(h*(2.-h)); vec3 n=normalize(vec3(g*(1.-h)+sw*.22*deepIn,nz+.02));
 float cover=smoothstep(.6,-.6,d);
 float dist=length((vP-uOrigin)*vec2(1.,1.5));
 float m=1.-smoothstep(0.,1.,(uReveal*(uSpan+uBand)-dist)/uBand);
 vec3 L=normalize(vec3(-.35,-.75,.55)); float df=max(dot(n,L),0.); vec3 rl=reflect(-L,n);
 float sp=pow(max(rl.z,0.),34.)*1.0+pow(max(dot(n,normalize(vec3(-.2,-.95,.25))),0.),22.)*.5;
 float rim=pow(1.-nz,2.2), under=smoothstep(.1,.95,n.y)*.5;
 vec3 deep=mix(uColor*.40+vec3(0.,.01,.03),mix(uColor,vec3(1.),.45),uDay);
 vec3 liq=mix(deep,uColor,.22+.70*df*df)+uColor*under*(1.-.6*deepIn)*(1.-.7*uDay)+mix(uColor,vec3(1.),.6)*rim*.35*(1.-uDay)+vec3(sp);
 liq=mix(liq,mix(liq,uColor*.72,rim*.55),uDay);
 float a=smoothstep(0.,.62,m); float ring=m*(1.-m)*4.;
 vec4 col=vec4(min(liq,vec3(1.2)),1.)*a*cover*al;
 col.rgb+=uColor*ring*.5*cover*al*(1.-uDay);
 float halo=exp(-max(d,0.)/9.)*(1.-cover)*uGlow*al*m; col+=vec4(uColor*halo,halo*uDay)*mix(1.,.55,uDay);
 if(uCell>.5){
  float mem=exp(-pow((d+1.5)/1.05,2.))+.4*exp(-pow((d+5.2)/1.3,2.));
  float gran=pow(max(sin(vP.x*.21+sin(vP.y*.23+uT*2.)*1.6)*sin(vP.y*.27+sin(vP.x*.13-uT*1.6)*2.),0.),2.);
  vec3 cy=uColor*(.10+.30*(1.-h)*(1.-h)+.22*gran*deepIn)+uColor*under*.35+vec3(sp)*.55; float ca=.30+.12*(1.-h);
  if(uDay>.5){ ca=.26+.16*(1.-h)+.18*gran*deepIn; cy=uColor*ca+vec3(sp)*.3; }
  for(int i=0;i<3;i++) if(uN[i].z>.3){ vec2 q=(vP-uN[i].xy)/uN[i].z; float r2=length(q); float nu=smoothstep(1.02,.88,r2); float z=sqrt(max(1.-r2*r2,0.));
   float lam=max(dot(normalize(vec3(q,z+.05)),L),0.); vec3 nc=uColor*(.35+.75*lam)+vec3(1.)*(pow(lam,12.)*.7+.75*exp(-dot(q-vec2(.12,.1),q-vec2(.12,.1))*9.))*(1.-.6*uDay);
   cy=mix(cy,nc,nu*.92); ca=max(ca,nu*mix(.85,.92,uDay)); float hl=exp(-abs(r2-1.)*5.)*.35; cy+=uColor*hl*(1.-uDay); }
  float ma=min(ca+mem*mix(.45,.8,uDay),1.);
  col=vec4(mix(cy+mix(uColor,vec3(1.),.35)*mem*1.05,min(cy,vec3(1.))*(1.-min(mem,1.)*.8)+uColor*.8*min(mem,1.)*.8,uDay),ma)*a*cover*al;
  float ch=exp(-max(d,0.)/8.)*(1.-smoothstep(12.,24.,d))*(1.-cover)*(uGlow+.05)*al*m; col+=vec4(uColor*ch,ch*uDay)*mix(1.,.55,uDay); }
 o=col; }`] as const;

/** Tapered, rounded, wet-looking strands. Where they overlap they join instead of adding up. */
const FIBRE = [`
layout(location=0) in vec2 q; layout(location=1) in vec4 ab; layout(location=2) in vec4 re; layout(location=3) in vec4 col;
out vec2 vP; flat out vec4 vAB,vRE,vC;
void main(){ vec2 a=ab.xy,b=ab.zw,d=b-a; float l=length(d); vec2 t=l>1e-4?d/l:vec2(1.,0.),n=vec2(-t.y,t.x);
 float m=max(re.x,re.y)+5.+26.*max(re.z,re.w); vP=(a+b)*.5+t*q.x*(l*.5+m)+n*q.y*m; vAB=ab; vRE=re; vC=col; gl_Position=clip(vP); }`, `
in vec2 vP; flat in vec4 vAB,vRE,vC;
void main(){ vec2 pa=vP-vAB.xy,ba=vAB.zw-vAB.xy; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-4),0.,1.);
 float r=mix(vRE.x,vRE.y,h),e=mix(vRE.z,vRE.w,h); vec2 dv=pa-ba*h; float d=length(dv);
 float thin=min(1.,r/.75),rr=max(r,.75); float body=(1.-smoothstep(rr-.7,rr+.7,d))*thin; float k=min(d/rr,1.),nz=sqrt(1.-k*k);
 float lit=max(dot(dv/max(rr,1e-3),vec2(-.35,-.85)),0.);
 vec3 c=mix(vC.rgb*(.34+.62*nz)+vec3(1.)*pow(lit,2.5)*.35,vC.rgb*(.72+.28*nz)+vec3(1.)*pow(lit,2.5)*.25,uDay); vec3 hot=hotter(vC.rgb,.8);
 c=mix(c,hot*mix(1.15,1.,uDay),clamp(e,0.,1.)*(.35+.65*nz));
 float o1=max(d-rr,0.); float g=exp(-o1/(2.2+4.*e))*(.10*thin+.55*e)+exp(-o1/9.)*.32*e; g*=1.-smoothstep(.45,1.,o1/(4.+26.*max(vRE.z,vRE.w)));
 float al=vC.a*uFade, ga=g*(1.-body)*mix(1.,.55,uDay);
 o=vec4((c*body+vC.rgb*ga)*al,(body*mix(.96,1.,uDay)+ga*uDay)*al); }`] as const;

/** A charge spreading through a membrane: bright at its two moving edges, with a soft tint between them. */
const CHARGE = [`
layout(location=0) in vec2 q; uniform vec4 uBox; out vec2 vP;
void main(){ vP=mix(uBox.xy-22.,uBox.zw+22.,q*.5+.5); gl_Position=clip(vP); }`, `
in vec2 vP; uniform vec4 uBox; uniform vec3 uColor; uniform vec2 uLR; uniform vec4 uA; uniform float uT,uR;
void main(){ vec2 c=(uBox.xy+uBox.zw)*.5,h=(uBox.zw-uBox.xy)*.5; vec2 q=abs(vP-c)-h+uR; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-uR;
 float wav=min(1.,uA.z*4.)*2.6*sin(vP.y*.32+uT*21.)+min(1.,uA.z*4.)*1.6*sin(vP.y*.71-uT*33.);
 float x=vP.x+wav,in0=1.-smoothstep(-.7,.7,d),m=smoothstep(uLR.x-3.,uLR.x+3.,x)*(1.-smoothstep(uLR.y-3.,uLR.y+3.,x));
 float fr=exp(-abs(x-uLR.x)/5.)+exp(-abs(x-uLR.y)/5.),fw=exp(-max(x-uLR.x,0.)/34.)*step(uLR.x,x)+exp(-max(uLR.y-x,0.)/34.)*step(x,uLR.y);
 float line=exp(-abs(d)/.9)*m,halo=exp(-max(d,0.)/7.)*(1.-in0)*m;
 float soft=uA.x*in0*m+uA.y*(line+.35*halo)+uA.z*fw*in0*m*.55, edge=uA.z*fr*in0*.8;
 o=vec4(uColor*soft+hotter(uColor,.7)*edge,mix(uA.x*in0*m*.6,min(soft+edge,1.),uDay)); o*=uFade*mix(1.,.8,uDay); }`] as const;

const WHITE: Color = [1, 1, 1];
const MAX_LIGHTS = 9000;
const MAX_FIBRES = 6000;
/** More than this and a big window costs more than anyone can see. */
const MAX_PIXELS = 4_000_000;

interface Program {
  program: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}

export interface LiquidShape {
  /** Centre x, centre y, half width, half height, opacity. */
  boxes: readonly (readonly [number, number, number, number, number])[];
  /** x, y, radius. */
  drops: readonly (readonly [number, number, number])[];
  /** x, y, radius. */
  nuclei?: readonly (readonly [number, number, number])[];
  color: Color;
  cell?: boolean;
  t: number;
  /** How much has cleared, outwards from `origin`. */
  reveal: number;
  origin: Point;
  span: number;
  band: number;
  round: number;
  wobble: number;
  edge: number;
  melt?: number;
}

/**
 * Draws the shapes effects are made of, on its own canvas. Everything is
 * measured in the caller's units, which {@link Painter.begin} maps onto the canvas.
 */
export class Painter {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<'light' | 'liquid' | 'fibre' | 'charge', Program>;
  private readonly quad: WebGLVertexArrayObject;
  private readonly lights = new Float32Array(MAX_LIGHTS * 8);
  private readonly fibres = new Float32Array(MAX_FIBRES * 12);
  private readonly lightVao: WebGLVertexArrayObject;
  private readonly fibreVao: WebGLVertexArrayObject;
  private readonly lightBuffer: WebGLBuffer;
  private readonly fibreBuffer: WebGLBuffer;
  private lightCount = 0;
  private fibreCount = 0;
  private width = 1;
  private height = 1;
  private day = 0;
  /** Fades out everything drawn from here on. */
  fade = 1;

  /** Throws when this machine can't draw with WebGL 2. */
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'noggin-effect-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.width = 1;
    this.canvas.height = 1;
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.programs = {
      light: this.compile(LIGHT), liquid: this.compile(LIQUID), fibre: this.compile(FIBRE), charge: this.compile(CHARGE),
    };
    const corners = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.quad = this.vertexArray(corners);
    this.lightBuffer = this.buffer(this.lights.byteLength);
    this.lightVao = this.vertexArray(corners, this.lightBuffer, 2);
    this.fibreBuffer = this.buffer(this.fibres.byteLength);
    this.fibreVao = this.vertexArray(corners, this.fibreBuffer, 3);
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Starts a frame. `scale` is how many of the caller's units one CSS pixel is. */
  begin(cssWidth: number, cssHeight: number, scale: number, day: boolean): void {
    const { gl, canvas } = this;
    const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, cssWidth * cssHeight)));
    const w = Math.max(1, Math.round(cssWidth * density));
    const h = Math.max(1, Math.round(cssHeight * density));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    this.width = cssWidth * scale;
    this.height = cssHeight * scale;
    this.day = day ? 1 : 0;
    this.fade = 1;
    this.lightCount = 0;
    this.fibreCount = 0;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  end(): void {
    this.flushFibres();
    this.flushLights();
  }

  /** Lets go of the canvas's memory, keeping what took time to compile. */
  rest(): void {
    this.canvas.remove();
    this.canvas.width = 1;
    this.canvas.height = 1;
  }

  destroy(): void {
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  get isLost(): boolean {
    return this.gl.isContextLost();
  }

  light(x: number, y: number, r: number, color: Color, strength: number, ring = false): void {
    const i = strength * this.fade;
    if (this.lightCount >= MAX_LIGHTS || i <= 0.002 || r <= 0) return;
    this.lights.set([x, y, r, 0, color[0] * i, color[1] * i, color[2] * i, ring ? 2 : 1], this.lightCount++ * 8);
  }

  /** The brightest light in `color`: white, or on a light page a deeper shade of it. */
  hot(color: Color): Color {
    return this.day ? [color[0] * 0.6, color[1] * 0.6, color[2] * 0.6] : WHITE;
  }

  /** Where something arrives: a flash, a ring, and a few sparks. */
  flash(p: Point, u: number, color: Color, size = 1): void {
    if (u < 0 || u > 0.6) return;
    const q = u / 0.6;
    const hot = this.hot(color);
    this.light(p[0], p[1], 40 * size * (0.6 + 0.4 * q), color, 0.9 * (1 - q) ** 2);
    this.light(p[0], p[1], 15 * size, hot, 0.7 * (1 - seg(u, 0, 0.2)));
    this.light(p[0], p[1], 38 * size * outCubic(q), color, 0.8 * (1 - q), true);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283 + rnd(i) * 0.5;
      const d = (18 + 26 * rnd(i * 3)) * size * outCubic(q);
      this.light(p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d, 3.4 * (1 - q * 0.6), i % 3 ? color : hot, 0.9 * (1 - q));
    }
  }

  fibre(a: Point, b: Point, r0: number, r1: number, e0: number, e1: number, color: Color, alpha = 1): void {
    if (this.fibreCount >= MAX_FIBRES || alpha < 0.004 || (r0 < 0.03 && r1 < 0.03)) return;
    this.fibres.set(
      [a[0], a[1], b[0], b[1], r0, r1, clamp(e0, 0, 1.4), clamp(e1, 0, 1.4), color[0], color[1], color[2], alpha],
      this.fibreCount++ * 12,
    );
  }

  dot(p: Point, r: number, energy: number, color: Color, alpha = 1): void {
    this.fibre(p, p, r, r, energy, energy, color, alpha);
  }

  /** A fibre through `points`; `radius` and `energy` are given how far along it is, from 0 to 1. */
  strand(points: readonly Point[], radius: (k: number) => number, energy: (k: number) => number, color: Color, alpha = 1): void {
    const n = points.length - 1;
    for (let i = 0; i < n; i++) {
      this.fibre(points[i]!, points[i + 1]!, radius(i / n), radius((i + 1) / n), energy(i / n), energy((i + 1) / n), color, alpha);
    }
  }

  /** Draws the fibres so far, so that what's drawn next goes on top. */
  flushFibres(): void {
    if (!this.fibreCount) return;
    const { gl } = this;
    this.use(this.programs.fibre);
    gl.bindVertexArray(this.fibreVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fibreBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fibres.subarray(0, this.fibreCount * 12));
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.fibreCount);
    gl.blendEquation(gl.FUNC_ADD);
    this.fibreCount = 0;
  }

  private flushLights(): void {
    if (!this.lightCount) return;
    const { gl } = this;
    this.use(this.programs.light);
    gl.bindVertexArray(this.lightVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lights.subarray(0, this.lightCount * 8));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lightCount);
    this.lightCount = 0;
  }

  /** `fill`, `line`, and `front` are how strong the tint, the outline, and the moving edges are. */
  charge(b: Box, left: number, right: number, color: Color, { fill = 0, line = 0, front = 0, t = 0, round }: {
    fill?: number; line?: number; front?: number; t?: number; round?: number;
  }): void {
    if (fill + line + front < 0.01) return;
    const { gl } = this;
    const { at } = this.use(this.programs.charge);
    gl.uniform4f(at('uBox'), b.x0, b.y0, b.x1, b.y1);
    gl.uniform3f(at('uColor'), color[0], color[1], color[2]);
    gl.uniform2f(at('uLR'), left <= b.x0 + 0.5 ? left - 40 : left, right >= b.x1 - 0.5 ? right + 40 : right);
    gl.uniform4f(at('uA'), fill, line, front * clamp((right - left) / 110, 0.25, 1), 0);
    gl.uniform1f(at('uT'), t);
    gl.uniform1f(at('uR'), round ?? Math.min(8, (b.y1 - b.y0) / 2));
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  liquid(shape: LiquidShape): void {
    const boxes = shape.boxes.filter((b) => b[4] > 0.004).slice(0, 3);
    const drops = shape.drops.filter((d) => d[2] > 0.05).slice(0, 16);
    if (!boxes.length && !drops.length) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const grow = (x: number, y: number, rx: number, ry: number) => {
      x0 = Math.min(x0, x - rx);
      y0 = Math.min(y0, y - ry);
      x1 = Math.max(x1, x + rx);
      y1 = Math.max(y1, y + ry);
    };
    const boxData = new Float32Array(12);
    const boxAlpha = new Float32Array(3);
    const dropData = new Float32Array(48);
    const nuclei = new Float32Array(9);
    boxes.forEach((b, i) => {
      grow(b[0], b[1], b[2], b[3]);
      boxData.set(b.slice(0, 4), i * 4);
      boxAlpha[i] = b[4];
    });
    drops.forEach((d, i) => {
      grow(d[0], d[1], d[2], d[2]);
      dropData.set(d, i * 3);
    });
    (shape.nuclei ?? []).slice(0, 3).forEach((n, i) => nuclei.set(n, i * 3));
    const { gl } = this;
    const { at } = this.use(this.programs.liquid);
    const margin = 30;
    gl.uniform4f(at('uBox'), x0 - margin, y0 - margin, x1 + margin, y1 + margin);
    gl.uniform4fv(at('uB'), boxData);
    gl.uniform1fv(at('uBA'), boxAlpha);
    gl.uniform3fv(at('uD'), dropData);
    gl.uniform3fv(at('uN'), nuclei);
    gl.uniform1i(at('uNB'), boxes.length);
    gl.uniform1i(at('uND'), drops.length);
    gl.uniform1f(at('uR'), shape.round);
    gl.uniform1f(at('uK'), shape.melt ?? 26);
    gl.uniform1f(at('uReveal'), shape.reveal);
    gl.uniform1f(at('uSpan'), shape.span);
    gl.uniform1f(at('uBand'), shape.band);
    gl.uniform1f(at('uGlow'), 0.35);
    gl.uniform1f(at('uWob'), shape.wobble);
    gl.uniform1f(at('uT'), shape.t);
    gl.uniform1f(at('uEdge'), shape.edge);
    gl.uniform2f(at('uOrigin'), shape.origin[0], shape.origin[1]);
    gl.uniform3f(at('uColor'), shape.color[0], shape.color[1], shape.color[2]);
    gl.uniform1f(at('uCell'), shape.cell ? 1 : 0);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private use(program: Program): Program {
    const { gl } = this;
    gl.useProgram(program.program);
    gl.uniform2f(program.at('uRes'), this.width, this.height);
    gl.uniform1f(program.at('uDay'), this.day);
    gl.uniform1f(program.at('uFade'), this.fade);
    return program;
  }

  private compile([vertex, fragment]: readonly [string, string]): Program {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX + vertex], [gl.FRAGMENT_SHADER, FRAGMENT + fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('WebGL 2 is not available');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'A shader failed to compile');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'A shader failed to link');
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      at: (name) => {
        let place = places.get(name);
        if (place === undefined) {
          place = gl.getUniformLocation(program, name);
          places.set(name, place);
        }
        return place;
      },
    };
  }

  private buffer(data: Float32Array<ArrayBuffer> | number): WebGLBuffer {
    const { gl } = this;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (typeof data === 'number') gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    else gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  }

  /** Four corners per shape, plus `count` groups of four numbers saying what each shape is. */
  private vertexArray(corners: WebGLBuffer, shapes?: WebGLBuffer, count = 0): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (shapes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, shapes);
      for (let i = 0; i < count; i++) {
        gl.enableVertexAttribArray(i + 1);
        gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, count * 16, i * 16);
        gl.vertexAttribDivisor(i + 1, 1);
      }
    }
    return vao;
  }
}