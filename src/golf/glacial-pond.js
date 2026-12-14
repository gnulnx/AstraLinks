import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { addMesh } from './geometry.js'
import { grain } from './cove-water.js'

// One planar reflection catches the flag, canopy and waterfall together.
// The surrounding survey rises through the plane at the pond boundary.
export function glacialPond(world, clock) {
  const mirror = new Reflector(new T.PlaneGeometry(195, 203), {
    textureWidth: 768,
    textureHeight: 480,
    multisample: 0,
    shader: {
      uniforms: Reflector.ReflectorShader.uniforms,
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec2 q;
        void main(){
          vUv=textureMatrix*vec4(position,1.);
          q=(modelMatrix*vec4(position,1.)).xz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:
        grain +
        `
        varying vec4 vUv;
        varying vec2 q;
        uniform float t;
        uniform sampler2D tDiffuse;
        void main(){
          float d=distance(q,vec2(54.,-146.));
          float ring=sin(d*3.-t*5.)*exp(-.065*d);
          float wind=noise(q*vec2(.53,3.)+vec2(.1,t*.55))-.5;
          vec2 uv=vUv.xy/vUv.w+vec2(.001,.004)*(wind+.84*ring);
          vec3 color=texture2D(tDiffuse,uv).rgb;
          color=mix(color,vec3(.1,.33,.36),.18)+vec3(.14,.1,.08);
          color+=.076*wind+.19*ring;
          color=mix(color,vec3(.85,.92,.88),1.-smoothstep(3.,9.,d+wind*4.));
          gl_FragColor=vec4(color,1.);
        }`,
    },
  })
  mirror.material.uniforms.t = clock
  mirror.rotation.x = -Math.PI / 2
  mirror.position.set(0, 0.11, -114)
  world.add(mirror)
  const cascade = new T.ShaderMaterial({
    uniforms: { t: clock },
    side: T.DoubleSide,
    transparent: true,
    vertexShader: `
      varying vec2 v;
      void main(){
        v=uv;
        vec3 p=position;
        p.z+=7.*sqrt(1.-uv.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      grain +
      `
      varying vec2 v;
      uniform float t;
      void main(){
        float streak=noise(vec2(v.x*35.,v.y*4.+t*3.));
        float lace=noise(vec2(v.x*76.,v.y*16.+t*6.));
        vec3 c=mix(vec3(.35,.61,.66),vec3(1.),streak+.4*lace);
        gl_FragColor=vec4(c,.32+.73*streak);
      }`,
  })
  const falls = addMesh(world, new T.PlaneGeometry(11, 24, 1, 28), cascade, 58, 12, -146)
  falls.rotation.y = -1.24
  return () => mirror.getRenderTarget().dispose()
}
