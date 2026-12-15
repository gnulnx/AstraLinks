import { duskHorizon } from './dusk.js'
import * as T from 'three'

// A signed run-up would require a beach profile. Here the swell hits sheer
// faces. Store the distance to each rock toe so foam can flood around skerries
// and split into ribbons as the water draws back.
export function surfChart() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.setTransform(1.5, 0, 0, 1.5, 240, 924)
  ctx.globalCompositeOperation = 'lighten'
  const brush = document.createElement('canvas')
  brush.width = brush.height = 128
  const paint = brush.getContext('2d')
  const g = paint.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, '#fff')
  g.addColorStop(1, '#000')
  paint.fillStyle = g
  paint.fillRect(0, 0, 128, 128)
  return {
    mark(x, z, radius = 0) {
      const size = 16 + radius
      ctx.drawImage(brush, x - size, z - size, size * 2, size * 2)
    },
    texture: new T.CanvasTexture(canvas),
  }
}

export const grain = `
  float hash(vec2 v) {
    vec3 p = fract(v.xyx * vec3(.1031,.11369,.13787));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec2 v) {
    vec2 i=floor(v), f=fract(v);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  vec3 haze(vec3 color, float d) {
    #ifdef DUSK
      return mix(color, vec3(.76,.54,.57), smoothstep(70.,720.,d)*.81);
    #else
      return mix(color, vec3(.66,.78,.80), smoothstep(30.,600.,d)*.88);
    #endif
  }
`

