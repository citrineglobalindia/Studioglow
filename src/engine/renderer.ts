import type { Settings } from '../settings';
import { MAX_WARPS, type Warps } from '../ai/masks';

const VS = `#version 300 es
in vec2 a; out vec2 v_uv; uniform float u_flip;
void main(){ v_uv=a*0.5+0.5; if(u_flip>0.5) v_uv.y=1.0-v_uv.y; gl_Position=vec4(a,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 v_uv; out vec4 o;
float lum(vec3 c){ return dot(c,vec3(0.2126,0.7152,0.0722)); }
`;

const WARP = `
const int MAXW=${MAX_WARPS};
uniform int u_wn; uniform vec4 u_wc[MAXW]; uniform vec4 u_wm[MAXW]; uniform float u_aspect;
vec2 warpUV(vec2 uv){
  if(u_wn==0) return uv;
  vec2 p=vec2(uv.x*u_aspect,uv.y); vec2 d=vec2(0.);
  for(int i=0;i<MAXW;i++){ if(i>=u_wn) break;
    vec2 q=p-u_wc[i].xy; float r2=u_wc[i].z*u_wc[i].z; float d2=dot(q,q);
    if(d2<r2){
      if(u_wc[i].w<0.5){ float k=1.0-d2/r2; d-=u_wm[i].xy*k*k; } // smooth bump: full at the middle, nothing at the rim, no sudden step
      else { float t=1.0-d2/r2; d-=q*u_wm[i].z*t*t; }
    }
  }
  p+=d; return vec2(p.x/u_aspect,p.y);
}`;

const FS_COPY = HEAD + `uniform sampler2D u_tex; void main(){ o=texture(u_tex,v_uv); }`;
// face shape + healed blemishes: everything after this pass works on the cleaned-up image
const FS_WARP = HEAD + WARP + `uniform sampler2D u_tex; uniform sampler2D u_heal; uniform sampler2D u_face; uniform float u_healAmt; uniform float u_hm[8];
void main(){ vec2 w=warpUV(v_uv); vec3 c=texture(u_tex,w).rgb;
  if(u_healAmt>0.){ int fi=clamp(int(texture(u_face,w).r*255.+0.5),0,7); vec3 s=(texture(u_heal,w).rgb*255.-128.)/127.; c+=s*abs(s)*u_healAmt*u_hm[fi]; }
  o=vec4(clamp(c,0.,1.),1.); }`;
const FS_GAUSS = HEAD + `uniform sampler2D u_tex; uniform vec2 u_step; uniform float u_sig;
void main(){ vec4 s=vec4(0.); float w=0.;
  for(int i=-10;i<=10;i++){ float x=float(i); float g=exp(-0.5*x*x/(u_sig*u_sig)); s+=texture(u_tex,v_uv+u_step*x)*g; w+=g; }
  o=s/w; }`;
// Largest (u_dir>0) or smallest value along one axis. Max then min, each across and down, closes up narrow dark lines.
const FS_MORPH = HEAD + `uniform sampler2D u_tex; uniform vec2 u_step; uniform float u_dir;
void main(){ vec3 m=texture(u_tex,v_uv).rgb;
  for(int i=-5;i<=5;i++){ vec3 c=texture(u_tex,v_uv+u_step*float(i)).rgb; m=u_dir>0. ? max(m,c) : min(m,c); }
  o=vec4(m,1.); }`;
const FS_BILAT = HEAD + `uniform sampler2D u_tex; uniform vec2 u_step; uniform float u_sig; uniform float u_rs;
void main(){ vec3 c0=texture(u_tex,v_uv).rgb; vec3 s=vec3(0.); float w=0.;
  for(int i=-10;i<=10;i++){ float x=float(i); vec3 c=texture(u_tex,v_uv+u_step*x).rgb; vec3 dd=c-c0;
    float g=exp(-0.5*x*x/(u_sig*u_sig)-dot(dd,dd)/(2.*u_rs*u_rs)); s+=c*g; w+=g; }
  o=vec4(s/w,1.); }`;
