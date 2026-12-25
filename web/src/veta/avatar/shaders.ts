import { angles } from './model';

// Shader colours are display-referred. The only colour inputs are CSS tokens.
const common = /* glsl */ `
uniform vec3 ground, steel, pearl, ice, hot, danger, edge;
uniform float clock, blink, pose[17];
uniform vec2 gaze, extent;
uniform float pixel;
#define offline pose[0]
#define idle pose[1]
#define listening pose[2]
#define thinking pose[3]
#define speaking pose[4]
#define alerting pose[5]
#define level pose[6]
const float tau=6.28318530718;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec2 tickAt(float i){
  const float angles[7]=float[7](${angles.map((a) => a.toFixed(1)).join(',')});
  float a=radians(angles[int(i)]);
  return vec2(cos(a),sin(a));
}
float radius(){return 160.+listening*level*10.;}
vec2 centre(){return vec2(0.,-11.);}
vec4 projectPoint(vec3 p){
  return vec4((p.xy+vec2(0.,28.))*2./extent,-p.z/500.,1.);
}
void head(inout vec3 p,inout vec3 n,float weight){
  float breath=sin(clock*1.34)*(1.-offline);
  float yaw=weight*(.18-.12*listening-.15*alerting+.024*sin(clock*.53)+gaze.x*.041);
  float pitch=weight*(.024+.071*listening+.043*alerting-.067*thinking+.009*breath);
  float bank=weight*(-.038*idle+.055*listening-.026*thinking);
  p.z+=42.;
  p.xz=turn(yaw)*p.xz; n.xz=turn(yaw)*n.xz;
  p.yz=turn(pitch)*p.yz; n.yz=turn(pitch)*n.yz;
  p.z-=42.;
  p.xy=turn(bank)*p.xy; n.xy=turn(bank)*n.xy;
  p.y+=breath*(1.7-.8*weight)-weight*4.*listening;
  p.xy*=1.+.061*weight*listening;
}
float shell(vec3 p){
  float seam=abs(p.x)+.38*p.y-62.;
  return step(0.,seam)*smoothstep(12.,44.,p.y);
}
void part(inout vec3 p,float amount){
  p.xy+=vec2(sign(p.x)*13.,8.)*amount*thinking;
}
`;

