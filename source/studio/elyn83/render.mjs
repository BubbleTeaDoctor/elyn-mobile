import {makeMesh,stack,variants,stride,clamp,smooth,rest,attachments,drawOrder,project,weights} from './rig.mjs'
import {lipAtlas,mixContours} from './lips.mjs'
import {contactLine,jawSamples,originX,stepX} from './jaw.mjs'
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec4 skull;
layout(location=1) in vec4 angle;
layout(location=2) in vec4 features;
layout(location=3) in vec4 secondary;
layout(location=4) in vec4 jointData;
layout(location=5) in vec4 surface;
layout(location=6) in vec4 leftCorners;
layout(location=7) in vec4 rightCorners;
uniform vec4 pose,face,physical,view;
uniform vec4 mounts;
uniform mat4 optics;
out vec2 rest;
out vec2 canvasPoint;
out float lighting;
float socket(float a){
  float v=1.-clamp(a/.24,0.,1.);
  return a*(1.-v*v);
}
void main() {
  rest=skull.xy;
  float yaw=pose.x, pitch=pose.y, z=pose.z*angle.w;
  float up=.5*pitch*(1.+pitch), down=.5*pitch*(pitch-1.);
  vec2 q=rest+vec2(skull.z*yaw+skull.w*yaw*yaw*(1.46-.46*abs(yaw)),
    angle.x*up+angle.y*down+angle.z*yaw*yaw+secondary.w*yaw+features.x*face.x);
  float depth=1.;
  if(jointData.w==1.){
    vec4 projected=optics*vec4(jointData.xyz,1.);
    depth=projected.w;
    q=projected.xy/depth;
  }else if(jointData.w<-.5){
    q.x+=surface.x*pose.z+socket(pitch)*(socket(yaw)*surface.y-socket(-yaw)*surface.z);
  }else{
    if(surface.w>0.){
      vec4 v=optics*vec4(surface.xyz,1.);
      q+=surface.w*(v.xy/v.w-rest);
    }
    if(jointData.w==2.)q.x+=dot(jointData.xy,vec2(up,down));
    else q+=mounts.xy*jointData.x+mounts.zw*jointData.y;
    vec4 corners=.5*yaw*((yaw-1.)*leftCorners+(yaw+1.)*rightCorners);
    q+=up*corners.xy+down*corners.zw;
  }
  if(features.y!=0.) q.y-=10.*(features.y<0.?face.y:face.z);
  float bank=angle.w*yaw*pitch*.015;
  vec2 orbit=vec2(637.+96.*yaw,568.-42.*pitch-10.*pitch*pitch);
  q=orbit+mat2(cos(bank),sin(bank),-sin(bank),cos(bank))*(q-orbit);
  vec2 d=vec2(secondary.y,features.w), pivot=vec2(632.,665.);
  q=pivot+mat2(cos(z),sin(z),-sin(z),cos(z))*(q-pivot-d);
  float e=physical.w;
  q+=mat2(cos(e),sin(e),-sin(e),cos(e))*d;
  q+=vec2(physical.z*features.z,0.)+vec2(physical.y,-physical.x)*secondary.x;
  canvasPoint=q;
  lighting=1.+secondary.z*(.047*pitch-.08*yaw*clamp((rest.x-638.)/157.,-1.,1.));
  gl_Position=vec4((q-view.xy)*view.zw*depth,0.,depth);
}`
const fragment=`#version 300 es
precision highp float;
uniform sampler2D art0,art1,art2,art3,art4;
uniform vec4 pose;
uniform vec4 rect,eye,mouth,tint,skinRect,lipDetail;
uniform float jawLine[${jawSamples}];
uniform int mode;
in vec2 rest;
in vec2 canvasPoint;
in float lighting;
out vec4 color;
vec2 uv(vec2 p){return (p-rect.xy)/rect.zw;}
// The sockets behind the earlobes and the central backing are normally
// hidden. Continue the existing SAME-side locks in hair coordinates there.
// This pass is below skin, garments and pendants, never parented to a drop.
vec4 hairLining(vec4 base){
  float y=rest.y;
  bool right=rest.x>627.;
  float x=right?1254.-rest.x:rest.x;
  if(x<286.||x>595.||y<444.||y>985.)return base;
  // Continue the clipped tuft at the top edge of the ear socket. Its
  // silhouette must remain curved even against a light stage background.
  if(y<714.&&x<362.){
    // The two original flyaways were cut off where the painted ear
    // covered them. Taper the hooks into the backing when that ear moves.
    float tip=smoothstep(right?451.:433.,right?488.:472.,y)*(1.-smoothstep(490.,500.,y));
    base*=1.-tip*(1.-smoothstep(right?327.:318.,right?335.:328.,x));
    float t=clamp((y-456.)/206.,0.,1.);
    float edge=mix(right?332.:330.,right?324.:308.,t)+2.*sin(t*7.);
    float band=smoothstep(444.,489.,y)*(1.-smoothstep(634.,714.,y))
             *(1.-smoothstep(351.,362.,x));
    float dist=x-edge;
    float wisp=1.-smoothstep(.35,1.5,abs(dist+3.+4.*sin(5.5*t)));
    float cap=band*max(wisp*.68,smoothstep(-2.,2.,dist));
    float ax=365.+dist*.89+sin(t*8.)*2.;
    vec4 root=texture(art0,uv(vec2(right?1254.-ax:ax,674.+.69*(y-444.))));
    root.rgb*=.89+.14*wisp;
    base+=root*cap*(1.-base.a);
  }
  if(y<522.)return base;
  float cheek=smoothstep(531.,638.,y)*(1.-smoothstep(922.,978.,y));
  float inner=smoothstep(388.,449.,x)*(1.-smoothstep(557.,594.,x));
  float lobe=smoothstep(337.,375.,x)*(1.-smoothstep(655.,721.,y));
  float gap=smoothstep(right?337.:320.,right?343.:339.,x)*(1.-smoothstep(364.,388.,x))
      *smoothstep(522.,566.,y)*(1.-smoothstep(653.,703.,y));
  float band=max(gap,cheek*max(lobe,inner));
  if(band<=0.)return base;
  float sy=674.+.60*(y-555.);
  float sx=365.+.50*(x-319.)+.039*(y-700.);
  // Extend the bright outer locks under the moving ear, in the direction
  // of the strands. The central strip is in shadow farther behind the jaw.
  float streak=(1.-smoothstep(363.,425.,x))*(1.-smoothstep(666.,743.,y));
  // Never clamp a span of hair to one texture column. Its alpha variations
  // then become horizontal bars under the far ear during a downward turn.
  float outer=right?334.+.69*(x-331.)+.048*(y-606.)+2.*sin(y*.029):
                    370.+.61*(x-320.)+.042*(y-614.)+2.3*sin(y*.029);
  sx=mix(sx,outer,streak);
  sy=mix(sy,706.+.62*(y-581.),streak);
  vec4 hair=texture(art0,uv(vec2(right?1254.-sx:sx,sy)));
  float shade=.89-.13*(1.-smoothstep(648.,728.,y))-.16*smoothstep(435.,522.,x);
  vec4 lined=vec4(hair.rgb*mix(shade,.978,streak),hair.a);
  // Composite in premultiplied alpha. An almost transparent wisp must
  // never punch a hole in the solid occlusion underneath.
  float coverage=band*(1.-.12*base.a);
  return lined*coverage+base*(1.-lined.a*coverage);
}
// The long near-side hair crosses the ear root as the face turns. Reuse the
// continuous inner hair texture in the same moving mesh. Keep the fine
// strands separate from the opaque core and fade to tips at unequal lengths.
vec4 templeHair(){
  bool right=rest.x>627.;
  float x=right?1254.-rest.x:rest.x,y=rest.y;
  float turn=right?-pose.x:pose.x;
  if(turn<.1||x<401.||x>548.||y<490.||y>883.)return vec4(0.);
  float q=(y-556.)/269.;
  float center=437.+19.*q+30.*q*q+8.*sin(q*4.1)-5.*sin(q*7.);
  float d=x-center;
  float root=smoothstep(492.,573.,y);
  float taper=1.-smoothstep(581.,846.,y);
  float halfW=7.+14.*taper;
  float core=1.-smoothstep(halfW*.38,halfW+3.,abs(d));
  float fly=1.-smoothstep(.25,1.3,abs(d-18.-5.*sin(q*8.)));
  float strand=1.-smoothstep(.3,2.,abs(d+halfW+3.+3.*sin(q*6.)));
  float mask=max(core*.85*(1.-smoothstep(700.,823.,y)),max(.52*fly,.6*strand)*(1.-smoothstep(762.,864.,y)));
  float sx=408.+d*1.21-4.*sin(q*4.5);
  vec4 sampleLock=texture(art0,uv(vec2(right?1254.-sx:sx,667.+(y-495.)*.74)));
  sampleLock.rgb*=.96+.19*fly+.16*strand;
  return sampleLock*(root*mask*smoothstep(.1,.96,turn));
}
vec4 collar(vec4 c){
  float dx=abs(rest.x-628.);
  float edge=dx<32.?911.-dx:(dx<80.?880.-(dx-32.)*.37:862.-(dx-80.)*.62);
  if(dx<117.&&rest.y<edge+18.){
    float skin=smoothstep(.31,.50,c.r/max(.01,c.a))*smoothstep(.24,.39,c.g/max(.01,c.a));
    float fade=1.-smoothstep(0.,dx<36.?15.:9.,rest.y-edge);
    c*=1.-skin*fade*(1.-smoothstep(104.,117.,dx));
  }
  return c;
}
// Trim the old hair fragments below each helix. Continue only the last
// few pixels of lobe skin around the actual piercing, with a soft return
// into the root. The two original helix slopes are slightly asymmetric.
vec4 pinna(){
  bool left=rest.x<627.;
  float x=left?rest.x:1254.-rest.x;
  float y=rest.y;
  float rim=left?562.+1.06*(x-324.):549.+1.19*(x-324.);
  float d=x-(left?413.:416.);
  float lobe=644.5-.018*d*d;
  float inner=625.+19.5*exp(-pow(abs(d/23.),2.));
  float edge=mix(rim,mix(lobe,inner,smoothstep(-4.,12.,d)),smoothstep(383.,401.,x));
  float base=smoothstep(386.,404.,x)*(1.-smoothstep(435.,446.,x));
  float sy=y-max(0.,y-629.)*base*.63;
  vec4 c=texture(art0,uv(vec2(rest.x,sy)));
  // Skin continues from the tragus into the temple under the face.
  // Sample the uninterrupted skin just inside the original crop. Keep the
  // fold and the piercing outside the return. No backing hair is required.
  float join=smoothstep(427.,441.,x)*smoothstep(492.,513.,y);
  if(join>0.){
    float across=smoothstep(433.,481.,x);
    // Use a patch on the corresponding cheek at native scale. Stretching
    // the outermost texels here turns tiny hair shadows into horizontal bands.
    vec2 p=vec2(left?x+48.:1254.-x-48.,y+36.);
    vec4 skin=texture(art1,(p-skinRect.xy)/skinRect.zw);
    skin.rgb*=mix(left?.854:.90,left?.962:.97,across);
    skin.rgb*=1.-.084*exp(-pow(abs((x-443.+(y-580.)*.11)/10.),2.));
    c=mix(c,skin,join);
  }
  // The atlas carries short pieces of the stationary hair just outside
  // the helix. In profile those pieces rotate with the ear and stand out
  // against the stage. Follow the painted upper lip up to the hairline.
  float u=min(x-300.,96.);
  float top=(left?484.:480.2)+u*(.348+.00133*u)-24.*smoothstep(391.,429.,x);
  float trim=smoothstep(282.,299.,x)*(1.-smoothstep(415.,433.,x));
  float softness=1.15+6.*smoothstep(367.,410.,x);
  c*=1.-trim*(1.-smoothstep(top-softness,top+softness,y));
  // Feather the vertical texture cut below the left temple where the
  // swept back hair meets the ear. Stop outside the cheek attachment.
  if(left)c*=1.-.81*(1.-smoothstep(5.,15.,abs(x-405.)))*(1.-smoothstep(514.,560.,y));
  float fade=left?smoothstep(282.,301.,x)*smoothstep(506.,529.,y):
                  smoothstep(310.,331.,x)*smoothstep(526.,551.,y);
  c*=1.-fade*smoothstep(edge-1.35,edge+1.1,y);
  c.rgb*=1.-.13*fade*smoothstep(edge-7.,edge,y);
  return c;
}
// The source arms have breaks where the original hair crossed them. Build
// the slim continuous metal edge on the two existing spectacle planes.
// Taper into the hair above the ear and retain the painted hinge.
vec4 temple(vec4 raw){
  bool left=rest.x<627.;
  float t=left?(rest.x-378.)/70.:(880.-rest.x)/52.;
  float center=left?517.+56.*t:510.+60.*t;
  float v=rest.y-center;
  // Filter at the displayed pixel size. A temple seen nearly edge-on
  // should converge into its hinge, without a bright alias along the ear.
  float edge=(left?2.6:3.15)*(.83+.17*t);
  float pixel=clamp(.56*fwidth(v),.74,9.);
  float a=smoothstep(.03,.43,t)*(1.-smoothstep(edge-pixel,edge+pixel,abs(v)));
  float farSide=smoothstep(.33,.98,left?-pose.x:pose.x);
  a*=1.-farSide*(1.-smoothstep(.69,.96,t));
  a*=min(1.,edge/pixel);
  float glint=exp(-pow(abs(v+.27*edge)/max(1.,.64*pixel),2.));
  vec3 copper=mix(vec3(.225,.157,.125),vec3(.70,.558,.38),glint);
  vec4 rod=vec4(copper,1.)*(a*.93);
  float hinge=smoothstep(.73,.93,t);
  return mix(rod,raw+rod*(1.-raw.a),hinge);
}
// At oblique angles the tip occludes the opening on the far side.
// Reuse the adjacent alar skin from the same face. Do this on both
// overlapping layers so the original shadow cannot leak through the edge.
vec4 nasalOcclusion(vec4 c){
  if(rest.y<668.||rest.y>701.||rest.x<597.||rest.x>681.)return c;
  float lower=smoothstep(.05,1.,-pose.y);
  float farSide=smoothstep(.24,1.,abs(pose.x))*(1.-.28*max(0.,pose.y));
  float farX=pose.x<0.?622.:656.;
  float cover=farSide*(1.-smoothstep(6.,23.,abs(rest.x-farX)));
  cover=max(cover,.57*lower*(1.-smoothstep(22.,40.,abs(rest.x-639.))));
  cover*=smoothstep(670.,680.,rest.y)*(1.-smoothstep(685.,699.,rest.y));
  if(cover<=0.)return c;
  vec2 p=vec2(rest.x,673.+.27*(rest.y-682.));
  vec4 skin=texture(art1,(p-skinRect.xy)/skinRect.zw);
  c.rgb=mix(c.rgb,skin.rgb*c.a,cover);
  return c;
}
float gate(float delta,float inside,float outside){return 1.-smoothstep(inside,outside,abs(delta));}
uniform vec2 atlas[60];
vec2 contour(int model,float u){
  float x=clamp(u*8.,0.,8.);
  int j=min(7,int(x));
  float f=x-float(j);
  int base=model*10+1;
  vec2 a=atlas[base+max(0,j-1)],b=atlas[base+j];
  vec2 c=atlas[base+j+1],d=atlas[base+min(8,j+2)];
  vec2 pair=b+.5*f*(c-a+f*(2.*a-5.*b+4.*c-d+f*(3.*(b-c)+d-a)));
  pair.y=max(pair.y,pair.x+.75);
  return pair;
}
vec2 lips(int form,float u,vec2 target){
  vec2 span=atlas[10*form];
  vec2 change=contour(form,u)-target;
  float t=clamp((rest.y-target.x)/(target.y-target.x),0.,1.);
  float dy=rest.y+mix(change.x,change.y,t);
  // Contact/pressure and pucker affect the painted lip thickness outside
  // the oral aperture while preserving the original texture and highlights.
  float outer=rest.y<target.x?rest.y-target.x:max(0.,rest.y-target.y);
  float thickness=1.+.35*lipDetail.x-.24*lipDetail.y;
  float taper=1.-smoothstep(8.,24.,abs(outer));
  dy+=outer*(thickness-1.)*taper*sin(3.14159*clamp(u,0.,1.));
  return uv(vec2(mix(span.x,span.y,u),dy));
}
vec4 paintMouth(){
  vec2 span=atlas[50];
  float u=(rest.x-span.x)/(span.y-span.x);
  vec2 target=contour(5,u);
  vec4 outColor=texture(art0,lips(0,u,target))*max(0.,1.-dot(mouth,vec4(1.)));
  if(mouth.x>0.)outColor+=texture(art1,lips(1,u,target))*mouth.x;
  if(mouth.y>0.)outColor+=texture(art2,lips(2,u,target))*mouth.y;
  if(mouth.z>0.)outColor+=texture(art3,lips(3,u,target))*mouth.z;
  if(mouth.w>0.)outColor+=texture(art4,lips(4,u,target))*mouth.w;
  return outColor;
}
vec4 openEye(vec2 p){
  return mix(texture(art0,uv(p)),texture(art2,uv(p)),eye.w);
}
vec4 whiteBand(vec2 p,float direction){
  vec2 d=vec2(1.35*direction,2.1);
  return openEye(p)*.44+(openEye(p+d)+openEye(p+vec2(d.x,-d.y)))*.28;
}
// Clip a moving copy of the painted iris behind the original eyelid.
// Where it uncovers the old iris, sample the sclera immediately to either
// side at the same height. Neither the lash line nor the corners travel.
vec4 trackedIris(vec2 pt,float top,float bottom,float closed){
  vec4 base=openEye(pt);
  vec2 centre=mode==1?vec2(541.25,550.8):vec2(730.,550.5);
  vec2 radius=mode==1?vec2(20.5,20.8):vec2(20.,20.);
  vec2 offset=pt-centre;
  vec2 travel=vec2(17.5,-8.0)*eye.xy*(1.-smoothstep(.12,.78,closed));
  float upper=top+.2-2.5*eye.w;
  float aperture=smoothstep(upper,upper+3.,pt.y)*(1.-smoothstep(bottom-2.,bottom+1.8,pt.y));
  if(aperture<=0.||abs(offset.x)>36.||dot(travel,travel)<.00001)return base;
  // The upper part of the iris recedes as it turns towards the lid.
  // The glint has a shorter path than the lower rim on an upward glance.
  float arc=travel.y<0.?mix(.39,1.,smoothstep(-2.,16.,offset.y)):1.;
  vec2 src=(offset-travel*vec2(1.,arc))/(1.-vec2(.055,.022)*eye.xy*eye.xy);
  float old=1.-smoothstep(1.,1.12,length(offset/radius));
  float moved=1.-smoothstep(.945,1.035,length(src/radius));
  float rim=radius.x*sqrt(max(0.,1.-pow(max(0.,offset.y/radius.y),2.)))+3.6;
  vec4 sclera=mix(whiteBand(vec2(centre.x-rim,pt.y),-1.),whiteBand(vec2(centre.x+rim,pt.y),1.),
                  smoothstep(-12.,12.,offset.x));
  vec2 p=centre+src;
  float shade=1.-smoothstep(546.,549.,p.y+2.*eye.w);
  p.y=max(548.-2.*eye.w,p.y);
  vec4 iris=openEye(p);
  if(shade>0.)iris=mix(iris,(openEye(p-vec2(2.5,0.))+openEye(p+vec2(2.5,0.)))*.5,shade*.62);
  vec4 result=mix(mix(base,sclera,old),iris,moved);
  return mix(base,result,aperture*smoothstep(0.,1.35,length(travel)));
}
vec4 paintEye(){
  float xc=mode==1?540.:729.;
  float diff=rest.x-xc;
  float shape=gate(diff,16.,65.);
  float closed=eye.z;
  float slant=(mode==1?.095:-.095)*diff;
  float top=545.+slant+.0035*diff*diff;
  float bottom=max(top+1.,573.-.005*diff*diff+slant*.46);
  float lid=mix(top,bottom,closed*shape);
  vec2 pt=rest;
  // Keep the upper eyelid edge aligned during closure without scaling
  // the whole eye socket or squeezing highlights into a horizontal strip.
  // Inverse slope stays positive on both sides of the moving lash line.
  float sweep=rest.y<lid?clamp((rest.y-top+19.)/(lid-top+19.),0.,1.):
    clamp((bottom+3.-rest.y)/(bottom+3.-lid),0.,1.);
  pt.y-=(lid-top)*sweep;
  vec4 opened;
  if(pose.w>0.)opened=trackedIris(pt,top,bottom,closed);
  else{
   float pupil=gate(diff,17.,43.)*gate(pt.y-556.,7.,17.);
   pt+=vec2(-11.*eye.x,6.5*eye.y)*pupil*(1.-closed);
   opened=openEye(pt);
  }
  vec2 blink=rest;
  float follow=rest.y<lid?clamp((rest.y-top+24.)/(lid-top+24.),0.,1.):
    clamp((bottom+18.-rest.y)/(bottom+18.-lid),0.,1.);
  blink.y+=(1.-closed)*(bottom-top)*shape*follow;
  float mixLid=smoothstep(.18,.72,closed);
  float covered=smoothstep(.025,.32,closed)*(1.-smoothstep(lid-5.,lid+2.,rest.y))*shape;
  return mix(opened,texture(art1,uv(blink)),max(mixLid,covered));
}
// The face and eye textures still contain fragments of the original
// painted eyebrows. Retouch these two narrow curves at draw time using
// adjacent skin, without changing any source artwork or the moving brows.
float browCentre(vec2 p){
 bool right=p.x>627.;
 float x=right?1254.-p.x:p.x;
 return right?511.+.23*(x-518.):512.+.24*(x-525.);
}
float browResidue(vec2 p){
 bool right=p.x>627.;
 float x=right?1254.-p.x:p.x;
 float span=smoothstep(488.,513.,x)*(1.-smoothstep(604.,619.,x));
 float centre=browCentre(p);
 return span*(1.-smoothstep(9.,18.,abs(p.y-centre)));
}
vec4 cleanBrowBed(vec4 c){
 float amount=browResidue(rest);
 if(amount<.001)return c;
 float centre=browCentre(rest);
 float t=clamp((rest.y-centre+23.)/46.,0.,1.);
 vec4 above=texture(art0,uv(vec2(rest.x,centre-23.)));
 vec4 below=texture(art0,uv(vec2(rest.x,centre+23.)));
 vec3 skin=mix(above.rgb,below.rgb,t);
 c.rgb=mix(c.rgb,skin,amount);
 return c;
}
void main(){
  if(mode==4){color=tint;return;}
  if(mode==7){color=templeHair();return;}
  vec4 c;
  if(mode==3)c=paintMouth();
  else if(mode==1||mode==2)c=paintEye();
  else if(mode==11)c=pinna();
  else c=texture(art0,uv(rest));
  if(mode==10)c=cleanBrowBed(c);
  // The eye cutouts overlap precisely the old eyebrow curve. Fade only
  // that strip into the cleaned face beneath it, not the eyelid or lashes.
  if(mode==1||mode==2)c*=1.-browResidue(rest);
  if((mode==6||mode==13)&&rest.x<332.&&rest.y>485.&&rest.y<610.){
    // The original ear cut leaves a few disconnected pixels and two
    // blunt fibre ends. Keep the continuous strand below the cutout.
    float t=smoothstep(489.,516.,rest.y)*(1.-smoothstep(594.,609.,rest.y));
    c*=1.-t*(1.-smoothstep(291.,299.,rest.x));
    float end=555.+5.*sin(rest.x*1.24)+.62*(rest.x-302.);
    float lock=smoothstep(294.,299.,rest.x)*(1.-smoothstep(317.,331.,rest.x));
    c*=1.-t*lock*(1.-smoothstep(end-4.,end+25.,rest.y));
  }
  if(mode==6)c=hairLining(c);
  if(mode==10||mode==14)c=nasalOcclusion(c);
  if(mode==12)c=temple(c);
  if(mode==13||mode==9||mode==15){
    // Feather the cutout in the loose side hair where the helix used to
    // overlap it at rest. A separate pass underneath keeps the fine ends.
    bool right=rest.x>627.;
    float x=right?1254.-rest.x:rest.x;
    float dist=rest.y-(right?549.+1.19*(x-324.):562.+1.06*(x-324.));
    float strand=.65+.35*sin(.84*x+.21*rest.y+sin(.22*x));
    float root=smoothstep(310.,333.,x)*(1.-smoothstep(385.,424.,x))*smoothstep(541.,576.,rest.y);
    c*=1.-root*(1.-smoothstep(4.,58.+26.*strand,dist))*smoothstep(.22,.8,c.a);
  }
  if(mode==8)c=collar(c);
  if(mode==9||mode==15){
    float x=min(rest.x,1254.-rest.x);
    float loose=smoothstep(583.,632.,rest.y)*(1.-smoothstep(702.,765.,rest.y))*smoothstep(441.,463.,x);
    c*=1.-.80*loose;
    // Fade the two square cut ends of the temple wisps into the new lock.
    float endMask=gate(x-426.,9.,17.)*smoothstep(565.,604.,rest.y)*(1.-smoothstep(611.,636.,rest.y));
    c*=1.-endMask;
    // Split premultiplied coverage around the right temple. The two
    // passes reconstruct the same painted lock when the arm is hidden.
    // Pale individual strands stay in front as the dark mass moves behind.
    if(mode==15||(rest.x>741.&&pose.x<-.12)){
      float strand=smoothstep(.68,.812,c.g/max(.001,c.a));
      float region=gate(rest.x-835.,55.,94.)*gate(rest.y-533.,56.,91.);
      float behind=.86*(1.-strand)*region*smoothstep(.12,.92,-pose.x);
      float front=1.-behind;
      c*=mode==15?behind/max(.00001,1.-c.a*front):front;
    }
  }
  if(mode==10){
    // Smooth only the side edges where the old ear cutout met the cheek.
    float dist=min(rest.x-438.,820.-rest.x);
    float dy=rest.y-600.;
    float edge=mix(.30,.245,step(627.,rest.x))*dy+.00053*dy*dy;
    float gateY=smoothstep(590.,622.,rest.y)*(1.-smoothstep(688.,733.,rest.y));
    c*=1.-gateY*(1.-smoothstep(-1.7,1.9,dist-edge));
  }
  c.rgb*=lighting;
  if(mode==5){
    float column=clamp((canvasPoint.x-${originX}.)/${stepX}.,0.,${jawSamples-1}.);
    int j=min(int(column),${jawSamples-2});
    float contour=mix(jawLine[j],jawLine[j+1],column-float(j));
    float separation=max(0.,canvasPoint.y-contour);
    c.rgb*=1.-.235*exp(-separation/32.)-.055*exp(-separation/6.);
  }
  color=c;
}`
export function mouthWeights(p){
 const open=clamp(p.open), r=clamp(p.round), s=clamp(p.smile)*(1-smooth(.0,.45,open))*(1-r)
 const mid=clamp(open/.36),full=clamp((open-.36)/.64)
 return [(mid-full)*(1-r-s),full*(1-r-s),r,s]
}
function compile(g,type,source){
 const s=g.createShader(type)
 g.shaderSource(s,source);g.compileShader(s)
 if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw new Error(g.getShaderInfoLog(s))
 return s
}
function geometry(g,name,rect){
 const {data,indices,lines,nx,ny,ranges}=makeMesh(name,rect)
 const vao=g.createVertexArray()
 g.bindVertexArray(vao)
 g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer())
 g.bufferData(g.ARRAY_BUFFER,data,g.STATIC_DRAW)
 for(let i=0;i<stride/4;i++){
  g.enableVertexAttribArray(i)
  g.vertexAttribPointer(i,4,g.FLOAT,false,4*stride,i*16)
 }
 g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,g.createBuffer())
 const joined=new Uint16Array(indices.length+lines.length)
 joined.set(indices,0);joined.set(lines,indices.length)
 g.bufferData(g.ELEMENT_ARRAY_BUFFER,joined,g.STATIC_DRAW)
 g.bindVertexArray(null)
 const [x,y,r,b]=rect
 return {vao,name,count:indices.length,wireCount:lines.length,rect:[x,y,r-x,b-y],size:(nx+1)*(ny+1),ranges}
}
// GPU texture window only. Every source PNG is the original full-canvas RGBA file.
async function upload(g,url,[x,y,w,h]){
 const image=new Image()
 image.src=url
 await image.decode()
 if(image.naturalWidth!==1254||image.naturalHeight!==1254)throw Error('图层画布尺寸不符')
 const texture=g.createTexture()
 g.bindTexture(g.TEXTURE_2D,texture)
 g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
 g.pixelStorei(g.UNPACK_SKIP_PIXELS,x)
 g.pixelStorei(g.UNPACK_SKIP_ROWS,y)
 g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,image)
 g.pixelStorei(g.UNPACK_SKIP_PIXELS,0);g.pixelStorei(g.UNPACK_SKIP_ROWS,0)
 const error=g.getError()
 if(error)throw Error('纹理上传失败 '+error)
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR)
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR)
 g.generateMipmap(g.TEXTURE_2D)
 return texture
}
export async function init(canvas,manifest,progress){
 const g=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false})
 if(!g)throw Error('需要 WebGL 2，请在开启硬件加速的 Edge 或 Chrome 中运行。')
 const program=g.createProgram()
 g.attachShader(program,compile(g,g.VERTEX_SHADER,vertex))
 g.attachShader(program,compile(g,g.FRAGMENT_SHADER,fragment))
 g.linkProgram(program)
 if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(program))
 g.useProgram(program)
 const U=Object.fromEntries('pose face physical view mode rect skinRect eye mouth tint optics mounts lipDetail'.split(' ').map(n=>[n,g.getUniformLocation(program,n)]))
 U.atlas=g.getUniformLocation(program,'atlas[0]')
 const lipMap=lipAtlas()
 U.jawLine=g.getUniformLocation(program,'jawLine[0]')
 const jaw=new Float32Array(jawSamples)
 for(let i=0;i<5;i++)g.uniform1i(g.getUniformLocation(program,'art'+i),i)
 const parts=[]
 for(const name of stack){
  const part=geometry(g,name,manifest.rects[name])
  const ids=variants[name]||[name]
  part.images=await Promise.all(ids.map(async id=>{
    try{return await upload(g,manifest.sources?.[id]||'parts/'+id+'.png',part.rect)}
    catch(e){throw Error(id+' 载入失败。'+e.message)}
  }))
  parts.push(part);progress?.(parts.length,stack.length)
 }
 const skin=parts.find(p=>p.name==='face')
 g.uniform4fv(U.skinRect,skin.rect)
 const passes=drawOrder.map(key=>{
  const [id,section]=key.split(':')
  const part=parts.find(p=>p.name===id)
  const range=id==='glasses'?part.ranges[section]:{offset:0,count:part.count}
  return {part,section,...range}
 })
 g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA)
 g.clearColor(0,0,0,0)
 const bind=(i,t)=>{g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t)}
 // Samplers must be complete even when a branch is inactive.
 for(let i=0;i<5;i++)bind(i,parts[0].images[0])
 function draw(p,settings){
  const w=canvas.width,h=canvas.height
  g.viewport(0,0,w,h)
  g.clear(g.COLOR_BUFFER_BIT)
  const scale=Math.min(w/1100,h/1254)*settings.zoom
  const centerY=Math.min(1254-h/(2*scale),627-40*clamp((settings.zoom-1)/.49))
  g.uniform4f(U.view,627,centerY,2*scale/w,-2*scale/h)
  g.uniform4f(U.pose,p.yaw,p.pitch,p.tilt*Math.PI/180,settings.trackedEyes?1:0)
  g.uniform4f(U.face,p.open,p.browL,p.browR,0)
  g.uniform4f(U.physical,p.breath,p.body,p.sway,p.pendulum)
  const model=attachments(p)
  g.uniformMatrix4fv(U.optics,false,model.matrix)
  g.uniform4fv(U.mounts,model.mounts)
  const blend=mouthWeights(p)
  g.uniform4fv(U.mouth,blend)
  const hasDetail=['lipWidth','cornerL','cornerR','lipX','purse','lipPress','lipUpper','lipLower'].some(k=>Math.abs(p[k]??0)>.001)
  const detail=settings.trackedEyes||hasDetail?p:null
  g.uniform4f(U.lipDetail,detail?.lipPress??0,detail?.purse??0,detail?.lipUpper??0,detail?.lipLower??0)
  g.uniform2fv(U.atlas,mixContours(lipMap,blend,settings.trackedEyes?clamp(p.smile)*(1-clamp(p.round)):0,detail))
  g.uniform1fv(U.jawLine,contactLine(p,model,jaw))
  for(const {part,section,offset,count} of passes){
   const n=part.name
   if(settings.hidden.includes(n)||model.visible[section]===false)continue
   if(section==='liner'&&(Math.abs(p.yaw)<=.10||settings.hidden.includes(p.yaw>0?'side_l':'side_r')))continue
   if(section==='under'&&p.yaw>=-.12)continue
   const mode=section==='under'?15:section==='liner'?7:n==='eye_l'?1:n==='eye_r'?2:n==='mouth'?3:
     n==='neck'&&!settings.hidden.includes('face')?5:n==='back_hair'?6:
     n==='body'&&!settings.hidden.includes('neck')?8:n.startsWith('bang_')?9:
     n==='face'?10:n==='nose'?14:n.startsWith('ear_')?11:n==='glasses'&&section!=='front'?12:n.startsWith('side_')?13:0
   g.uniform1i(U.mode,mode)
   if(mode===1||mode===2)g.uniform4f(U.eye,p.lookX,p.lookY,mode===1?p.shutL:p.shutR,p.wide)
   g.uniform4fv(U.rect,part.rect)
   part.images.forEach((img,i)=>bind(i,img))
    if(mode===11||mode===10||mode===14)bind(1,skin.images[0])
   g.bindVertexArray(part.vao)
   g.drawElements(g.TRIANGLES,count,g.UNSIGNED_SHORT,offset*2)
  }
  if(settings.mesh){
   g.uniform1i(U.mode,4)
   g.uniform4f(U.tint,.108,.151,.146,.17)
   for(const part of parts){
    if(settings.hidden.includes(part.name)||!['face','eye_l','eye_r','mouth','pendant_l','pendant_r','neck','ear_l','ear_r','nose','glasses'].includes(part.name))continue
    g.bindVertexArray(part.vao)
    g.drawElements(g.LINES,part.wireCount,g.UNSIGNED_SHORT,part.count*2)
   }
  }
  g.bindVertexArray(null)
 }
 function testJoins(){
  const w=canvas.width,h=canvas.height,scale=Math.min(w/1100,h/1254)
  const cx=w/2,cy=Math.max(h/2,h-627*scale)
  const hidden=stack.filter(k=>!['face','neck','body'].includes(k))
  const faceOnly=stack.filter(k=>k!=='face')
  const rim=[515,520,530,550,575,600,628,655,680,705,725,735,741].map(x=>weights('neck',x,678))
  let cases=0,total=0,gaps=0,lowest=255,probes=0,exposed=0,minCover=255,worst
  for(const yaw of [-1,0,1])for(const pitch of [-1,0,1])for(const tilt of [-10,0,10]){
   const p={...rest,yaw,pitch,tilt}
   draw(p,{zoom:1,hidden})
   const sw=Math.max(1,Math.floor(86*scale)),sh=Math.max(1,Math.floor(244*scale))
   const bytes=new Uint8Array(sw*sh*4)
   g.readPixels(Math.round(cx-sw/2),Math.round(h-cy-297*scale),sw,sh,g.RGBA,g.UNSIGNED_BYTE,bytes)
   for(let i=3;i<bytes.length;i+=4){
     if(bytes[i]<lowest){
       lowest=bytes[i]
       worst={yaw,pitch,tilt,x:Math.round(cx-sw/2)+(i>>2)%sw,y:Math.round(cy+297*scale)-1-Math.floor((i>>2)/sw)}
     }
     total++
     if(bytes[i]<128)gaps++
   }
   // A filled central neck does not detect a visible straight top edge.
   // With even the neck and hair hidden, its upper rim must be inside the
   // opaque *face* in the actual framebuffer, including both extreme rolls.
   draw(p,{zoom:1,hidden:faceOnly})
   const points=rim.map(w=>{
    const [x,y]=project(w,p)
    return [Math.floor(cx+(x-627)*scale),Math.floor(h-cy-(y-627)*scale)]
   })
   const xs=points.map(v=>v[0]),ys=points.map(v=>v[1])
   const l=Math.min(...xs),b=Math.min(...ys),rw=Math.max(...xs)-l+1,rh=Math.max(...ys)-b+1
   const coverage=new Uint8Array(rw*rh*4)
   g.readPixels(l,b,rw,rh,g.RGBA,g.UNSIGNED_BYTE,coverage)
   for(const [x,y] of points){
    const a=coverage[4*((y-b)*rw+x-l)+3]
    probes++;minCover=Math.min(a,minCover)
    if(a<245)exposed++
   }
   cases++
   if(g.getError())throw Error('检查头颈衔接时出错')
  }
  return {cases,total,gaps,lowest,probes,exposed,minCover,worst}
 }
 return {draw,testJoins,vertices:parts.reduce((t,p)=>t+p.size,0),status:()=>g.getError()}
}
