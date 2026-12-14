import * as T from 'three'
import { random } from './geometry.js'

// A sheet of parcels erupts along each side of the slot. Each jet has a
// shared launch vector and breaks up into smaller drops as it rises.
export function impactSpray(world, uniforms, [x, z]) {
  const r = random(614),
    points = [],
    launch = []
  for (let i = 0; i < 195; i++) {
    const across = r() * 2 - 1,
      side = i % 2 ? 1 : -1
    const speed = (0.83 + 0.24 * r()) * (1 - 0.52 * across ** 2)
    const drift = r() * 6 - 4,
      delay = 0.32 * r() + 0.28 * Math.abs(across)
    for (let j = 0; j < 80; j++) {
      points.push(x + across * 6 + r() * 1.4, 0.36 + r() * 1.9, z + side * (2 + r() * 2))
      launch.push(
        drift + 3 * r() - 1.5,
        speed * (0.36 + 0.68 * r()),
        side * (r() * 4 - 0.8),
        delay + 0.53 * r(),
      )
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geo.setAttribute('launch', new T.Float32BufferAttribute(launch, 4))
  const spray = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
    uniform float t;
    uniform vec2 breeze;
    attribute vec4 launch;
    varying float alpha, brightness;
    void main(){
      float age=mod(t+2.,9.)-4.-launch.w;
      float power=.93+.07*cos(floor((t+2.)/9.)*2.1);
      float mist=step(.74,fract(launch.x*34.));
      vec3 p=position;
      float a=max(age,0.)*(1.-.26*mist);
      p.y+=a*(launch.y*power*23.4-5.35*a);
      p.xz+=launch.xz*a+breeze*min(1.,a*.42)*a*(.63+1.44*mist);
      vec4 eye=viewMatrix*vec4(p,1.);
      brightness=.72+.26*smoothstep(0.,18.,p.y)+.06*sin(launch.y*27.);
      alpha=step(0.,age)*smoothstep(-.2,1.,p.y)*(1.-smoothstep(2.,4.8,age))*mix(.57,.085,mist);
      float size=mix(.12+fract(launch.z*16.)*.53,2.8,mist);
      gl_PointSize=clamp(size*820./max(1.,-eye.z),1.,72.);
      gl_Position=alpha>.0?projectionMatrix*eye:vec4(2.,2.,2.,1.);
    }`,
      fragmentShader: `
    varying float alpha,brightness;
    void main(){
      vec2 uv=gl_PointCoord-.5;
      gl_FragColor=vec4(vec3(brightness*1.31-.33,brightness*1.04-.022,brightness+.046),alpha*(1.-smoothstep(.0,.25,dot(uv,uv))));
    }`,
    }),
  )
  spray.frustumCulled = false
  world.add(spray)
}

// A low filtered roar precedes the impact. Let the high frequencies trail
// off as the spray falls. No looping sources survive the shot or hole.
export function surfSound() {
  let context,
    buffer,
    last = -1
  function update(time) {
    const cycle = Math.floor((time + 8) / 9)
    if (last === cycle || !navigator.userActivation?.hasBeenActive || document.hidden || !window.AudioContext)
      return
    last = cycle
    if ((time + 8) % 9 > 0.6) return
    if (!context) {
      try {
        context = new AudioContext()
      } catch {
        return
      }
      buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate)
      const samples = buffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    if (context.state === 'suspended') context.resume().catch(() => {})
    const src = context.createBufferSource()
    src.buffer = buffer
    const now = context.currentTime,
      filter = context.createBiquadFilter(),
      volume = context.createGain()
    for (const [at, hz, gain] of [
      [0, 100, 0],
      [0.94, 170, 0.17],
      [1.12, 1600, 0.28],
      [1.7, 960, 0.16],
      [4, 520, 0.05],
      [5.9, 180, 0],
    ]) {
      filter.frequency.linearRampToValueAtTime(hz, now + at)
      volume.gain.linearRampToValueAtTime(gain, now + at)
    }
    src.connect(filter).connect(volume).connect(context.destination)
    src.start()
  }
  return { update, dispose: () => context?.close() }
}