export const grainVertex =
  common +
  /* glsl */ `
attribute vec4 origin, frame, shape, finish;
varying vec3 ink;
varying vec2 local;
varying vec3 info;
void main(){
  vec3 p=origin.xyz, n=normalize(frame.xyz);
  float kind=origin.w, seed=finish.y, noise=finish.z;
  float size=frame.w, tone=finish.x;
  float weight=0., seam=0.;
  vec2 corner=position.xy;
  local=corner;
  info=vec3(kind,noise,sign(p.x));
  if((seed<offline*.5 && kind!=3.) || (kind>=4. && thinking<.001)){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  if(kind==0.){
    weight=smoothstep(-149.,-88.,p.y);
    if(p.y > -33.){
      float t=(abs(p.x)-31.)/15.;
      float mid=-1.1+1.25*t;
      float top=step(mid,p.y);
      p.y+=blink*shape.x*mix(2.8,-8.5,top);
      p.z+=blink*shape.x*2.;
      p.y+=shape.y*(listening*2.3+idle*.9-thinking*1.3-alerting*(7.-.09*abs(p.x)));
      seam=shell(p);
      part(p,seam);
    }else{
      float jaw=pose[7]*speaking;
      float outside=smoothstep(9.,24.,abs(p.x));
      float hinge=(1.-smoothstep(-85.,-43.,p.y))*smoothstep(-67.,6.,p.z);
      float lower=mix(shape.x,hinge,outside);
      p.y-=jaw*lower*11.;
      p.z-=jaw*lower*3.;
      p.x+=sign(p.x)*speaking*(shape.z*5.*pose[8]-pose[9]*shape.w*p.x*sign(p.x)*.25);
      p.z+=speaking*shape.w*pose[9]*5.;
      p.y+=shape.y*(idle*(1.5+.035*p.x)+listening*1.6-alerting*1.3);
    }
    size*=1.55+seed*.27;
  }else if(kind==3.){
    weight=1.;
    p.x+=corner.x*16.*sign(p.x);
    p.y+=corner.y*6.7;
    p.z=19.8-2.5*corner.x;
  }else if(kind==4.){
    float a=tau*finish.w+clock*(.4+noise*.26);
    p=vec3(cos(a)*(106.+seed*23.),72.+sin(a)*35.+(noise-.5)*22.,sin(a)*121.-35.);
    p.y-=p.x*.23;
    size*=thinking;
  }else if(kind==5.){
    weight=1.;
    size*=thinking;
  }
  head(p,n,weight);
  float key=max(0.,dot(n,normalize(vec3(-.78,.91,.62))));
  float velvet=pow(max(0.,dot(n,normalize(vec3(-.46,.57,.79)))),14.);
  float rim=pow(max(0.,dot(n,normalize(vec3(1.,.28,.08)))),5.);
  float fill=.12+.1*max(n.z,0.);
  float lum=(fill+.71*key+.15*velvet+.96*rim)*tone;
  lum*=mix(.72+noise*.44,1.,alerting);
  if(kind==0.) {
    lum*=mix(.29,1.,smoothstep(-124.,-62.,origin.y));
    lum*=mix(.5,1.,smoothstep(-85.,0.,origin.z));
    lum+=thinking*seam*(1.-smoothstep(0.,1.8,abs(abs(origin.x)+.38*origin.y-62.)));
    float edgeGlow=smoothstep(59.,74.,abs(origin.x))*smoothstep(-60.,-15.,origin.z);
    lum+=.24*edgeGlow;
    // A narrow break in her left brow, and a little reflected iris light.
    float nick=1.-smoothstep(.38,1.35,abs(origin.x-.39*origin.y-31.));
    lum+=.39*nick*(1.-smoothstep(3.,5.,abs(origin.y-20.)))*step(10.,origin.z);
    float lip=1.-smoothstep(11.,21.,abs(origin.x));
    lum+=lip*.27*(1.-smoothstep(.1,1.6,abs(origin.y+72.7)))*step(29.,origin.z);
  }
  if(kind==1.)lum*=1.-smoothstep(36.,54.,finish.w);
  if(kind==2.)lum*=(.2+.8*smoothstep(7.,78.,abs(p.x)))*smoothstep(-236.,-202.,p.y);
  ink=mix(ground,pearl,clamp(lum,0.,1.2));
  if(kind==0.){
    vec2 eye=vec2(abs(origin.x)-31.,origin.y);
    float bounce=exp(-dot(eye,eye)*.009)*smoothstep(9.,15.,origin.z);
    ink+=ice*bounce*.29*(1.-blink);
  }
  if(kind==4.)ink=mix(steel,ice,step(.92,seed))*(.4+noise*.65);
  if(kind==5.){
    float pulse=smoothstep(.89,1.,cos(finish.w*10.-clock*4.));
    ink=(steel+ice*pulse)*tone*(.6+noise*.37);
  }
  ink=mix(ink,vec3(dot(ink,vec3(.3,.6,.1))*.67),offline);
  if(kind!=3.){
    if(kind==2.){
      corner.y*=1.+3.*pow(finish.w,5.);
      corner-=position.z*vec2(.32,.43);
      p.z+=position.z*size;
    }
    if(kind==0.) corner=turn(.08+noise*.22-alerting*.18)*corner;
    float hard=1.+.08*alerting;
    p.xy+=corner*size*.5*hard;
    p.z+=size*.16*(corner.y-corner.x);
  }
  gl_Position=projectPoint(p);
}`;

export const grainFragment =
  common +
  /* glsl */ `
varying vec3 ink;
varying vec2 local;
varying vec3 info;
void main(){
  if(info.x>2.5 && info.x<3.5){
    float t=local.x;
    float d=local.y*6.7-1.25*t;
    float lid=pow(max(0.,1.-t*t),.7);
    float edgeY=min(d+4.6*lid-2.7*blink,(4.65-.8*alerting)*lid-d-8.4*blink);
    if(edgeY<0.)discard;
    vec2 q=vec2(t*16.*info.z,d)-gaze*vec2(1.85,1.)-vec2(1.8,1.2);
    float r=length(q);
    float aperture=2.46-thinking*1.22;
    vec3 white=steel*(.17+.34*min(1.,edgeY/4.))*(1.-abs(t)*.72);
    vec3 iris=mix(hot,ice,smoothstep(3.1,5.3,r));
    iris*=.88+.12*sin(atan(q.y,q.x)*23.+r*.8);
    iris=mix(ground,iris,smoothstep(aperture-.25,aperture+.06,r));
    iris+=hot*.6*(1.-smoothstep(.04,.34,abs(r-aperture-.36)));
    iris+=hot*(1.-smoothstep(.44,.95,length(q-vec2(-1.25,.99))));
    iris*=1.-smoothstep(4.7,5.6,r);
    vec3 c=mix(iris,white,smoothstep(5.6,6.,r))*smoothstep(0.,1.5,edgeY);
    c*=1.-.56*smoothstep(1.3,4.65,d);
    c+=ice*.11*exp(-abs(r-5.7)*.5);
    gl_FragColor=vec4(mix(c,steel*.22,offline),1.);
  }else{
    // Three facets of an axonometric microcube on a two-triangle impostor.
    vec2 q=abs(local);
    float bevel=max(q.x,q.y);
    float light=local.y>.58+.19*local.x ? 1.17 : local.x>.56 ? .66 : 1.;
    float cut=smoothstep(.68,1.,bevel);
    gl_FragColor=vec4(ink*mix(light,.55,cut*.72),1.);
  }
}`;