// image premultiplied by a mask channel, so a later blur can be normalised by the blurred mask
const FS_PREMASK = HEAD + WARP + `uniform sampler2D u_tex; uniform sampler2D u_mask; uniform float u_invert;
void main(){ vec3 c=texture(u_tex,v_uv).rgb; float m=texture(u_mask,warpUV(v_uv)).r; m=mix(m,1.0-m,u_invert); o=vec4(c*m,m); }`;

const FS_MAIN = HEAD + WARP + `
uniform sampler2D u_a; uniform sampler2D u_s; uniform sampler2D u_b; uniform sampler2D u_l; uniform sampler2D u_l3; uniform sampler2D u_lw; uniform sampler2D u_mask; uniform sampler2D u_mask2; uniform sampler2D u_mask3; uniform sampler2D u_mask4; uniform sampler2D u_open; uniform sampler2D u_face;
uniform float u_hasOpen;
// one entry per person in the photo: see Renderer.draw for what each component holds
uniform vec4 u_p0[8]; uniform vec4 u_p1[8]; uniform vec4 u_p2[8]; uniform vec4 u_p3[8]; uniform vec4 u_p4[8]; uniform vec4 u_p5[8]; uniform vec4 u_p6[8]; uniform sampler2D u_og;
uniform float u_hasSkin; uniform float u_hasMask;
uniform float u_blem,u_sharp;
uniform float u_expo,u_contrast,u_high,u_shad,u_sat,u_vib; uniform vec3 u_wb;
vec3 grade(vec3 c){
  c=max(c,0.);
  c=pow(pow(c,vec3(2.2))*u_expo*u_wb,vec3(1./2.2));
  float l=lum(c);
  float sh=1.-smoothstep(0.,0.55,l); float hi=smoothstep(0.45,1.,l);
  c*=1.+u_shad*0.6*sh;
  c=mix(c, u_high>0. ? vec3(1.) : c*0.55, abs(u_high)*hi*0.5);
  c=(c-0.5)*(1.+u_contrast*0.7)+0.5;
  l=lum(c); c=mix(vec3(l),c,1.+u_sat);
  float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=mix(vec3(l),c,1.+u_vib*(1.-clamp(sat*1.6,0.,1.)));
  return clamp(c,0.,1.);
}
void main(){
  vec3 A=texture(u_a,v_uv).rgb; vec3 S=texture(u_s,v_uv).rgb; vec3 fine=A-S;
  vec2 muv=warpUV(v_uv);
  vec4 M=u_hasMask>0.5 ? texture(u_mask,muv) : vec4(0.);
  vec4 M2=u_hasMask>0.5 ? texture(u_mask2,muv) : vec4(0.);
  vec4 M3=u_hasMask>0.5 ? texture(u_mask3,muv) : vec4(0.);
  vec4 M4=u_hasMask>0.5 ? texture(u_mask4,muv) : vec4(0.);
  int fi=clamp(int(texture(u_face,muv).r*255.+0.5),0,7);
  vec4 p0=u_p0[fi], p1=u_p1[fi], p2=u_p2[fi], p3=u_p3[fi], p4=u_p4[fi];
  float u_smooth=p0.x, u_tex=p0.y, u_even=p0.z, u_clean=p0.w;
  float u_shine=p1.x, u_dc=p1.y, u_bags=p1.z, u_lips=p1.w;
  float u_teeth=p2.x, u_eyes=p2.y, u_nost=p2.z, u_glare=p2.w; vec4 p5=u_p5[fi]; vec4 p6=u_p6[fi];
  float open=u_hasOpen>0.5 ? texture(u_open,muv).a : 1.; // 1 on open skin, 0 on beard, hairline and edges
  vec3 res=A;
  if(u_hasSkin>0.5){
    vec3 B=texture(u_b,v_uv).rgb; vec4 Lr=texture(u_l,v_uv);
    vec3 Ln=Lr.rgb/max(Lr.a,1e-3); float lc=smoothstep(0.3,0.75,Lr.a);
    vec3 base=mix(A,B+fine*u_tex,u_smooth);
    if(u_clean>0.){ // what the mark removal left behind: flatten the blemish-sized band on open skin, keep pores
      float op=open*u_clean*lc;
      base=mix(base,mix(B,Ln,0.28)+fine*max(u_tex,0.85),op);
    }
    // spots: darker or redder than the surrounding skin tone
    float dl=lum(B)-lum(Ln); float dr=(B.r-B.g)-(Ln.r-Ln.g);
    float spot=clamp(smoothstep(0.012,0.06,-dl)+smoothstep(0.012,0.05,dr),0.,1.)*lc*u_blem;
    base=mix(base,Ln+fine*min(u_tex,0.7),spot);
    if(u_even>0.||u_shine>0.){
      vec4 a3=texture(u_l3,v_uv); vec3 n3=a3.rgb/max(a3.a,1e-3); float c3=smoothstep(0.15,0.5,a3.a);
      if(u_shine>0.){
        // Shine is light bouncing straight off oily skin: brighter than the skin around it and washed out towards
        // white. Both have to be true, so plain lighting across the face (bright but still skin coloured) is kept.
        float lb=max(lum(base),1e-3), l3=max(lum(n3),0.05); float ex=max(lb-l3,0.);
        float sb=(max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b)))/max(max(base.r,max(base.g,base.b)),1e-3);
        float s3=(max(n3.r,max(n3.g,n3.b))-min(n3.r,min(n3.g,n3.b)))/max(max(n3.r,max(n3.g,n3.b)),1e-3);
        float h=smoothstep(0.,0.3,ex/l3)*smoothstep(-0.15,0.25,(s3-sb)/max(s3,0.05))*u_shine*c3;
        base=mix(base/lb,n3/l3,0.4*h)*(lb-ex*0.62*h);
      }
      if(u_even>0.){ // pull patchy redness back to the face's broad skin tone
        float ex=max((base.r-base.g)-(n3.r-n3.g),0.)*u_even*c3;
        base.r-=ex*0.45; base.g+=ex*0.07; // evens blotches but leaves a blush in place
        float dl2=lum(n3)-lum(base); base+=clamp(dl2,-0.04,0.04)*0.35*u_even;
      }
    }
    float wk=min(M2.g*p3.x+M3.r*p3.y+M2.b*p3.z+M3.g*p3.w+M2.a*p4.x+M3.b*p4.y+M3.a*p4.z+M4.r*p4.w+M4.a*p5.z,1.);
    if(wk>0.){
      // A wrinkle is a narrow dark line. u_lw is the skin with such lines closed up, so the gap between it and the
      // skin is the line itself; where a line is found, the sharp dark core left in the fine detail is lifted too.
      vec3 Cw=texture(u_lw,v_uv).rgb; float lcw=max(lum(Cw),0.03), ls=max(lum(S),0.03), lb=max(lum(base),0.03);
      float d=max(lcw-ls,0.);
      // a wrinkle keeps the colour of skin and is only somewhat darker; a bindi, a red spot or a hair is neither
      float same=1.-smoothstep(0.05,0.12,length(S/ls-Cw/lcw));
      float mild=1.-smoothstep(0.34,0.46,d/lcw);
      mild*=1.-smoothstep(0.10,0.22,length(Cw-Ln)); // beside a glasses frame the closed-up picture is the frame, not skin
      float core=max(ls-lum(A),0.)*smoothstep(0.004,0.03,d);
      base*=1.+(d*1.1+core)/lb*wk*same*mild;
    }
    res=mix(A,base,M.r);
    // anything far from the local skin tone under the eye is not skin (a glasses rim, lashes): leave it alone
    float rim=1.-smoothstep(0.07,0.16,length(S-Ln));
    float uc=M.a*u_dc*lc*rim;
    res=mix(res,Ln+fine,0.5*uc)+uc*vec3(0.036,0.028,0.022);
    res=mix(res,Ln+fine,0.8*M.a*u_bags*lc*rim); // eye bags: flatten the puffed band under the eye
    res=mix(res,B+fine*0.3,0.85*M2.r*u_lips); // lips: smooth creases and flakes, keep their colour and outline
    if(u_glare>0.){
      // Glare on spectacle lenses. u_og is the picture with thin bright things (the frame) taken out, so what is still
      // brighter than the skin around it, or tinted away from skin colour, inside the lens area is a broad reflection.
      vec3 Og=texture(u_og,v_uv).rgb; float lo=max(lum(Og),1e-3), ll=max(lum(Ln),0.05);
      float bright=smoothstep(0.06,0.3,(lo-ll)/ll);
      float tint=smoothstep(0.07,0.2,length(Og/lo-Ln/ll))*step(ll*0.9,lo);
      float g=max(bright,tint)*M4.b*(1.-M.b)*u_glare*lc;
      res=mix(res,Ln+fine*0.6,g*0.85);
    }
    if(u_nost>0.){ // nostrils: the dark opening is evened out, which takes stray hairs and specks with it
      float dk=smoothstep(0.08,0.35,(lum(Ln)-lum(S))/max(lum(Ln),0.05));
      res=mix(res,B,M4.g*u_nost*dk);
    }
  }
  // teeth: only bright, low-saturation pixels inside the mouth
  float l=lum(res); float mx=max(res.r,max(res.g,res.b)); float mn=min(res.r,min(res.g,res.b));
  float tooth=smoothstep(0.28,0.5,l)*(1.-smoothstep(0.3,0.55,(mx-mn)/max(mx,1e-3)));
  if(p5.x>0.){ float l=lum(res); res=mix(res,mix(vec3(l),res,1.+0.5*p5.x)*(1.-0.08*p5.x),M2.r); } // lip colour: richer and a little deeper
  if(p5.y>0.) res+=M3.b*M.r*p5.y*vec3(0.055,-0.004,0.006); // blush on the cheeks
  if(p5.w>0.) res=mix(res,texture(u_b,v_uv).rgb,M.g*p5.w*0.8); // teeth flaws: even out stains and small gaps
  float tw=M.g*tooth*u_teeth;
  res=mix(res,mix(res,vec3(l),0.65)*1.12,tw);
  // eyes: lift and add clarity
  if(p6.x>0.){ // whites of the eyes: brighter and less veined, iris and lashes left alone
    float sp=max(res.r,max(res.g,res.b))-min(res.r,min(res.g,res.b)); float lw2=lum(res);
    float wht=smoothstep(0.3,0.55,lw2)*(1.-smoothstep(0.1,0.25,sp));
    res=mix(res,mix(vec3(lw2),res,0.45)*1.1,M.b*wht*p6.x);
  }
  if(p6.y>0.){ float rd=smoothstep(0.14,0.32,res.r-max(res.g,res.b)); res=mix(res,vec3(lum(res)*0.55),M.b*rd*p6.y); } // red eye
  float ew=M.b*u_eyes;
  res+=ew*(fine*1.6+res*0.10);
  res+=fine*u_sharp*1.4;
  o=vec4(grade(res),1.);
}`;

