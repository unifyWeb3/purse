precision highp float;
uniform vec2 res; uniform vec2 off; uniform float layer; uniform float mode; 
const float PI=3.14159265;
const vec3 R=vec3(1.34,0.94,0.80);
const float H=0.44; // hinge height
uniform vec2 open; uniform float coins; uniform vec4 view; uniform float dens;
#define dirF vec2(cos(open.x),sin(open.x))
#define dirB vec2(cos(open.y),sin(open.y))
float ell(vec3 p){ vec3 q=p; q.y+=0.10*smoothstep(0.0,1.2,-p.y)*0.0; float k0=length(q/R),k1=length(q/(R*R)); return k0*(k0-1.0)/k1; }
float plane(vec2 yz, vec2 d){ return yz.x*d.y-yz.y*d.x; } // signed distance to the line through the hinge along d
float pleat(vec3 p, out float th){ th=atan(p.x,abs(p.z)+0.12); float up=smoothstep(-0.75,0.45,p.y); float s=cos(th*19.0+0.6*sin(th*3.0)); return 0.038*up*s*(0.6+0.4*cos(th*2.0)) ; }
float sphere(vec3 p,float r){return length(p)-r;}
float coin(vec3 p,float r,float h){ vec2 d=vec2(length(p.xz)-r,abs(p.y)-h); return min(max(d.x,d.y),0.0)+length(max(d,0.0))-0.012; }
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 rimPoint(vec2 d){ // middle of a rim: hinge + t*d on the ellipse x=0
  float a=d.x*d.x/(R.y*R.y)+d.y*d.y/(R.z*R.z), b=2.0*H*d.x/(R.y*R.y), c=H*H/(R.y*R.y)-1.0; float t=(-b+sqrt(b*b-4.0*a*c))/(2.0*a); return vec3(0.0,H+t*d.x,t*d.y); }
const float G=-0.905;
vec3 cpos(int i, vec3 p){ // coin-local coordinates
  if(i==0){ p-=vec3(-1.42,G+0.045,0.62); return p; }
  if(i==1){ p-=vec3(-1.36,G+0.135,0.58); p.xz=rot(0.5)*p.xz; return p; }
  if(i==2){ p-=vec3(-1.45,G+0.225,0.64); p.xz=rot(1.1)*p.xz; return p; }
  if(i==3){ p-=vec3(1.16,G+0.045,1.02); p.xz=rot(0.3)*p.xz; return p; }
  if(i==4){ p-=vec3(1.50,G+0.285,0.42); p.xz=rot(0.55)*p.xz; p.yz=rot(1.16)*p.yz; return p; }
  p-=vec3(-0.76,G+0.045,1.14); p.xz=rot(0.8)*p.xz; return p; }
// id: 1 front cloth, 2 back cloth, 3 front rim, 4 back rim, 5 clasp, 6 coin, 7 ground
vec2 U(vec2 a, vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  float th; float e=ell(p); float ds=pleat(p,th); vec2 yz=vec2(p.y-H,p.z);
  float pf=plane(yz,dirF), pb=plane(yz,dirB); // wedge between rims: pf>0 and pb<0
  float wedge=max(-pf,pb); // negative inside the opening
  float eo=e-ds; float shell=abs(eo+0.02)-0.02; float body=max(shell,-wedge);
  vec2 r=vec2(body*0.72, p.z>0.0?1.0:2.0);
  float tf=length(vec2(e*1.0,pf))-0.050; tf=max(tf,-dot(yz,dirF)-0.02); float tb=length(vec2(e,pb))-0.050; tb=max(tb,-dot(yz,dirB)-0.02);
  r=U(r,vec2(tf*0.8,3.0)); r=U(r,vec2(tb*0.8,4.0));
  // hinges
  float hx=R.x*sqrt(1.0-H*H/(R.y*R.y)); vec3 hp=vec3(abs(p.x)-hx,p.y-H,p.z); r=U(r,vec2(sphere(hp,0.082),3.0));
  // kiss lock
  vec3 mf=rimPoint(dirF), mb=rimPoint(dirB); vec3 nf=normalize(vec3(0.0,0.42,0.55)), nb=normalize(vec3(0.0,1.0,-0.1));
  r=U(r,vec2(sphere(p-mf-nf*0.17-vec3(0.075,0,0),0.115),5.0)); r=U(r,vec2(sphere(p-mb-nb*0.17+vec3(0.075,0,0),0.115),5.5));
  float h=clamp(dot(p-mf,nf)/0.13,0.0,1.0); r=U(r,vec2(length(p-mf-nf*0.13*h-vec3(0.03*h,0,0))-0.034,5.0));
  h=clamp(dot(p-mb,nb)/0.13,0.0,1.0); r=U(r,vec2(length(p-mb-nb*0.13*h+vec3(0.03*h,0,0))-0.034,5.5));
  if(coins>0.5) for(int i=0;i<6;i++){ vec3 q=cpos(i,p); r=U(r,vec2(coin(q,0.30,0.030),6.0+float(i)*0.01)); }
  r=U(r,vec2(p.y-G,7.0));
  return r; }