export const hairVertex =
  common +
  /* glsl */ `
attribute vec4 fibre;
attribute vec3 across;
varying vec3 ink;
varying float width, gap;
void main(){
  float phase=fract(fibre.w), t=fibre.y;
  vec3 p=position, n=vec3(0.,0.,1.);
  float split=shell(p)*float(fibre.w<1.);
  gap=split*thinking;
  part(p,split);
  if(fibre.w>2.)p.xy+=vec2(13.,8.)*thinking*(1.-smoothstep(.01,.39,t));
  if(fibre.w>2.)p.x+=t*t*2.*sin(clock*1.5+t*4.);
  head(p,n,1.);
  vec2 dir=normalize(across.xy+vec2(.0001));
  p.xy+=vec2(-dir.y,dir.x)*sign(fibre.x)*max(abs(fibre.x),pixel*.56);
  gl_Position=projectPoint(p);
  width=sign(fibre.x);
  float wave=sin(3.14*t+phase*.9);
  float shine=.53+.61*wave*wave;
  float pulse=smoothstep(.93,1.,cos(t*7.-clock*3.9-phase*2.));
  ink=pearl*fibre.z*shine+ice*pulse*phase*(thinking+speaking*level+listening*level);
  if(fibre.w>2.)ink+=pearl*.15*(1.-smoothstep(.8,1.,t));
  ink=mix(ink,vec3(ink.g*.44),offline);
  if(phase<offline*.5)gl_Position=vec4(2.,2.,2.,1.);
}`;
export const hairFragment = /* glsl */ `
varying float width, gap;
varying vec3 ink;
void main(){
  if(fwidth(gap)>.015 && gap>.03)discard;
  gl_FragColor=vec4(ink,1.-width*width);
}
`;
export const plane = /* glsl */ `
varying vec2 coord;
void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
export const ring =
  common +
  /* glsl */ `
varying vec2 coord;
float line(float d,float w){return 1.-smoothstep(w,w+pixel,abs(d));}
void main(){
  vec2 p=(coord-.5)*extent-vec2(0.,28.)-centre();
  float r=length(p), delta=r-radius();
  float angle=degrees(atan(p.y,p.x));
  vec3 c=ground;
  if(angle<119.||angle>153.){
    c=mix(c,edge+steel*listening*level*.4,line(delta,.19));
    if(angle>18.&&angle<73.)c=mix(c,danger,line(delta,.92)*alerting);
    if(abs(delta)<25.){
      for(int i=0;i<7;i++){
        vec2 axis=tickAt(float(i));
        float d=dot(p,vec2(-axis.y,axis.x));
        float on=pose[10+i];
        if(dot(p,axis)>0.){
          float mark=line(d,.56+on*.66)*line(delta-2.,4.+on*4.);
          c=mix(c,mix(steel,ice,on),mark);
          c+=ice*on*.53*exp(-.19*length(vec2(d,delta)))*(1.-smoothstep(12.,25.,abs(delta)));
        }
      }
    }
  }
  gl_FragColor=vec4(c,1.);
}`;

export const streamVertex =
  common +
  /* glsl */ `
attribute vec3 route;
varying vec3 ink;
void main(){
  float t=fract(route.x+clock*.33);
  vec2 end=centre()+tickAt(route.y)*radius();
  vec2 start=vec2(sign(end.x)*63.,68.);
  vec2 mid=vec2(end.x*1.13,95.+route.z*21.);
  if(end.y>105.)mid=vec2(sign(end.x)*(132.+route.z*13.),116.+route.z*7.);
  if(end.y<0.)mid=vec2(sign(end.x)*(171.+route.z*15.),12.);
  vec2 p=mix(mix(start,mid,t),mix(mid,end,t),t);
  p+=position.xy*(.38+.58*pow(t,6.))*thinking;
  ink=mix(steel,ice,t)*thinking;
  gl_Position=projectPoint(vec3(p,-160.));
}`;
export const flat = /* glsl */ `
varying vec3 ink;
void main(){gl_FragColor=vec4(ink,1.);}
`;

// Quarter-resolution separable highlight bloom. Pair neighbouring taps
// with bilinear filtering, and composite on the second axis.
export const blur = /* glsl */ `
varying vec2 coord;
uniform sampler2D source, base;
uniform vec2 stepUV;
uniform bool composite;
vec3 tap(float k){
  vec3 c=texture2D(source,coord+stepUV*k).rgb;
  return composite ? c : max(c-.53,0.);
}
void main(){
  vec3 light=tap(0.)*.23+(tap(-1.4)+tap(1.4))*.27+(tap(-3.2)+tap(3.2))*.115;
  vec3 c=composite ? texture2D(base,coord).rgb+.67*light : light;
  gl_FragColor=vec4(c,1.);
}`;