const swell = `
  uniform float t, storm, gold, surf;
  uniform vec2 impact;
  // The leading face steepens as the packet shoals in the slot.
  float packet(vec2 q) {
    vec2 r=q-impact;
    float age=mod(t+2.,9.)-4.;
    float front=(r.x+age*13.+.012*r.y*r.y+.65*sin(r.y*.8+t));
    return exp(-.004*r.y*r.y-front*front*(front<0.?.13:.026))
      *smoothstep(-3.,-1.,age)*(1.-smoothstep(0.,.52,age));
  }
  float phase(vec2 q) { return q.x*.24 + q.y*.075 + 1.21*t + .72*sin(.135*q.y + .42*t); }
`
// Use the same travelling crests for both the surveyed coast and the
// editor's strips. Ponds have a separate still-water material.
export function oceanMaterial(chart, clock, plan, sunOffset = { value: new T.Vector2(0.24, 0.057) }) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      t: clock,
      sunOffset,
      chart: { value: chart.texture },
      storm: { value: plan?.storm ?? 0 },
      gold: { value: plan?.gold ?? 0 },
      surf: { value: plan?.surf ?? 1 },
      impact: { value: new T.Vector2(...(plan?.impact ?? [5000, 5000])) },
    },
    vertexShader:
      swell +
      `
      varying vec3 p;
      void main(){
        p = position;
        float radialFade=1.-smoothstep(310.,355.,length(p.xz-vec2(0,-268)));
        // M4: Fade wave & packet displacement to 0 before the +/-250 x [-626,90] skirt seam
        // so near strips and distant horizon skirt meet with zero vertical discontinuity.
        float seamFade=(1.-smoothstep(205.,246.,abs(p.x)))*(1.-smoothstep(315.,354.,abs(p.z+268.)));
        float fade=radialFade*seamFade;
        float a=phase(p.xz);
        float shape=sin(a)-.19*cos(2.*a);
        float scale=fade*surf*(1.+storm*.54);
        float wave=packet(p.xz)*seamFade;
        p.y += scale*(.56*shape+.18*sin(p.x*.57+p.z*.41+1.73*t)+.10*sin(p.z*.91-t))+wave*4.8;
        p.x+=scale*.46*cos(a)-wave*.82;
        gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader:
      grain +
      duskHorizon +
      swell +
      `
      varying vec3 p;
      uniform sampler2D chart;
      void main() {
        vec2 q=p.xz;
        float d=length(cameraPosition-p);
        vec2 uv=(vec2(160,616)+q)*1.5/1024.;
        float edge=16.*(1.-texture2D(chart, vec2(uv.x,1.-uv.y)).r);
        float ph=phase(q);
        float wash=sin(ph-.28);
        vec2 flow=q+vec2(t*.67 - 2.9*cos(ph),.5*sin(.7*t+q.x*.11));
        float curl=noise(flow*.29)+.42*noise(flow*.65);
        float lacing=noise(flow*.88+curl*2.4)+.44*noise(flow*2.35+curl*2.);
        float breaker=sin(ph+.9*curl+.34*sin(q.y*.8-1.7*t));
        float ripples=noise(q*vec2(.32,1.5)+.9*curl+vec2(t,.3*t));
        float flecks=noise(q*vec2(1.34,4.3)+vec2(.55*t,.92*t)+ripples*1.24);
        ripples+=.46*(flecks-.5);
        float near=1.-smoothstep(1.,16.,edge);
        float surge=3.6 + surf*(2.6*wash+1.1*sin(ph*.49)) + 2.*(curl-.55);
        float froth=surge-edge + 3.9*(lacing-.74);
        float foam=smoothstep(-.47,.47,froth+flecks*.74-.39);
        foam=max(foam,(1.-smoothstep(.1,.59,abs(froth+1.7)))*.68);
        float crest=smoothstep(1.38,1.62,breaker+.53*ripples+.22*curl);
        float crash=packet(q);
        float age=mod(t+2.,9.)-4.;
        float ring=length((q-impact)*vec2(.74,1.));
        float washout=(1.-smoothstep(0.,3.8,age))*step(0.,age)*(1.-smoothstep(2.,9.,abs(ring-age*7.+curl*3.)));
        foam=max(foam,max(washout,smoothstep(.49,.99,crash+.25*lacing)));
        float shade=.45+.26*breaker+.34*(ripples-.5)+.24*(curl-.7);
        vec3 col=mix(vec3(.035,.20,.305),vec3(.042,.50,.58),shade);
        col=mix(col,vec3(.14,.676,.68),near*(.49+.4*curl));
        col=mix(col,vec3(.58,.82,.79),near*near*.66+.24*crest);
        col=mix(col,vec3(.09,.21,.30)+col*.49,storm);
        col=mix(col,vec3(.21,.24,.39)+col*.28,gold);
        col=mix(col,vec3(.94,.981,.89),max(foam,.74*crest)*(.54+.34*lacing+.20*flecks));
        vec3 eye=normalize(p-cameraPosition);
        float sun=pow(max(0.,dot(normalize(eye.xz),normalize(vec2(.50,-1.)))),19.);
        float gilt=smoothstep(.82,1.,ripples*.74+curl*.33+breaker*.12);
        col+=vec3(1.,.74,.34)*sun*(gilt*1.1+.18+.19*shade)*(1.-storm)*(1.-gold);
        col+=gold*vec3(1.,.48,.14)*pow(max(0.,dot(normalize(eye.xz),normalize(vec2(sunOffset.x,-1.)))),37.)*(.23+gilt+flecks*.48);
        col=mix(col,vec3(.40,.59,.67),.54*smoothstep(130.,450.,d));
        if(gold>0.) {
          col=mix(col,sunset(eye,horizon(eye)),smoothstep(480.,1240.,d));
        } else {
          col=mix(col,vec3(.84,.84,.74),smoothstep(430.,1850.,d)*.91);
        }
        gl_FragColor=vec4(col,1.);
      }`,
  })
}
export function addOcean(world, chart, clock, plan, sunOffset) {
  const water = oceanMaterial(chart, clock, plan, sunOffset)
  // Near animated water: 4 frustum-cullable Z-strips with tight bounding spheres (~270 yd radius).
  const strips = 4
  const segX = 96
  const segZPerStrip = 34
  const nearWidth = 500
  const nearDepth = 716
  const stripDepth = nearDepth / strips
  const zMin = -268 - nearDepth / 2
  const zMax = -268 + nearDepth / 2
  const xMin = -nearWidth / 2
  const xMax = nearWidth / 2
  const WAVE_PAD = 6

  for (let s = 0; s < strips; s++) {
    const centerZ = zMin + (s + 0.5) * stripDepth
    const surface = new T.PlaneGeometry(nearWidth, stripDepth, segX, segZPerStrip)
    surface.rotateX(-Math.PI / 2).translate(0, 0, centerZ)
    surface.computeBoundingBox()
    surface.boundingBox.min.y -= WAVE_PAD
    surface.boundingBox.max.y += WAVE_PAD
    surface.computeBoundingSphere()
    surface.boundingSphere.radius += WAVE_PAD
    world.add(new T.Mesh(surface, water))
  }

  // Separate lightweight distant horizon skirt (waves fade to 0 past radius 355),
  // keeping near-water strip bounding spheres tight for frustum culling (M4).
  const farXMin = xMin * 8
  const farXMax = xMax * 8
  const farZMin = (zMin + 268) * 8 - 268
  const farZMax = (zMax + 268) * 8 - 268
  const skirtStrips = [
    // North band (z: farZMin..zMin, full far width)
    [farXMin, farXMax, farZMin, zMin],
    // South band (z: zMax..farZMax, full far width)
    [farXMin, farXMax, zMax, farZMax],
    // West band (x: farXMin..xMin, z: zMin..zMax)
    [farXMin, xMin, zMin, zMax],
    // East band (x: xMax..farXMax, z: zMin..zMax)
    [xMax, farXMax, zMin, zMax],
  ]
  for (const [aX, bX, aZ, bZ] of skirtStrips) {
    const w = bX - aX
    const d = bZ - aZ
    const skirt = new T.PlaneGeometry(w, d, 4, 4)
    skirt.rotateX(-Math.PI / 2).translate((aX + bX) * 0.5, 0, (aZ + bZ) * 0.5)
    skirt.computeBoundingBox()
    skirt.computeBoundingSphere()
    world.add(new T.Mesh(skirt, water))
  }
  return () => chart.texture.dispose()
}

// Bursts share the wave phase at their rock, with a short ballistic flight
// and fine mist that drifts downwind as the crest breaks.
export function seaSpray(world, uniforms, random, sites) {
  const points = [],
    jitter = []
  for (const [x, z, h] of sites ?? [
    [-4, -29, 3],
    [-6, -34, 4],
    [5, -30, 3],
    [9, -26, 3.5],
    [-13, -44, 4.4],
    [-23, -57, 3],
    [-17, -88, 4],
    [-28, -105, 4.2],
    [-15, -124, 3.3],
    [-5, -131, 2.7],
    [7, -136, 4.6],
    [14, -144, 3.5],
    [18, -163, 5],
    [29, -99, 3],
    [49, -99, 5],
    [59, -198, 4],
    [80, -193, 3],
    [95, -197, 4.5],
  ]) {
    for (let j = 0; j < 150; j++) {
      points.push(x, h, z)
      jitter.push(random() - 0.5, random(), random() - 0.5)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('jitter', new T.Float32BufferAttribute(jitter, 3))
  world.add(
    new T.Points(
      geometry,
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader:
          swell +
          `
      uniform vec2 breeze;
      attribute vec3 jitter;
      varying float opacity;
      void main(){
        float age=fract((phase(position.xz)-.39-jitter.x*.69-jitter.z*.68)/6.283185)*3.7;
        float lift=4.*age*(1.-age);
        vec3 p=position;
        p.y=.24+p.y*max(-1.,lift)*(.22+jitter.y*.78);
        p.xz+=jitter.xz*(1.1+age*5.)+breeze*age*age*3.;
        opacity=max(0.,lift)*(.65-.26*jitter.y);
        vec4 v=viewMatrix*vec4(p,1.);
        gl_PointSize=clamp((1.23-jitter.y)*560./(-v.z),1.5,32.);
        gl_Position=projectionMatrix*v;
      }`,
        fragmentShader: `
      varying float opacity;
      void main(){
        float radius=length(gl_PointCoord-.5);
        gl_FragColor=vec4(1.,.99,.88,opacity*(1.-smoothstep(.05,.5,radius)));
      }`,
      }),
    ),
  )
}
