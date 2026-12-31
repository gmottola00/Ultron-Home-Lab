/**
 * Ultron's mouth, close up: a jaw as a height field lit by one lamp above, and
 * the steel slats behind its lips.
 *
 * `uB` holds a slat each: how tall, how red, how lit. All of them 0 to 1.
 */

export const SLATS = 48;

export const VERTEX = `#version 300 es
in vec2 q;
void main() { gl_Position = vec4(q, 0, 1); }`;

export const FRAGMENT = `#version 300 es
precision highp float;out vec4 o;uniform vec2 uR;uniform float uD;
float hash(float n){return fract(sin(n)*43758.5453);}float ns(float x){float i=floor(x),f=fract(x);return mix(hash(i),hash(i+1.),f*f*(3.-2.*f));}
uniform vec3 uGround;
const vec3 RED=vec3(1.,.105,.13);
float lamp(vec3 r){return .95*smoothstep(.22,.6,r.y)*smoothstep(1.,.72,r.y)+.12*smoothstep(.5,.95,abs(r.x));}
vec3 steel(vec3 N,float g){N=normalize(N+vec3(g,0.,0.));vec3 R=reflect(vec3(0,0,-1),N);float d=max(dot(N,normalize(vec3(-.1,.8,.6))),0.);return vec3(.052,.047,.049)*(.35+1.5*d)+vec3(.66,.68,.72)*lamp(R)*(.35+.65*d);}
uniform vec3 uB[${SLATS}];uniform float uN,uG,uO,uL;
/* the jaw as a height field, in units of half its width; y up from the middle of the mouth */
float gapH(float x){float a=abs(x);return uO*min(1.-.22*a,max(0.,(1.-a)*2.6));}
float mid(float x){return .13*abs(x);}
float z(vec2 p){float a=abs(p.x),h=gapH(p.x)+.035,y=p.y-mid(p.x);
  float base=sqrt(max(0.,1.7-p.x*p.x*1.15))*.62;
  float lip=.10*(smoothstep(-.02,.035,abs(y)-h)-smoothstep(.05,.13,abs(y)-h)*.75)*smoothstep(1.06,.86,a);
  float dish=-.10*exp(-pow((y-h-.27)/.12,2.))*smoothstep(.0,.35,a);
  float chin=.10*exp(-pow((y+h+.30)/.17,2.))*smoothstep(.75,.0,a);
  float cheek=.16*smoothstep(.12,-.12,abs(y-.28-(1.-a)*1.05)-.05)*smoothstep(.2,.7,a);
  float nose=.13*smoothstep(.16,.0,a)*smoothstep(h+.16,h+.5,y);
  return base+lip+dish+chin+cheek+nose;}
float line(vec2 p,vec2 a,vec2 b){vec2 d=b-a;float t=clamp(dot(p-a,d)/dot(d,d),0.,1.);return length(p-a-d*t);}
void main(){vec2 f=gl_FragCoord.xy;float mw=min(uR.x*.485,uR.y*1.25);vec2 p=(f-vec2(uR.x*.5,uR.y*.44))/mw;float px=1./mw,a=abs(p.x),y=p.y-mid(p.x),h=gapH(p.x)+.012;
  float e=max(px*1.5,.004);vec3 n=normalize(vec3(z(p-vec2(e,0))-z(p+vec2(e,0)),z(p-vec2(0,e))-z(p+vec2(0,e)),2.*e));
  float g=(ns(p.x*260.+ns(p.y*2.)*3.)-.5)*.05+(ns(p.x*900.)-.5)*.03;n.x+=uL*.12;
  vec3 c=steel(n,g);
  vec2 q=vec2(a,p.y);float s=min(min(line(q,vec2(.98,.09),vec2(.52,.62)),line(q,vec2(.52,.62),vec2(.62,1.4))),min(line(q,vec2(.52,.62),vec2(.0,.36)),line(q,vec2(.98,.03),vec2(.40,-.42))));
  s=min(s,line(q,vec2(.40,-.42),vec2(.34,-1.3)));s=min(s,line(q,vec2(.40,-.42),vec2(0.,-.36)));
  c*=1.-.9*smoothstep(.006+px,.006-px,s);c+=vec3(.10)*smoothstep(px*2.5,0.,abs(s-.010))*step(0.,n.y)*.8;
  c*=mix(.1,1.,smoothstep(1.25,.35,length(p*vec2(.86,1.15)-vec2(0.,.1))));
  float in_=smoothstep(px,-px,abs(y)-h)*step(a,1.);
  /* light that comes out of him */
  c+=RED*exp(-max(abs(y)-h,0.)*30.)*smoothstep(1.15,.5,a)*uG*.07;
  vec3 r=RED*uG*(.05+.30*exp(-a*a*2.6)*exp(-pow(y/max(h,.02),2.)*1.2));r+=vec3(.012,.006,.006);
  /* slats: narrower toward the corners, as on a round jaw */
  float u=asin(clamp(p.x*.93,-1.,1.))/asin(.93),x=(u*.5+.5)*uN,i=floor(x),fx=(fract(x)-.5)*2.;vec3 b=(i>=0.&&i<uN)?uB[int(i)]:vec3(0);
  float bw=2.*mw/uN*sqrt(max(.1,1.-p.x*p.x*.7))*.5,hh=h*mix(.16,.93,b.x),w=.74;
  float round_=length(max(vec2((abs(fx)-w)*bw+3.*uD,(abs(y)-hh)*mw+3.*uD),0.))-3.*uD;
  float m=smoothstep(.7,-.7,round_)*step(0.,i)*step(i,uN-1.);
  float bx=fx/w,by=(abs(y)-hh)*mw;vec3 bn=normalize(vec3(sign(bx)*smoothstep(.45,.75,abs(bx))*1.1+p.x*.35,.20+.34*y/max(h,.01),1.));vec3 bc=steel(bn,g*.8)*1.15+vec3(.07,.071,.078);bc+=vec3(.5)*smoothstep(-3.*uD,-.5*uD,by)*step(0.,y)*.7;bc*=mix(.55,1.,smoothstep(-1.,.4,y/max(h,.01)));
  bc=mix(bc,RED*(.55+.7*lamp(reflect(vec3(0,0,-1),bn))),b.y);
  bc=mix(bc,mix(vec3(.93,.95,1.),vec3(1.,.72,.68),b.y),b.z*.85);
  bc*=mix(.35,1.,smoothstep(-.1,.25,b.x))*(1.-.45*smoothstep(.5,1.,a));
  r=mix(r,bc,m);
  float sh=smoothstep(0.,.05,h-abs(y));r*=mix(.35,1.,sh);
  c=mix(c,r,in_);
  c=max(c,vec3(0))+uGround;c=mix(uGround,c,smoothstep(0.,uR.y*.16,f.y)*smoothstep(0.,uR.y*.14,uR.y-f.y));c=mix(c,uGround,smoothstep(1.02,1.28,a));
  c+=(hash(dot(f,vec2(12.9898,78.233)))-.5)*.008;o=vec4(c,1);}`;
