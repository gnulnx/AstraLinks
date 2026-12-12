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
    return mix(color, vec3(.66,.78,.80), smoothstep(30.,600.,d)*.88);
  }
`

const swell = `
  uniform float t;
  float phase(vec2 q) { return q.x*.24 + q.y*.075 + 1.21*t + .72*sin(.135*q.y + .42*t); }
`
export function addOcean(world, chart, clock) {
  const water = new T.ShaderMaterial({
    uniforms: { t: clock, chart: { value: chart.texture } },
    vertexShader:
      swell +
      `
      varying vec3 p;
      void main(){
        p = position;
        float fade=1.-smoothstep(310.,355.,length(p.xz-vec2(0,-268)));
        p.y += fade*(.48*sin(phase(p.xz))+.16*sin(p.x*.57+p.z*.41+1.73*t)+.09*sin(p.z*.91-t));
        gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader:
      grain +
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
        float surge=3.6 + 2.4*wash + 2.*(curl-.55);
        float froth=surge-edge + 3.9*(lacing-.74);
        float foam=smoothstep(-.47,.47,froth+flecks*.74-.39);
        foam=max(foam,(1.-smoothstep(.1,.59,abs(froth+1.7)))*.68);
        float crest=smoothstep(1.38,1.62,breaker+.53*ripples+.22*curl);
        float shade=.45+.26*breaker+.34*(ripples-.5)+.24*(curl-.7);
        vec3 col=mix(vec3(.035,.20,.305),vec3(.042,.50,.58),shade);
        col=mix(col,vec3(.14,.676,.68),near*(.49+.4*curl));
        col=mix(col,vec3(.58,.82,.79),near*near*.66+.24*crest);
        col=mix(col,vec3(.94,.981,.89),max(foam,.74*crest)*(.54+.34*lacing+.20*flecks));
        vec3 eye=normalize(p-cameraPosition);
        float sun=pow(max(0.,dot(normalize(eye.xz),normalize(vec2(.50,-1.)))),19.);
        float gilt=smoothstep(.82,1.,ripples*.74+curl*.33+breaker*.12);
        col+=vec3(1.,.74,.34)*sun*(gilt*1.1+.18+.19*shade);
        col=mix(col,vec3(.40,.59,.67),.54*smoothstep(130.,450.,d));
        col=mix(col,vec3(.84,.84,.74),smoothstep(430.,1850.,d)*.91);
        gl_FragColor=vec4(col,1.);
      }`,
  })
  const surface = new T.PlaneGeometry(500, 716, 280, 400)
  surface.rotateX(-Math.PI / 2).translate(0, 0, -268)
  const pos = surface.attributes.position
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i)) > 249) pos.setX(i, pos.getX(i) * 8)
    if (Math.abs(pos.getZ(i) + 268) > 357) pos.setZ(i, (pos.getZ(i) + 268) * 8 - 268)
  }
  world.add(new T.Mesh(surface, water))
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
