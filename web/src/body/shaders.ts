// Display-referred colours throughout, including both offscreen passes.
export const vertex = `
attribute vec3 joints, weights;
attribute vec2 corner;
uniform vec4 samples[25];
uniform vec2 scale, turn;
uniform float sway, breath, center;
varying vec3 n, local;
varying vec4 field;
varying vec2 patchUV;
void main() {
  vec3 p = position;
  float ribs = smoothstep(58.,74.,p.y)*(1.-smoothstep(79.,86.,p.y));
  p.x *= 1.+.007*ribs*breath;
  p.z *= 1.+.022*ribs*breath;
  p.y += .14*breath*smoothstep(52.,80.,p.y);
  p.x += sway*smoothstep(6.,54.,p.y);
  mat2 yaw = mat2(turn.x,-turn.y,turn.y,turn.x);
  p.xz = yaw*p.xz;
  n = normalize(normal);
  n.xz = yaw*n.xz;
  local = position;
  field = weights.x*samples[int(joints.x)] + weights.y*samples[int(joints.y)] + weights.z*samples[int(joints.z)];
  patchUV = corner;
  gl_Position = vec4((p.xy-vec2(0.,center))*scale,-p.z*.035,1.);
}`;

export const surface = `
uniform vec3 ice, steel, critical, whiteHot, ember, peak;
uniform float scanning, pulse, density, rear;
varying vec3 n, local;
varying vec4 field;
varying vec2 patchUV;
void main(){
  vec3 normalV=normalize(n);
  float facing=abs(normalV.z);
  float rim=pow(1.-facing,2.3);
  vec2 width=max(fwidth(patchUV),vec2(.0001));
  vec2 dist=min(patchUV,1.-patchUV)/width;
  vec2 fade=1.-smoothstep(vec2(.25),vec2(.76),width);
  vec2 line=exp(-dist*dist/(.202*density))*fade;
  float wire=max(line.x,line.y);
  float knots=line.x*line.y;
  float unknown=smoothstep(.18,.86,field.y);
  float selected=field.w;
  float heat=field.x/max(.001,1.-field.y);
  float danger=smoothstep(.35,.72,field.z);
  float warm=smoothstep(.11,.56,heat);
  vec3 cold=mix(steel,ice,.4+.4*rim);
  vec3 tint=mix(cold,ember,warm);
  tint=mix(tint,peak,smoothstep(.78,1.,heat));
  tint=mix(tint,critical,danger);
  float upper=max(0.,dot(normalV,normalize(vec3(-.45,.83,.33))));
  float side=pow(max(dot(normalV,normalize(vec3(.84,.3,.45))),0.),4.);
  float spine=exp(-.036*local.x*local.x);
  float light=.19+.64*upper+.41*side;
  float tissue=.5+.5*sin(local.y*.44+sin(local.x*1.1)+local.z*.52);
  float structure=smoothstep(.24,.82,tissue)*(.36+.64*upper);
  vec3 core=ice*vec3(.24,.72,1.)*(.024+.17*spine+.28*structure)*(.24+light)*(1.-danger);
  vec3 shell=tint*tint*(.019+.29*light*light+.038*selected+.078*heat);
  float sparse=mix(.45,1.,smoothstep(.09,.44,facing));
  vec3 filaments=tint*(wire*(.47+.39*light+.06*selected)+.25*knots)*sparse;
  vec3 fresnel=mix(tint,whiteHot,.19*(1.-danger))*(.96*rim+.045*(1.-facing));
  vec3 outLight=shell+filaments+fresnel+core*(1.-.64*warm);
  // Unknowns are samples at quad intersections, never cold zero-load fill.
  float dots=exp(-dot(dist,dist)/(1.04*density));
  outLight=mix(outLight,ice*(dots*.72+.11*rim),unknown*(1.-danger));
  outLight+=ice*.13*selected*(1.-selected)*4.*(1.-danger)*(1.-unknown);
  float plane=abs(local.y-scanning);
  outLight+=ice*(.48*exp(-plane*plane*5.)+.09*exp(-plane*.9))*(1.-danger);
  outLight+=ice*pulse*exp(-.52*dot(local-vec3(3.,76.,6.),local-vec3(3.,76.,6.)));
  if(rear>.5) outLight=ice*(.013+.074*wire+.04*rim)*(1.-unknown)*(1.-danger);
  gl_FragColor=vec4(outLight,1.);
}`;

