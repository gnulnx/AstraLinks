import * as T from 'three'
import { random, TAU, geometry, addMesh } from './geometry.js'
import { grain } from './cove-water.js'
import { isNarrows } from './narrows.js'
import { sandRadius } from './cove.js'

// Keep a clear sightline on recovery shots from long grass or under a pine.
const visibility = `
  uniform vec3 ball;
  varying vec3 p;
  void clearBallView() {
    vec3 ray=ball-cameraPosition;
    if (dot(ray,ray)>225.) return;
    float along=clamp(dot(p-cameraPosition,ray)/max(.01,dot(ray,ray)),0.,1.);
    if (distance(p,cameraPosition+along*ray)<1.18) discard;
  }
`
function getChunk(buckets, z, bandSize, hasBend = false) {
  const key = Math.floor(z / bandSize)
  let bucket = buckets.get(key)
  if (!bucket) {
    bucket = hasBend ? { pos: [], colors: [], faces: [], bend: [] } : { pos: [], colors: [], faces: [] }
    buckets.set(key, bucket)
  }
  return bucket
}

export function spruceGrove(world, terrain, hole, uniforms) {
  const r = random(1048)
  const buckets = new Map()
  function point(b, x, y, z, shade) {
    b.pos.push(x, y, z)
    b.colors.push(0.023 + shade * 0.22, 0.12 + shade * 0.385, 0.135 + shade * 0.154)
  }
  function spruce(x, y, z, h) {
    const bucket = getChunk(buckets, z, 70)
    const spread = h * (0.12 + r() * 0.13),
      slant = (r() - 0.6) * 0.12 * h
    const shade = r() * 0.21
    const base = bucket.pos.length / 3
    for (let j = 0; j < 3; j++) {
      const a = (j * TAU) / 3
      point(bucket, x + Math.cos(a) * h * 0.018, y - 0.5, z + Math.sin(a) * h * 0.018, 0.03)
    }
    point(bucket, x + slant * 0.82, y + h * 0.82, z, 0.08)
    bucket.faces.push(base, base + 1, base + 3, base + 1, base + 2, base + 3, base + 2, base, base + 3)
    const whorls = 8
    for (let j = 0; j < whorls; j++) {
      const t = j / whorls,
        level = 0.11 + t * 0.77,
        top = j === whorls - 1 ? 1 : level + 0.155 + r() * 0.13
      const radius = spread * (1 - t) ** 0.79 * (0.75 + r() * 0.45)
      const b = bucket.pos.length / 3
      point(bucket, x + top * slant, y + h * top, z, shade + 0.12)
      const n = 7,
        spin = r() * TAU
      for (let i = 0; i < n; i++) {
        const a = spin + (i * TAU) / n,
          len = radius * (0.62 + r() * 0.58)
        const py = y + h * (level + r() * 0.052)
        const c = Math.cos(a),
          s = Math.sin(a)
        const light = shade + Math.max(0, c - 0.46 * s) * (0.12 + 0.42 * r()) * (0.4 + 0.6 * t)
        point(bucket, x + level * slant + c * len, py, z + s * len, light)
        point(
          bucket,
          x + level * slant + Math.cos(a + 0.35) * len * 0.62,
          py + h * 0.035,
          z + Math.sin(a + 0.35) * len * 0.62,
          shade + 0.07,
        )
        const k = b + 1 + i * 2
        bucket.faces.push(b, k, k + 1, b, k + 1, b + 1 + ((i + 1) % n) * 2)
      }
    }
  }
  function tree(x, z, h) {
    spruce(x, terrain.height(x, z) - 0.2, z, h)
  }
  hole.trees.forEach(({ x, z }, i) => tree(x, z, 14 + Math.cos(i * 4) * 3))
  if (terrain.plan) {
    const plan = terrain.plan
    for (let i = 0; i < 1600; i++) {
      const n = r() * (plan.pin[1] + 136) - 28,
        row = plan.at(n)
      const x = row.x + (r() - 0.5) * 345
      if (terrain.landEdge(x, -n) < 5 || Math.abs(x - row.x) < row.w + 12 || plan.clear?.(x, n)) continue
      tree(x, -n, 7 + r() * 18)
    }
    for (let i = 0; i < 122; i++) {
      const x = plan.pin[0] + r() * 198 - 99,
        n = plan.pin[1] + 29 + r() * 61
      if (terrain.landEdge(x, -n) > 5 && !plan.clear?.(x, n)) tree(x, -n, 6 + r() * 19)
    }
  } else if (isNarrows(hole)) {
    for (let i = 0; i < 1080; i++) {
      const x = -186 + r() * 255,
        z = 40 - r() * 486
      if (
        terrain.landEdge(x, z) < 4 ||
        (x > -109 && z > -300) ||
        (x > -58 && z > -333) ||
        (x > 0 && z > -387)
      )
        continue
      if (terrain.apronRadius(x, z) < 1.35 || terrain.greenRadius(x, z) < 1.7) continue
      tree(x, z, 6 + r() * 16)
    }
    for (let i = 0; i < 65; i++) {
      const x = -96 + r() * 66,
        z = -78 + r() * 76
      tree(x, z, 7 + r() * 11)
    }
    for (let i = 0; i < 70; i++) {
      const x = 5 + r() * 60,
        z = -386 - r() * 22
      if (terrain.landEdge(x, z) > 2) tree(x, z, 6 + r() * 12)
    }
    for (let i = 0; i < 44; i++) {
      const x = -88 + r() * 37,
        z = -290 - r() * 45
      if (terrain.apronRadius(x, z) > 1.3) tree(x, z, 5 + r() * 8)
    }
    tree(-15, -5, 13)
    tree(-21, -16, 10)
    tree(14, 7, 11)
  } else {
    for (let i = 0; i < 32; i++) {
      const x = -15 + r() * 29,
        z = -173 - r() * 6
      if (terrain.landEdge(x, z) > 3) tree(x, z, 5 + r() * 6)
    }
    for (let i = 0; i < 460; i++) {
      const x = -160 + r() * 181,
        z = 45 - r() * 273
      if (terrain.landEdge(x, z) < 5 || (x > -50 && z > -178 && z < 31)) continue
      if (x > -70 && z > -154 && z < -80 && r() < 0.72) continue
      tree(x, z, 5 + r() * 13)
    }
    for (let i = 0; i < 52; i++) {
      const x = -43 + r() * 57,
        z = -184 - r() * 20
      if (terrain.landEdge(x, z) > 3) tree(x, z, 5 + r() * 10)
    }
    for (const [x, z, h] of [
      [-16, 2, 10],
      [-22, -7, 15],
      [-25, -3, 11],
      [-26, -20, 8],
      [-19, -14, 6],
      [-13, 13, 14],
      [14, 6, 12],
      [15, 13, 9],
      [18, 11, 11],
    ])
      tree(x, z, h)
  }
  const treeMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms,
    vertexShader: `
      varying vec3 tint,p;
      void main(){tint=color;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:
      grain +
      visibility +
      `
      varying vec3 tint;
      void main(){
        clearBallView();
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        vec3 col=tint*(.71+.56*max(0.,dot(normalize(vec3(1.,.36,-.5)),n)));
        gl_FragColor=vec4(haze(col,distance(p,cameraPosition)),1.);
      }`,
  })
  for (const bucket of buckets.values()) {
    if (!bucket.faces.length) continue
    const trees = addMesh(world, geometry(bucket.pos, bucket.faces, bucket.colors), treeMat)
    trees.castShadow = true
  }
}

export function fescue(world, terrain, hole, uniforms) {
  const { greenRadius, apronRadius } = terrain
  const bay = isNarrows(hole)
  const buckets = new Map()
  const r = random(23)
  function tuft(x, z, size, count, detailed = false, reed = false) {
    const y = reed ? -0.15 : terrain.height(x, z) - 0.075,
      ochre = r()
    if (!reed && (terrain.landEdge(x, z) <= 0 || y < 0.29)) return
    const bucket = getChunk(buckets, z, 55, true)
    const { pos, colors, bend, faces } = bucket
    for (let j = 0; j < count; j++) {
      const a = r() * TAU,
        dx = Math.cos(a),
        dz = Math.sin(a)
      const length = size * (0.42 + r() * 0.75)
      const lean = (0.045 + r() * 0.34) * length
      const rootX = x + dx * r() * 0.33,
        rootZ = z + dz * r() * 0.33
      const weight = 0.59 + r() * 0.41,
        tone = r() * 0.24
      const seed = detailed && j % 5 === 0
      const phase = r() * 0.4
      function pair(t, width, c) {
        const u = lean * t * t,
          px = rootX + dx * u,
          pz = rootZ + dz * u
        for (const s of [-1, 1]) {
          pos.push(px + s * width * dz, y + t * length, pz - s * width * dx)
          bend.push(t * t * length, phase)
          if (reed) colors.push(c * (.24+.45*ochre),c*(.23+.21*ochre),c*(.06+tone))
          else colors.push(c * (0.51 + 0.32 * ochre + tone), c * (0.54 + 0.16 * ochre + tone), c * (0.19 + tone))
        }
        if (t === 0) return
        const b = pos.length / 3 - 4
        faces.push(b, b + 2, b + 1, b + 2, b + 3, b + 1)
      }
      if (detailed) {
        pair(0, 0.018, weight * 0.33)
        pair(0.56, 0.012, weight * 0.81)
        pair(1, 0.001, weight * 1.25)
        if (seed) {
          pair(1.12, 0.021, 1.46)
          pair(1.25, 0.002, 1.25)
        }
      } else {
        // Single tapered blade (1 quad = 2 tris) keeps full wind sway across mid/far rough.
        pair(0, 0.022, weight * 0.38)
        pair(1, 0.002, weight * 1.22)
      }
    }
  }
  for (let i = 0; i < 520; i++) {
    const z = -17 + 23 * r(),
      side = r() > 0.5 ? 1 : -1
    const x = side * (5.78 + r() * 5.6 + 0.44 * Math.sin(z * 0.74) - 0.28 * Math.max(0, -z - 5))
    if (terrain.landEdge(x, z) > 0.35) tuft(x, z, 0.43 + 0.82 * r(), 10, true)
  }
  for (let i = 0; i < 3600; i++) {
    const z = terrain.plan ? 12 - r() * (terrain.plan.pin[1] + 41) : bay ? 23 - r() * 421 : -193 + r() * 220,
      x = terrain.plan
        ? terrain.plan.at(-z).x + 130 * (r() - 0.5)
        : terrain.edge.shoreAt(z) - r() * (bay ? 104 : 54)
    if (
      (Math.abs(x) < 10 && z > -19) ||
      apronRadius(x, z) < 1.09 ||
      greenRadius(x, z) < 1.1 ||
      hole.bunkers.some((b) => sandRadius(x, z, b) < 1.12)
    )
      continue
    tuft(x, z, 0.34 + r() * 0.65, 5, false)
  }
  if (hole.layout === 'stillwater') {
    for (let i = 0; i < 265; i++) {
      const z = -30 - r() * 79
      const x = -48 - 7*r() + 6*Math.sin(.035*z)
      tuft(x, z, .87 + 1.04*r(), 11, true, true)
    }
  }
  const grassMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms,
    vertexShader: `
      uniform vec2 breeze;
      uniform float t;
      attribute vec2 bend;
      varying vec3 tint,p;
      void main(){
        p=position;
        float phase=dot(position.xz,vec2(.57,.93))-.34*dot(breeze,position.xz);
        float gust=.52+.19*sin(phase-2.8*t)+.09*sin(3.4*phase-5.1*t+bend.y);
        p.xz+=breeze*bend.x*gust;
        p.y-=length(breeze)*bend.x*gust*.28;
        tint=color;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      visibility + `varying vec3 tint;void main(){clearBallView();gl_FragColor=vec4(tint,1.);}`,
  })
  // Conservative max wind displacement at 30 mph (breeze=2.0, length<=1.45, gust<=0.80 -> ~2.32 yd)
  const MAX_WIND_SWAY_PAD = 2.6
  for (const bucket of buckets.values()) {
    if (!bucket.faces.length) continue
    const g = geometry(bucket.pos, bucket.faces, bucket.colors)
    g.setAttribute('bend', new T.Float32BufferAttribute(bucket.bend, 2))
    g.computeBoundingBox()
    g.boundingBox.expandByScalar(MAX_WIND_SWAY_PAD)
    g.computeBoundingSphere()
    g.boundingSphere.radius += MAX_WIND_SWAY_PAD
    addMesh(world, g, grassMat)
  }
}