vec3 nrm(vec3 p){ vec2 e=vec2(0.0012,0.0); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }
float shadow(vec3 p,vec3 l){ float r=1.0,t=0.04; for(int i=0;i<40;i++){ float d=map(p+l*t).x; r=min(r,9.0*d/t); t+=clamp(d,0.02,0.15); if(r<0.02||t>4.0) break; } return clamp(r,0.0,1.0); }
float ao(vec3 p,vec3 n){ float o=0.0,s=1.0; for(int i=1;i<=5;i++){ float h=0.05*float(i); o+=(h-map(p+n*h).x)*s; s*=0.8; } return clamp(1.0-1.9*o,0.0,1.0); }
float star(vec2 p,float r){ float a=atan(p.x,p.y); float k=2.0*PI/5.0; a=mod(a+k*0.5,k)-k*0.5; vec2 q=length(p)*vec2(cos(a),abs(sin(a))); vec2 A=vec2(r,0.0),B=r*0.42*vec2(cos(k*0.5),sin(k*0.5)); vec2 e=B-A; return -( (q.x-A.x)*e.y-(q.y-A.y)*e.x )/length(e); }
// a line whose width carries the tone. v: coordinate in lines, tone 0 black .. 1 paper
float line(float v,float tone){ float f=abs(fract(v)-0.5)*2.0; float w=clamp(1.0-tone,0.0,1.0); return smoothstep(-0.10,0.10,w-f); }
uniform vec3 INK; uniform vec3 CLOTH; uniform vec3 METAL; uniform vec3 INSIDE;
vec4 shade(vec2 uv){
  float pitch=view.x; vec3 fw=vec3(0.0,-sin(pitch),-cos(pitch)), up=vec3(0.0,cos(pitch),-sin(pitch)), rt=vec3(1,0,0);
  vec3 ro=-fw*9.0+vec3(0.0,view.y,0.0); vec3 rd=normalize(fw*4.1+rt*uv.x+up*uv.y);
  float t=6.0; vec2 h=vec2(1.0,0.0); bool hit=false; for(int i=0;i<190;i++){ h=map(ro+rd*t); if(h.x<0.0008){hit=true;break;} t+=h.x*0.85; if(t>16.0) break; }
  if(!hit) return vec4(0.0);
  vec3 p=ro+rd*t; vec3 n=nrm(p); vec3 L=normalize(vec3(-0.55,0.85,0.62)); float id=h.y; float nl=dot(n,L); float sh=shadow(p+n*0.01,L); float o=ao(p,n); float fr=pow(1.0-max(dot(n,-rd),0.0),2.0);
  float ink=0.0; vec3 base=vec3(1.0); float alpha=1.0; float tone;
  bool front=!(id==2.0||id==4.0||id==5.5);
  if(id==1.0||id==2.0){ 
    float th; pleat(p,th); bool inside=ell(p)<-0.012+pleat(p,th); 
    tone=0.24+0.86*max(nl,0.0)*mix(0.5,1.0,sh); tone*=mix(0.45,1.0,o); tone+=0.10*fr; 
    if(id==2.0||inside){ tone=0.62*tone+0.06; }
    float v=asin(clamp(p.y/R.y,-1.0,1.0)); float u=th; 
    // lines wrap the cloth and dip into the folds
    float a=line(v*34.0*dens+0.55*cos(th*19.0+0.6*sin(th*3.0))*smoothstep(-0.75,0.45,p.y),clamp(tone*1.05+0.04,0.0,0.93));
    float b=line(u*26.0*dens,clamp(tone*1.9+0.28,0.0,1.05));
    ink=max(a,b); base=(id==2.0||inside)?INSIDE:CLOTH; base=mix(base*0.80,mix(base,vec3(1.0),0.16),smoothstep(0.1,0.95,tone));
  } else if(id==3.0||id==4.0){ 
    float an=atan(p.x,length(p.yz-vec2(H,0.0))); vec3 rl=reflect(rd,n); float sp=smoothstep(0.55,0.98,dot(rl,L)); tone=0.22+0.62*max(nl,0.0)*mix(0.6,1.0,sh)+0.7*sp; tone*=mix(0.6,1.0,o);
    ink=line(an*64.0*dens,clamp(tone,0.0,1.02)); base=mix(METAL*0.78,METAL,tone); base=mix(base,vec3(1.0),0.75*sp);
  } else if(id>=5.0&&id<6.0){ vec3 rl=reflect(rd,n); float sp=smoothstep(0.75,0.99,dot(rl,L)); tone=0.20+0.75*max(nl,0.0)+sp; tone*=mix(0.6,1.0,o); ink=line(acos(clamp(n.y,-1.0,1.0))*7.0*dens*1.3,clamp(tone,0.0,1.04)); base=mix(mix(METAL*0.72,METAL,tone),vec3(1.0),0.9*sp);
  } else if(id>=6.0&&id<7.0){ int k=int(floor((id-6.0)*100.0+0.5)); vec3 q=p; for(int i=0;i<6;i++) if(i==k) q=cpos(i,p); float r=length(q.xz); 
    tone=0.56+0.50*max(nl,0.0)*mix(0.35,1.0,sh); tone*=mix(0.75,1.0,o);
    if(abs(q.y)>0.034&&r<0.302){ float s=star(q.xz,0.150); float an=atan(q.x,q.z); float gu=line(r*52.0+0.9*cos(an*16.0),clamp(tone+0.05,0.0,0.90)); ink=gu; if(r>0.272) ink=line(an*22.0,clamp(tone,0.0,0.9)); if(abs(r-0.268)<0.006) ink=1.0; if(s<0.0) ink=line(q.x*60.0,clamp(tone*0.35,0.0,1.0)); if(abs(s)<0.006) ink=1.0; }
    else { ink=line(atan(q.x,q.z)*16.0,clamp(tone*0.95,0.0,0.92)); }
    base=mix(METAL*0.82,mix(METAL,vec3(1.0),0.15),tone);
  } else { // ground: only the shadow prints
    float s2=shadow(p+vec3(0,0.01,0),normalize(vec3(-0.35,1.0,0.15))); float dk=(1.0-min(sh,s2))*0.55+(1.0-o)*0.9; float fall=smoothstep(2.5,1.1,length(p.xz*vec2(0.86,1.15))); dk*=fall; ink=line(p.z*17.0*dens,1.0-clamp(dk*0.72,0.0,0.74)); if(dk<0.03) ink=0.0; alpha=ink; base=INK; 
  }
  // silhouette
  if(id<7.0){ float ed=dot(n,-rd); if(ed<0.16) ink=1.0; }
  vec3 c=mix(base,INK,ink); if(mode>0.5){ alpha=id<7.0?1.0:ink; }
  if(layer>0.5&&!front) return vec4(0.0);
  return vec4(c*alpha,alpha); }
void main(){ vec4 a=vec4(0.0); for(int i=0;i<4;i++) for(int j=0;j<4;j++){ vec2 f=gl_FragCoord.xy+off+(vec2(float(i),float(j))+0.5)/4.0-0.5; vec2 uv=(f*2.0-res)/res.y; a+=shade(uv*view.z); } gl_FragColor=a/16.0; }