export const quad = `
varying vec2 st;
void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`;

export const bloom = `
varying vec2 st;
uniform sampler2D body;
uniform vec2 texel;
void main(){
  vec3 light=vec3(0.);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec3 c=texture2D(body,st+vec2(float(i),float(j))*texel*1.5).rgb;
    light+=c*max(max(c.r,c.g),c.b);
  }
  gl_FragColor=vec4(light/9.,1.);
}`;

export const composite = `
uniform sampler2D body, glow;
uniform vec2 size, texel;
uniform vec3 ground, ice, steel;
uniform float crop, floorY, zoom, scanning;
varying vec2 st;

float band(float d, float w) {
  return 1.-smoothstep(w,w+1.1*fwidth(d),abs(d));
}
float noise(vec2 p) {
  return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
}
void main(){
  vec2 p=(st-.5)*vec2(size.x/size.y,1.);
  vec2 src=vec2(p.x*crop+.5,st.y);
  float x=abs(p.x);
  float h=st.y-floorY;
  vec3 blue=ice*vec3(.35,.67,.88);
  float cone=x/(.31-.14*p.y);
  float shaft=exp(-cone*cone*2.3);
  float halo=exp(-7.*dot(p,p));
  float rays=.5+.34*cos(cone*24.)+.16*cos(cone*53.);
  vec3 room=ground+blue*(.096*halo+shaft*(.032+.044*st.y+.041*rays));
  room+=blue*(.087*exp(-17.*x)*st.y+.16*pow(st.y,8.)*shaft);
  room+=blue*(.01+.025*rays)*exp(-3.*cone)*pow(st.y,3.)*cos(cone*123.);
  // Perspective grid dissolves towards the horizon. The rings share a
  // projected contact plane with the ankles, not a screen-space shadow.
  float depth=max(.015,.24-h*1.74);
  vec2 groundUV=vec2(p.x,h*5.6)*.24/depth;
  float radius=length(groundUV);
  vec2 cell=groundUV*16.;
  vec2 grid=abs(fract(cell-.5)-.5)/max(fwidth(cell),vec2(.00001));
  float rule=1.-smoothstep(.0,1.05,min(grid.x,grid.y));
  float floorMask=(1.-smoothstep(.016,.114,h))*exp(-2.6*x);
  room+=blue*floorMask*(.19*rule+.09);
  room+=blue*.27*exp(-radius*radius*23.)*floorMask;
  vec2 ringP=vec2(p.x,h*6.);
  float r=length(ringP);
  float angle=atan(ringP.y,ringP.x);
  float tick=fract(angle*28.64789+.5)-.5;
  float ticks=band(tick,.055)*(1.-smoothstep(.006,.013,abs(r-.267)));
  float cut=smoothstep(.14,.16,abs(sin(angle*3.)));
  float ring=.26*band(r-.278,.00016)+.22*band(r-.19,.0001);
  ring+=cut*(.64*band(r-.245,.00055)+.16*band(r-.237,.00025));
  room+=ice*(ring+.46*ticks)*(.54-.21*sin(angle));
  room+=blue*.12*exp(-abs(r-.245)*50.);
  if(src.x>0. && src.x<1.){
    vec4 figure=texture2D(body,src);
    vec3 diffusion=texture2D(glow,src).rgb*.25;
    for(int i=0;i<8;i++){
      float a=float(i)*.785398;
      vec2 offset=vec2(cos(a),sin(a))*texel;
      diffusion+=.0625*texture2D(glow,src+offset*5.).rgb;
      diffusion+=.03125*texture2D(glow,src+offset*14.).rgb;
    }
    vec3 light=figure.rgb+diffusion*.77;
    room=room*(1.-.88*figure.a)+light/(1.+.22*max(light.r,max(light.g,light.b)));
  }
  float scan=floorY+scanning*.009*zoom;
  room+=ice*shaft*exp(-abs(st.y-scan)*580.)*.27;
  room*=1.-.015*(1.+cos(gl_FragCoord.y*2.094395));
  room+=(noise(gl_FragCoord.xy)-.5)*(.013+.013*halo);
  gl_FragColor=vec4(room,1.);
}`;