// Salt-pruned rose thickets grow in pockets along the rim. Batch foliage
// and flowers together, with brighter tips on the ocean-facing side.
export function beachRoses(world, terrain, uniforms, hole) {
  const { greenRadius, apronRadius } = terrain
  const buckets = new Map()
  const r = random(327)
  const leaf = new T.OctahedronGeometry(1, 0)
  const bloom = new T.TetrahedronGeometry(1, 0)
  const leafCorners = leaf.attributes.position
  const bloomCorners = bloom.attributes.position
  function crown(bucket, x, y, z, w, h, petal) {
    const corners = petal ? bloomCorners : leafCorners
    const lightness = r() * 0.22
    const { pos, faces, colors } = bucket
    for (let j = 0; j < corners.count; j += 3) {
      const i = pos.length / 3
      const sun = 0.38 * corners.getY(j) + 0.23 * corners.getX(j) + 0.27 + lightness
      for (let k = j; k < j + 3; k++) {
        const u = corners.getX(k),
          v = corners.getY(k),
          b = corners.getZ(k)
        pos.push(x + w * u, y + h * v, z + w * b)
        if (petal) colors.push(0.88 + 0.12 * sun, 0.18 + 0.35 * sun, 0.25 + 0.18 * sun)
        else colors.push(0.09 + 0.21 * sun, 0.18 + 0.28 * sun, 0.1 + 0.044 * sun)
      }
      faces.push(i, i + 1, i + 2)
    }
  }
  function shrub(x, z, w) {
    if (terrain.landEdge(x, z) < 0.26) return
    const y = terrain.height(x, z)
    const bucket = getChunk(buckets, z, 70)
    for (let j = 0; j < 10; j++) {
      const a = r() * TAU,
        radius = Math.sqrt(r())
      const px = x + Math.cos(a) * radius * w,
        pz = z + Math.sin(a) * radius * w
      const py = y + (0.32 - 0.21 * radius) * w,
        size = w * (0.17 + r() * 0.28)
      crown(bucket, px, py, pz, size, size * 0.84, false)
      if (r() < 0.47) crown(bucket, px, py + size * 0.69, pz + 0.24 * size, 0.095 * w, 0.075 * w, true)
    }
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < 62; j++) {
      const z = 3 - r() * 18
      const x = s * (5.98 + r() * 2.6 - Math.max(0, -z - 5) * 0.2)
      shrub(x, z, 0.29 + r() * 0.45)
    }
  }
  for (const [cx, cz, sz] of terrain.plan
    ? (terrain.plan.flowers ?? [])
    : isNarrows(hole)
      ? [
          [-104, -185, 6],
          [-99, -239, 5],
          [-49, -194, 4],
          [43, -253, 3],
          [39, -245, 3],
          [8, -367, 6],
          [60, -366, 4],
          [5, -12, 2],
          [-10, -18, 3],
        ]
      : [
          [-52, -110, 6],
          [-45, -157, 8],
          [-34, -173, 9],
          [-14, -181, 7],
          [7, -174, 6],
          [9, -164, 3],
          [8, -151, 1.7],
          [-12, -35, 4],
          [-26, -47, 5],
          [-51, -93, 4],
          [-32, -114, 3],
        ]) {
    for (let i = 0; i < 24; i++) {
      const x = cx + (r() - 0.5) * sz * 2,
        z = cz + (r() - 0.5) * sz
      if (terrain.landEdge(x, z) > 1 && apronRadius(x, z) > 1.16 && greenRadius(x, z) > 1.14)
        shrub(x, z, 0.38 + r() * 0.89)
    }
  }
  leaf.dispose()
  bloom.dispose()
  const roseMat = new T.ShaderMaterial({
    vertexColors: true,
    uniforms,
    vertexShader: `
      varying vec3 tint,p;
      void main(){tint=color;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:
      grain +
      visibility +
      `
      varying vec3 tint;
      void main(){
        clearBallView();
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float sun=max(0.,dot(n,normalize(vec3(1.,.36,-.5))));
        float leaf=noise((p.xz+p.y)*12.);
        vec3 col=tint*(.65+.6*leaf+.45*sun)+vec3(.18,.12,.01)*sun*leaf;
        gl_FragColor=vec4(haze(col,distance(cameraPosition,p)),1.);
      }`,
  })
  for (const bucket of buckets.values()) {
    if (!bucket.faces.length) continue
    const bushes = addMesh(world, geometry(bucket.pos, bucket.faces, bucket.colors), roseMat)
    bushes.castShadow = true
  }
}