const FS_BG = HEAD + WARP + `
uniform sampler2D u_c; uniform sampler2D u_matte; uniform sampler2D u_blur; uniform sampler2D u_img;
uniform int u_mode; uniform vec3 u_color; uniform vec2 u_cover;
void main(){
  vec3 C=texture(u_c,v_uv).rgb;
  float al=smoothstep(0.12,0.95,texture(u_matte,warpUV(v_uv)).r);
  if(u_mode==1){ o=vec4(C,al); return; }
  vec3 bg=u_color;
  if(u_mode==3){ vec4 b=texture(u_blur,v_uv); bg=b.rgb/max(b.a,1e-3); }
  if(u_mode==4){ bg=texture(u_img,(v_uv-0.5)*u_cover+0.5).rgb; }
  o=vec4(mix(bg,C,al),1.);
}`;

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number; }
interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null>; }
interface Tex { tex: WebGLTexture; w: number; h: number; }

export interface RenderInput { settings: Settings; /** retouch settings of each person, in face order; empty means `settings` for everyone */ people?: Settings[]; warps: Warps; faceFrac: number; before?: boolean; /** residual clean-up strength on open skin for each person, 0..1 */ clean?: number[]; /** 0..1: show the original left of this point */ split?: number; }

export class Renderer {
  gl: WebGL2RenderingContext;
  private progs: Record<string, Prog> = {};
  private targets = new Map<string, Target>();
  private float: boolean;
  private src: Tex | null = null;
  private mask: Tex | null = null;      // feathered region mask
  private mask3: Tex | null = null; private mask4: Tex | null = null; private faceMap: Tex | null = null;
  private mask2: Tex | null = null;     // feathered lips / forehead / crow's feet / smile lines
  private matte: Tex | null = null;
  private bgImg: Tex | null = null;
  private heal: Tex | null = null;
  private black: WebGLTexture;
  readonly maxSize: number;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, preserveDrawingBuffer: true, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    this.float = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const sources: Record<string, string> = { copy: FS_COPY, warp: FS_WARP, gauss: FS_GAUSS, bilat: FS_BILAT, morph: FS_MORPH, premask: FS_PREMASK, main: FS_MAIN, bg: FS_BG };
    for (const k in sources) this.progs[k] = this.compile(sources[k]);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.black = this.newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  }

  private compile(fs: string): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader error');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link error');
    const u: Prog['u'] = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i)!.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  private newTex(): WebGLTexture {
    const gl = this.gl; const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private target(name: string, w: number, h: number, float = false): Target {
    const gl = this.gl; w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const key = name; let t = this.targets.get(key);
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    const tex = this.newTex();
    if (float && this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    t = { fbo, tex, w, h }; this.targets.set(key, t); return t;
  }

  private drop(name: string) { const t = this.targets.get(name); if (t) { this.gl.deleteFramebuffer(t.fbo); this.gl.deleteTexture(t.tex); this.targets.delete(name); } }

  /** Run a program into a target (or the canvas when dst is null). */
  private pass(prog: string, dst: Target | null, tex: Record<string, WebGLTexture>, set?: (u: Prog['u']) => void) {
    const gl = this.gl, pr = this.progs[prog];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
    gl.viewport(0, 0, dst ? dst.w : this.canvas.width, dst ? dst.h : this.canvas.height);
    gl.useProgram(pr.p);
    gl.uniform1f(pr.u.u_flip ?? null, dst ? 0 : 1);
    let unit = 0;
    for (const k in tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[k]); gl.uniform1i(pr.u[k] ?? null, unit); unit++; }
    set?.(pr.u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private warpUniforms(u: Prog['u'], w: Warps, aspect: number) {
    const gl = this.gl;
    gl.uniform1i(u.u_wn ?? null, w.n); gl.uniform1f(u.u_aspect ?? null, aspect);
    if (u.u_wc) gl.uniform4fv(u.u_wc, w.c); if (u.u_wm) gl.uniform4fv(u.u_wm, w.m);
  }

  /** Separable blur of `src` with standard deviation `sigma` (in src pixels), done at a reduced size when sigma is large. */
  /** The picture with dark lines narrower than about twice `radius` pixels filled in from the skin beside them. */
  private closeLines(name: string, src: WebGLTexture, sw: number, sh: number, radius: number, open = false): Target {
    const scale = Math.min(1, 5 / Math.max(radius, 0.01));
    const w = Math.max(8, sw * scale), h = Math.max(8, sh * scale), stepPx = Math.max(0.2, radius * scale / 5);
    const a = this.target(name + ':a', w, h, true), b = this.target(name + ':b', w, h, true);
    this.pass('copy', a, { u_tex: src });
    const run = (dst: Target, inp: WebGLTexture, dx: number, dy: number, dir: number) => this.pass('morph', dst, { u_tex: inp }, u => {
      this.gl.uniform2f(u.u_step ?? null, dx * stepPx / dst.w, dy * stepPx / dst.h); this.gl.uniform1f(u.u_dir ?? null, dir);
    });
    const d = open ? -1 : 1; // open = smallest then largest: removes thin bright things instead of thin dark ones
    run(b, a.tex, 1, 0, d); run(a, b.tex, 0, 1, d); run(b, a.tex, 1, 0, -d); run(a, b.tex, 0, 1, -d);
    return this.blur(name, a.tex, a.w, a.h, 1.2, true);
  }

  private blur(name: string, src: WebGLTexture, sw: number, sh: number, sigma: number, float: boolean, bilateral = 0): Target {
    const scale = Math.min(1, 3.5 / Math.max(sigma, 0.01));
    const w = Math.max(8, sw * scale), h = Math.max(8, sh * scale), sg = Math.max(0.6, sigma * scale);
    let input = src;
    if (scale < 1) { const d = this.target(name + ':d', w, h, float); this.pass('copy', d, { u_tex: src }); input = d.tex; }
    const stepPx = Math.max(1, sg * 3 / 10), prog = bilateral ? 'bilat' : 'gauss';
    const t1 = this.target(name + ':h', w, h, float), t2 = this.target(name, w, h, float);
    const run = (dst: Target, inp: WebGLTexture, dx: number, dy: number) => this.pass(prog, dst, { u_tex: inp }, u => {
      this.gl.uniform2f(u.u_step ?? null, dx * stepPx / dst.w, dy * stepPx / dst.h);
      this.gl.uniform1f(u.u_sig ?? null, sg / stepPx);
      if (bilateral) this.gl.uniform1f(u.u_rs ?? null, bilateral);
    });
    run(t1, input, 1, 0); run(t2, t1.tex, 0, 1);
    return t2;
  }

  setImage(source: TexImageSource, w: number, h: number) {
    const gl = this.gl;
    if (this.src) gl.deleteTexture(this.src.tex);
    const tex = this.newTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.src = { tex, w, h };
    this.canvas.width = w; this.canvas.height = h;
  }

  private rawTex(old: Tex | null, d: { data: Uint8Array; w: number; h: number }): Tex {
    const gl = this.gl; if (old) gl.deleteTexture(old.tex);
    const tex = this.newTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, d.w, d.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d.data);
    return { tex, w: d.w, h: d.h };
  }

  /** Uploads a hard-edged mask and returns a feathered copy. */
  private feather(d: { data: Uint8Array; w: number; h: number }): Tex {
    const raw = this.rawTex(null, d);
    const b = this.blur('maskblur', raw.tex, d.w, d.h, 4.5, false);
    // keep a private copy so later blurs can reuse the scratch targets
    const keep = this.newTex(); const gl = this.gl;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, b.w, b.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.bindTexture(gl.TEXTURE_2D, keep);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, b.w, b.h);
    gl.deleteTexture(raw.tex); this.drop('maskblur'); this.drop('maskblur:h');
    return { tex: keep, w: b.w, h: b.h };
  }
  setMask(d: { data: Uint8Array; data2?: Uint8Array; data3?: Uint8Array; data4?: Uint8Array; w: number; h: number } | null) {
    for (const k of ['mask', 'mask2', 'mask3', 'mask4'] as const) { if (this[k]) { this.gl.deleteTexture(this[k]!.tex); this[k] = null; } }
    if (!d) return;
    this.mask = this.feather(d);
    if (d.data2) this.mask2 = this.feather({ data: d.data2, w: d.w, h: d.h });
    if (d.data3) this.mask3 = this.feather({ data: d.data3, w: d.w, h: d.h });
    if (d.data4) this.mask4 = this.feather({ data: d.data4, w: d.w, h: d.h });
  }
  /** Which person each part of the photo belongs to (red channel = index into `people`). */
  setFaceMap(d: { data: Uint8Array; w: number; h: number } | null) {
    const gl = this.gl;
    if (this.faceMap) { gl.deleteTexture(this.faceMap.tex); this.faceMap = null; }
    if (!d) return;
    this.faceMap = this.rawTex(null, d);
    gl.bindTexture(gl.TEXTURE_2D, this.faceMap.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  setMatte(d: { data: Uint8Array; w: number; h: number } | null) {
    if (!d) { if (this.matte) this.gl.deleteTexture(this.matte.tex); this.matte = null; return; }
    this.matte = this.rawTex(this.matte, d);
  }
  /** Blemish healing delta from computeHeal(), or null to clear it. */
  setHeal(d: { data: Uint8Array; w: number; h: number } | null) {
    if (!d) { if (this.heal) this.gl.deleteTexture(this.heal.tex); this.heal = null; return; }
    this.heal = this.rawTex(this.heal, d);
  }
  setBackgroundImage(source: TexImageSource | null, w = 0, h = 0) {
    const gl = this.gl; if (this.bgImg) gl.deleteTexture(this.bgImg.tex); this.bgImg = null;
    if (!source) return;
    const tex = this.newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.bgImg = { tex, w, h };
  }
  get hasMatte() { return !!this.matte; }
  get hasBackgroundImage() { return !!this.bgImg; }

  render(input: RenderInput) {
    const gl = this.gl, src = this.src; if (!src) return;
    this.draw(input);
    if (input.split != null && !input.before) {
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, Math.round(input.split * this.canvas.width), this.canvas.height);
      this.pass('copy', null, { u_tex: src.tex });
      gl.disable(gl.SCISSOR_TEST);
    }
  }

  private draw({ settings: s, people, warps, faceFrac, before, clean = [] }: RenderInput) {
    const gl = this.gl, src = this.src; if (!src) return;
    const W = src.w, H = src.h, aspect = W / H;
    if (before) { this.pass('copy', null, { u_tex: src.tex }); return; }
    const v = (k: keyof Settings) => (s[k] as number) / 100;
    const fs = (faceFrac > 0 ? faceFrac * W : 0.22 * Math.min(W, H)); // face width in pixels
    const mask = this.mask?.tex ?? this.black, faceMap = this.faceMap?.tex ?? this.black;
    // Per-person amounts, already scaled by that person's overall strength. Five vec4 for each of up to 8 people:
    // p0 smooth, texture, even tone, clean-up | p1 shine, dark circles, eye bags, lips | p2 teeth, eyes, nostrils, -
    // p3 forehead, eleven, eye, nasal wrinkles | p4 smile, cheek, marionette, perioral wrinkles
    const ppl = people?.length ? people.slice(0, 8) : [s];
    const P = [0, 1, 2, 3, 4, 5, 6].map(() => new Float32Array(32)), hm = new Float32Array(8);
    const any = { skin: false, wide: false, lines: false, heal: false, glare: false };
    for (let i = 0; i < 8; i++) {
      const q = ppl[Math.min(i, ppl.length - 1)], ms = q.master / 100, a = (k: keyof Settings) => (q[k] as number) / 100 * ms;
      const cl = this.heal ? (clean[Math.min(i, clean.length - 1)] ?? 0) * ms : 0;
      P[0].set([Math.max(a('smooth'), a('soften')), q.texture / 100 * (1 - 0.7 * a('soften')), a('evenTone'), cl], i * 4);
      P[1].set([a('shine'), a('darkCircles'), a('eyeBags'), a('lipLines')], i * 4);
      P[2].set([a('teeth'), a('eyes'), a('nostril'), a('glare')], i * 4);
      P[5].set([a('lipColour'), a('blush'), a('neckWrinkles'), a('teethFlaws')], i * 4);
      P[6].set([a('eyeWhite'), q.redEye ? ms : 0, 0, 0], i * 4);
      P[3].set([a('foreheadWrinkles'), a('elevenLines'), a('crowsFeet'), a('nasalWrinkles')], i * 4);
      P[4].set([a('smileLines'), a('cheekWrinkles'), a('marionette'), a('perioral')], i * 4);
      hm[i] = ms;
      if (i < ppl.length) {
        const lines = P[3].subarray(i * 4, i * 4 + 4).some(x => x > 0) || P[4].subarray(i * 4, i * 4 + 4).some(x => x > 0);
        any.lines ||= lines || a('neckWrinkles') > 0; any.skin ||= a('neckWrinkles') > 0; any.glare ||= a('glare') > 0; any.wide ||= a('evenTone') > 0 || a('shine') > 0; any.heal ||= ms > 0;
        any.skin ||= lines || cl > 0 || ['smooth', 'soften', 'teethFlaws', 'darkCircles', 'evenTone', 'shine', 'eyeBags', 'lipLines', 'nostril', 'glare'].some(k => a(k as keyof Settings) > 0);
      }
    }

    // 1. face shape
    let A = src.tex;
    const healAmt = this.heal && any.heal ? 1 : 0;
    if (warps.n > 0 || healAmt > 0) {
      const t = this.target('A', W, H);
      this.pass('warp', t, { u_tex: src.tex, u_heal: this.heal?.tex ?? this.black, u_face: faceMap }, u => { this.warpUniforms(u, warps, aspect); gl.uniform1f(u.u_healAmt ?? null, healAmt); gl.uniform1fv(u.u_hm ?? null, hm); });
      A = t.tex;
    }
    // 2. frequency layers
    const S = this.blur('S', A, W, H, Math.max(1.2, fs * 0.0045), false).tex;
    const needSkin = !!this.mask && any.skin;
    let B = this.black, L = this.black, L3 = this.black, Lw = this.black, Og = this.black;
    if (needSkin) {
      B = this.blur('B', A, W, H, fs * 0.02, true, 0.075).tex;
      const pm = this.target('pm', W / 2, H / 2, true);
      this.pass('premask', pm, { u_tex: A, u_mask: mask }, u => { this.warpUniforms(u, warps, aspect); gl.uniform1f(u.u_invert ?? null, 0); });
      L = this.blur('L', pm.tex, pm.w, pm.h, fs * 0.04 / 2, true).tex;
      if (any.wide) L3 = this.blur('L3', pm.tex, pm.w, pm.h, fs * 0.2 / 2, true).tex;
      if (any.lines) Lw = this.closeLines('Lw', S, W, H, fs * 0.014).tex;
      if (any.glare) Og = this.closeLines('Og', S, W, H, fs * 0.014, true).tex;
    }
    // 3. retouch + colour
    const useBg = s.bgMode !== 'none' && !!this.matte && (s.bgMode !== 'image' || !!this.bgImg);
    const C = useBg ? this.target('C', W, H) : null;
    const t = v('temp'), ti = v('tint');
    this.pass('main', C, { u_a: A, u_s: S, u_b: B, u_l: L, u_l3: L3, u_lw: Lw, u_mask: mask, u_mask2: this.mask2?.tex ?? this.black, u_mask3: this.mask3?.tex ?? this.black, u_mask4: this.mask4?.tex ?? this.black, u_open: this.heal?.tex ?? this.black, u_face: faceMap, u_og: Og }, u => {
      gl.uniform1f(u.u_hasOpen ?? null, this.heal ? 1 : 0);
      P.forEach((arr, i) => gl.uniform4fv(u['u_p' + i] ?? null, arr));
      this.warpUniforms(u, warps, aspect);
      gl.uniform1f(u.u_hasSkin ?? null, needSkin ? 1 : 0); gl.uniform1f(u.u_hasMask ?? null, this.mask ? 1 : 0);
      gl.uniform1f(u.u_blem ?? null, 0); gl.uniform1f(u.u_sharp ?? null, v('sharpen'));
      gl.uniform1f(u.u_expo ?? null, Math.pow(2, v('exposure') * 1.5)); gl.uniform1f(u.u_contrast ?? null, v('contrast'));
      gl.uniform1f(u.u_high ?? null, v('highlights')); gl.uniform1f(u.u_shad ?? null, v('shadows'));
      gl.uniform1f(u.u_sat ?? null, v('saturation')); gl.uniform1f(u.u_vib ?? null, v('vibrance'));
      gl.uniform3f(u.u_wb ?? null, 1 + 0.22 * t + 0.08 * ti, 1 - 0.14 * ti, 1 - 0.22 * t + 0.08 * ti);
    });
    if (!C) return;
    // 4. background
    const mode = { none: 0, remove: 1, color: 2, blur: 3, image: 4 }[s.bgMode];
    let blurTex = this.black;
    if (mode === 3) {
      const pb = this.target('pb', W / 2, H / 2, true);
      this.pass('premask', pb, { u_tex: C.tex, u_mask: this.matte!.tex }, u => { this.warpUniforms(u, warps, aspect); gl.uniform1f(u.u_invert ?? null, 1); });
      blurTex = this.blur('BG', pb.tex, pb.w, pb.h, Math.max(0.5, Math.min(W, H) * 0.03 * (s.bgBlur / 100) / 2 + 0.5), true).tex;
    }
    const hex = s.bgColor.replace('#', ''); const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    let cover: [number, number] = [1, 1];
    if (mode === 4 && this.bgImg) { const ia = this.bgImg.w / this.bgImg.h; cover = ia > aspect ? [aspect / ia, 1] : [1, ia / aspect]; }
    this.pass('bg', null, { u_c: C.tex, u_matte: this.matte!.tex, u_blur: blurTex, u_img: this.bgImg?.tex ?? this.black }, u => {
      this.warpUniforms(u, warps, aspect);
      gl.uniform1i(u.u_mode ?? null, mode); gl.uniform3f(u.u_color ?? null, rgb[0], rgb[1], rgb[2]); gl.uniform2f(u.u_cover ?? null, cover[0], cover[1]);
    });
  }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
