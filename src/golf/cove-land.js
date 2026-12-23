import * as T from 'three'
import { teeRadius, sandRadius } from './cove.js'
import { addMesh, geometry, TAU, random } from './geometry.js'
import { grain } from './cove-water.js'
import { lakeShader, stoneShader } from './alpine-materials.js'

// Helper to split a large static mesh into spatial Z-band chunks for frustum culling
// while sharing a single material.
function addChunked(world, buckets, material, configure) {
  for (const bucket of buckets.values()) {
    if (!bucket.faces.length) continue
    const g = geometry(bucket.pos, bucket.faces)
    if (bucket.shade) g.setAttribute('shade', new T.Float32BufferAttribute(bucket.shade, 1))
    const mesh = addMesh(world, g, material)
    if (configure) configure(mesh)
  }
}

// Smooth monotonic mapping concentrating columns across [lo, hi] within [left, right].
function sampleAcross(u, left, right, lo, hi, midFrac = 0.7) {
  const cLo = Math.max(left, Math.min(right, lo))
  const cHi = Math.max(cLo, Math.min(right, hi))
  const span = Math.max(1e-4, right - left)
  const leftSpan = cLo - left
  const midSpan = cHi - cLo
  const rightSpan = right - cHi
  if (midSpan >= span * 0.88 || midSpan < 1) return right - span * u
  const outsideSpan = leftSpan + rightSpan
  const rightFrac = outsideSpan > 0 ? (1 - midFrac) * (rightSpan / outsideSpan) : 0
  const leftFrac = 1 - midFrac - rightFrac
  // u runs from right (0) to left (1), matching the original rim-first winding order.
  if (u <= rightFrac && rightFrac > 0) {
    const t = u / rightFrac
    return right - rightSpan * (t * t * 0.35 + t * 0.65)
  }
  if (u <= rightFrac + midFrac) {
    const t = (u - rightFrac) / midFrac
    return cHi - midSpan * t
  }
  const t = leftFrac > 0 ? (u - rightFrac - midFrac) / leftFrac : 1
  return cLo - leftSpan * (t * 0.35 + t * t * 0.65)
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

// Sample the putting surface and the cliff cap along exactly the same rim.
// Densify rows and columns tightly over playable greens/perimeters (matching or
// beating uniform fine tessellation) while keeping distant rough lean and split
// into frustum-cullable Z-bands.
export function buildLand(world, hole, terrain, grass, clock, puttingLab = false, limestone = null) {
  const {
    height,
    greenRadius,
    apronRadius,
    edge: { stations },
  } = terrain
  const pos = [],
    faces = [],
    bank = [],
    cut = [],
    rim = [],
    west = []
  const across = 136
  const pinX = hole.pin.x
  const pinZ = hole.pin.z
  const teeZ = hole.tee.z
  // H10: Derive exact playable green footprint bounds from terrain.greenRadius (including offset
  // greens like Stormbreak Cove) rather than assuming symmetry around pinX/pinZ.
  let gMinX = pinX - 16
  let gMaxX = pinX + 16
  let gMinZ = pinZ - 16
  let gMaxZ = pinZ + 16
  for (let gz = pinZ - 44; gz <= pinZ + 44; gz += 1) {
    for (let gx = pinX - 44; gx <= pinX + 44; gx += 1) {
      if (greenRadius(gx, gz) <= 1.15) {
        if (gx < gMinX) gMinX = gx
        if (gx > gMaxX) gMaxX = gx
        if (gz < gMinZ) gMinZ = gz
        if (gz > gMaxZ) gMaxZ = gz
      }
    }
  }
  // Include greenside traps in the fine grid. Coarse outer columns otherwise
  // stretch the interpolated edge into spikes in the closing view.
  if (terrain.plan?.alpine) {
    for (const b of hole.bunkers) {
      if (b.z + b.rz < gMinZ - 10 || b.z - b.rz > gMaxZ + 10) continue
      gMinX = Math.min(gMinX, b.x - b.rx * 1.3)
      gMaxX = Math.max(gMaxX, b.x + b.rx * 1.3)
    }
    // At Bridal Veil and Stillwater the water wraps around the green.
    // Keep both edges of the inlet on the dense part of the grid.
    if (hole.layout === 'veil') gMaxX = 66
    if (hole.layout === 'stillwater') gMinX = -76
    if (hole.layout === 'snowmelt') gMinX = -89
  }
  const greenLo = gMinX - 3
  const greenHi = gMaxX + 3
  const greenZMin = gMinZ - 3
  const greenZMax = gMaxZ + 3
  const bunkerBands = hole.bunkers.map((b) => [b.z - b.rz - 4, b.z + b.rz + 4])
  const rowCountRef = { count: 0 }

  function rowSpacing(z, slope) {
    // Keep the complete playable green footprint and collar at tight 0.29 yd longitudinal spacing.
    if (z >= greenZMin && z <= greenZMax) return 0.29
    if (z >= greenZMin - 8 && z <= greenZMax + 8) return 0.72
    if (Math.abs(z - teeZ) <= 16) return 1.1
    for (const [bMin, bMax] of bunkerBands) {
      if (z >= bMin && z <= bMax) return 1.1
    }
    // Far behind the tee or well beyond the pin: coarser sampling.
    if (z > teeZ + 22 || z < greenZMin - 24) return 3.6
    // Sharp coastline inlets stay dense so cliff corners do not round off.
    if (slope > 0.75) return 1.2
    return 2.2
  }

  function row(z) {
    const x = terrain.edge.shoreAt(z)
    const left = terrain.edge.westAt?.(z) ?? -240
    if (terrain.edge.westAt) west.push([left, height(left, z), z])
    const width = Math.min(82, 240 + x)
    const base = pos.length / 3
    rim.push([x, height(x, z), z])
    const zOutsideGreen = z < greenZMin ? greenZMin - z : z > greenZMax ? z - greenZMax : 0
    const greenFocus = 1 - smoothstep(0, 18, zOutsideGreen)
    let corLo = x - width
    let corHi = x
    if (terrain.plan) {
      const strip = terrain.plan.at(-z)
      corLo = strip.x - strip.w - 22
      corHi = strip.x + strip.w + 22
      if (Math.abs(z - teeZ) <= 18) {
        corLo = Math.min(corLo, hole.tee.x - 16)
        corHi = Math.max(corHi, hole.tee.x + 16)
      }
      if (x - corHi < 28) corHi = x
    }
    if (hole.layout === 'veil') corHi = Math.max(corHi, 69)
    if (hole.layout === 'snowmelt' && z < -348) corLo = Math.min(corLo, -91)
    const focusLo = corLo + (greenLo - corLo) * greenFocus
    const focusHi = corHi + (greenHi - corHi) * greenFocus
    const midFrac = 0.7 + 0.19 * greenFocus
    for (let i = 0; i <= across; i++) {
      const u = i / across
      const basePx = terrain.plan
        ? Math.max(left, sampleAcross(u, left, x, focusLo, focusHi, midFrac))
        : greenFocus > 0
          ? (1 - greenFocus) * (x - width * u - (240 + x - width) * u ** 6) +
            greenFocus * Math.max(left, sampleAcross(u, left, x, greenLo, greenHi, 0.89))
          : x - width * u - (240 + x - width) * u ** 6
      const px = Math.max(left, Math.min(x, basePx))
      const y = height(px, z)
      pos.push(px, y, z)
      if (terrain.plan?.alpine) bank.push(terrain.plan.margin?.(px,-z) ?? 100,
        y - (terrain.plan.level?.(px, -z) ?? 0))
      cut.push(
        teeRadius(px, z),
        apronRadius(px, z),
        greenRadius(px, z),
        Math.min(3, ...hole.bunkers.map((b) => sandRadius(px, z, b))),
      )
      if (i && base) {
        const a = base + i,
          b = a - across - 1
        faces.push(a, b, a - 1, a - 1, b, b - 1)
      }
    }
    rowCountRef.count++
  }

  for (let i = 1; i < stations.length; i++) {
    const [n, x] = stations[i - 1],
      [end, to] = stations[i]
    const dz = end - n
    const dx = to - x
    const segLen = Math.hypot(dz, dx)
    const slope = Math.abs(dx) / Math.max(0.5, Math.abs(dz))
    if (segLen < 1e-4) continue
    let s = 0
    while (s < segLen) {
      const frac = s / segLen
      const z = -n - dz * frac
      row(z)
      const step = rowSpacing(z, slope)
      s += step
    }
  }
  if (stations.length) {
    const [end] = stations.at(-1)
    row(-end)
  }

  // Compute seamless vertex normals once on the continuous surface before chunking.
  const fullGround = geometry(pos, faces)
  const fullNormals = fullGround.attributes.normal.array
  const bunkerUniforms = new Float32Array(12 * 4)
  hole.bunkers.slice(0, 12).forEach((b, i) => bunkerUniforms.set([b.x, b.z, b.rx, b.rz], i * 4))

  // Integrate directional shadow sampling directly into the terrain shader so we
  // never have to submit the entire terrain mesh a second time with ShadowMaterial.
  const grassMat = new T.ShaderMaterial({
    lights: true,
    defines: {
      ...(puttingLab && { PUTTING_LAB: 1 }),
      ...(terrain.plan?.alpine && { ALPINE: 1 }),
    },
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      clock,
      holeId: { value: terrain.plan?.number ?? 0 },
      distantFlag: { value: new T.Vector2(...(terrain.plan?.distantFlag ?? [0, -1000])) },
      hayfield: { value: hole.layout === 'hayfield' },
      woodland: { value: hole.layout === 'blowdown' },
      marsh: { value: hole.layout === 'ebb' },
      bog: { value: hole.layout === 'bog' },
      quarry: { value: ['quarry', 'cathedral', 'staircase'].includes(hole.layout) },
      grass: { value: grass },
      limestone: { value: limestone },
      bunkers: { value: bunkerUniforms },
      bunkerCount: { value: hole.bunkers.length },
    },
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      #ifdef ALPINE
        attribute vec2 bank;
        varying vec2 margin;
      #endif
      attribute vec4 cut;
      varying vec3 p, norm;
      varying vec4 mask;
      void main(){
        #ifdef ALPINE
          margin=bank;
        #endif
        p=position; norm=normal; mask=cut;
        vec3 transformed=position;
        vec3 transformedNormal=normalMatrix*normal;
        vec4 worldPosition=modelMatrix*vec4(transformed,1.);
        #include <shadowmap_vertex>
        gl_Position=projectionMatrix*viewMatrix*worldPosition;
      }`,
    fragmentShader:
      `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ` +
      grain +
      (terrain.plan?.alpine ? stoneShader + lakeShader : '') +
      `
      #ifdef ALPINE
        varying vec2 margin;
      #endif
      uniform int holeId;
      uniform int bunkerCount;
      uniform vec4 bunkers[12];
      uniform vec2 distantFlag;
      uniform bool woodland; uniform bool marsh; uniform bool hayfield; uniform float clock; uniform bool bog; uniform bool quarry; uniform sampler2D grass;
      varying vec3 p,norm;
      varying vec4 mask;
      float insideCut(float v){
        float a=max(.001,fwidth(v)*.65);
        return 1.-smoothstep(1.-a,1.+a,v);
      }
      void main(){
        float d=distance(p,cameraPosition);
        vec2 q=p.xz;
        float slope=dot(normalize(norm),normalize(vec3(1.,.36,-.5)));
        float fleck=noise(q*1.32);
        float mottle=noise(q*.22)*.6+noise(q*.069)*.4;
        float detail=dot(texture2D(grass,q*.23).rgb,vec3(.3,.6,.1));
        float stipple=hash(floor(q*245.))-.5;
        float sun=smoothstep(-.23,.6,slope);
        vec3 rough=mix(vec3(.16,.31,.18),vec3(.79,.57,.23),.14*fleck+mottle);
        if(hayfield)rough=mix(rough,vec3(.92,.65,.21),.39+.25*mottle+.08*sin(q.x*1.3+.2*q.y));
        rough*=.72+.54*mottle;
        float band=sin((p.z*.77+p.x*.56+.42*sin(p.x*.33))*(p.z < -70. ? 1. : 3.6));
        vec3 fair=mix(vec3(.18,.425,.20),vec3(.46,.60,.184),mottle)+.041*smoothstep(-.12,.12,band);
        float fringe=insideCut(min(mask.x,mask.y)/1.07);
        vec3 col=mix(rough,vec3(.28,.405,.15),fringe);
        col=mix(col,fair,insideCut(min(mask.x,mask.y)));
        col=mix(col,vec3(.24,.42,.17),insideCut(mask.z/1.085));
        col=mix(col,vec3(.46,.635,.24),insideCut(mask.z/1.048));
        float green=insideCut(mask.z);
        float pass=sin(q.x*1.4-q.y*.72+.54*sin(q.y*.48));
        vec3 turf=vec3(.51,.676,.27)+.026*smoothstep(-.15,.15,pass);
        #ifdef PUTTING_LAB
          // Straight, perpendicular mower passes on the real surface. A fixed
          // world axis keeps the cuts stable as the player moves around the cup.
          vec2 mow = mat2(.8660254,-.5,.5,.8660254) * q;
          vec2 stripe = smoothstep(vec2(-.13),vec2(.13),sin(mow*2.25));
          turf = vec3(.481,.635,.258) + .059*stripe.x + .038*stripe.y;
        #endif
        col=mix(col,turf,green);
        // Re-evaluate sandRadius at the boundary instead of drawing the
        // straight edges of interpolated triangles across a curved bunker.
        float radius=mask.w;
        if(radius<1.4 && bunkerCount<=12){
          radius=3.;
          for(int i=0;i<bunkerCount;i++){
            vec2 b=(q-bunkers[i].xy)/bunkers[i].zw;
            b.y+=.6*b.x*b.x;
            radius=min(radius,length(b));
          }
        }
        float sand=insideCut(radius);
        float lip=insideCut(radius/1.029);
        if(radius<1.1){
          // Fine rake teeth within wider sweeps. Filter by projected spacing
          // so the furrows disappear cleanly when the camera climbs.
          float sweep=dot(q,vec2(.83,.56))+.24*sin(q.y*.74)+.06*noise(q*.68);
          float phase=82.*sweep;
          float teeth=(sin(phase)+.31*sin(phase*2.))*(1.-smoothstep(.45,3.,fwidth(phase)));
          float rake=(.021*teeth+.013*sin(sweep*8.14))*(1.-smoothstep(8.,45.,d));
          float grains=(hash(floor(q*89.))-.5)*.12*exp(-d*.1);
          float edge=smoothstep(.83,1.02,radius+.035*(fleck-.5));
          vec3 sandColor=mix(vec3(.80,.705,.535),vec3(.93,.84,.675),mottle);
          sandColor+=rake+grains+.038*(noise(q*8.)-.5);
          sandColor*=1.-.19*edge;
          col=mix(col,vec3(.24,.26,.126)+.13*fleck,lip);
          col=mix(col,sandColor,sand);
        }
        #ifdef DUSK
          col*=vec3(1.08,.963,.93);
        #endif
        float light=mix(sun-.63+green*(slope-.33)*1.39,.33*(slope-.31),sand);
        col*=vec3(.97,.98,1.02)+light*vec3(.91,.68,.35);
        col*=1.+(detail-.22)*mix(.68,.31,green)+.11*stipple*exp(-d*.07);
        col*=.94+.08*noise(q*.77)+.038*fleck;
        col+=vec3(.102,.075,.013)*smoothstep(-54.,-12.,q.x)*(1.-smoothstep(-18.,4.,q.x))*fringe*(1.-sand)*(1.-green);
        if(green>0. && d<38.){
          // A cross-cut nap and small, irregular, healed pitch marks. Keep
          // these much lighter than fresh damage and clear of the cup.
          vec2 cut=mat2(.8,.6,-.6,.8)*q;
          vec2 cell=floor(cut/3.);
          vec2 offset=fract(cut/3.)-.2-.6*vec2(hash(cell),hash(cell+83.));
          float nick=length(offset)*3.+.024*noise(q*62.);
          float wear=(1.-smoothstep(.035,.096,nick))*step(.61,hash(cell-8.))*smoothstep(.15,.23,mask.z);
          float nap=.011*sin(cut.x*2.7)+.045*(noise(cut*vec2(73.,34.))-.5);
          col+=green*(nap-wear*vec3(.048,.115,.045))*(1.-smoothstep(12.,38.,d));
        }
        if(woodland){
          col=mix(col,vec3(.13,.26,.105)+mottle*.18,(1.-fringe)*(1.-sand)*.84);
          float ray=smoothstep(.5,.92,noise(vec2(q.x*.09+q.y*.16,clock*.041)));
          col*=.81+.37*ray;
          if(p.y<.49){
            vec2 flow=vec2(q.x*1.47,q.y*.86-clock*2.1);
            float foam=noise(flow+noise(flow*.36)*2.);
            col=mix(vec3(.07,.245,.27),vec3(.68,.87,.86),smoothstep(.44,.98,foam));
          }
        }
        if(marsh && p.y<1.6){
          if(p.y<.075)discard;
          vec3 mud=mix(vec3(.26,.23,.20),vec3(.76,.65,.43),.43*fleck+.35*mottle);
          col=mix(mud,col+vec3(.13,.052,0.),smoothstep(.47,1.3,p.y+.27*mottle));
        }
        if(bog && p.y<.3){
          float ripple=noise(vec2(q.x*.62,q.y*4.+clock*.59));
          vec3 pond=mix(vec3(.11,.29,.31),vec3(.63,.8,.81),ripple);
          float raft=noise(q*.077)+noise(q*.45)*.24;
          vec3 berries=mix(vec3(.51,.047,.093),vec3(.97,.29,.13),noise(q*5.));
          col=mix(pond,berries,smoothstep(.51,.59,raft));
          col+=vec3(.38,.3,.1)*smoothstep(.76,.89,ripple);
        }
        #ifdef ALPINE
          // Mixed bank triangles may extend several feet above the pool.
          // Never paint moving water up the side of the cliff.
          float shore=margin.y>.08 ? max(margin.x,margin.y) : margin.x;
          if(norm.y<.78){
            vec3 stone=bedrock(p,normalize(norm));
            col=mix(stone,col,smoothstep(.62,.78,norm.y));
          }
          col=mix(col,vec3(.14,.34,.22)*(.73+.6*mottle),.63*(1.-fringe)*(1.-green)*(1.-sand)*smoothstep(.76,.9,norm.y));
          col*=mix(.81+.18*mottle+.11*fleck,.99,sand);
          col*=mix(vec3(1.),vec3(.95,.99,1.10),fringe*(1.-sand));
          if(holeId==14){
            col*=.68+.32*smoothstep(-30.,30.,q.x+q.y*.22+85.*sin(clock*.24));
          } else if(holeId>=16){
            vec3 dusk=col*vec3(1.06,.89,.88)+vec3(.032,.003,.053);
            col=mix(dusk,col*vec3(1.03,.94,.89),max(sand,green)*.82);
          }
          // A nearby hole seen across the valley follows the rendered hillside.
          float farGreen=length((vec2(q.x,-q.y)-distantFlag)/vec2(14.,10.));
          col=mix(turf,col,smoothstep(.96,1.04,farGreen));
          if(shore<2.){
            // Disturb only the wet gravel. The measured edge and lie stay put.
            float pebbles=noise(q*1.85)+.4*noise(q*7.4);
            float beach=shore+.68*(pebbles-.7);
            vec3 gravel=mix(vec3(.20,.24,.26),vec3(.83,.74,.62),noise(q*3.));
            gravel*=.77+.27*pebbles;
            col=mix(gravel,col,smoothstep(.22,2.,beach));
            if(shore<0.){
              if(holeId==8 || holeId==17) discard;
              float wave=noise(q*vec2(.44,2.7)+vec2(0.,clock*.58));
              vec3 water=mix(lakeColor(p,clock),vec3(.13,.79,.78),.73*exp(.18*shore));
              if((holeId>=4 && holeId<=7) || holeId==9 || holeId==12){
                float speed=2.6;
                if(holeId==6){
                  speed=q.x<35.?.61:3.8;
                } else if(holeId==7){
                  speed*=smoothstep(-380.,-275.,q.y);
                }
                vec2 run=holeId==9 && q.y>-123. ? vec2(q.y,-q.x) : q;
                vec2 flow=vec2(run.x*.94,run.y*.53-clock*speed);
                float foam=.63*noise(flow+noise(flow*.42)*3.)+.37*noise(flow*vec2(4.8,2.6));
                water=mix(water,vec3(.92,1.,.99),smoothstep(.57,.87,foam)*min(1.,speed*.41));
              }
              col=mix(water,vec3(.83,1.,.97),smoothstep(-.9,-.06,beach-.52*wave));
            }
          }
        #endif
        if(quarry && norm.y<.8){
          vec2 rock=vec2(q.y*.48+q.x*.23,p.y*.86-.04*q.y);
          float strata=noise(rock*vec2(.4,3.));
          float split=step(.85,fract(p.y*.45+.15*strata));
          vec3 granite=mix(vec3(.22,.24,.26),vec3(.76,.62,.48),sun*.58+strata*.3);
          col=mix(col,granite*(.9+.22*fleck-.23*split),1.-smoothstep(.49,.8,norm.y));
        }
        vec3 outCol=haze(col,d);
        #ifdef ALPINE
          vec3 air=holeId>=16?vec3(.57,.42,.48):vec3(.49,.66,.77);
          outCol=mix(col,air,.56*smoothstep(55.,650.,d)*step(0.,shore));
        #endif
        #ifdef USE_SHADOWMAP
          float shadowFactor=1.-getShadowMask();
          outCol=mix(outCol,vec3(.0627,.1569,.2275),.49*shadowFactor);
        #endif
        gl_FragColor=vec4(outCol,1.);
      }`,
  })
  // clearWorld releases shader-owned maps with their terrain material.
  if (limestone) grassMat.map = limestone

  // Split into contiguous Z-band chunks sharing boundary rows (zero seams, full frustum culling).
  const stride = across + 1
  const totalRows = rowCountRef.count
  const chunkRows = 40
  for (let startRow = 0; startRow < totalRows - 1; startRow += chunkRows) {
    const endRow = Math.min(totalRows - 1, startRow + chunkRows)
    const rowsInChunk = endRow - startRow + 1
    const vStart = startRow * stride
    const vCount = rowsInChunk * stride
    const chunkPos = new Float32Array(pos.slice(vStart * 3, (vStart + vCount) * 3))
    const chunkNorm = new Float32Array(fullNormals.slice(vStart * 3, (vStart + vCount) * 3))
    const chunkCut = new Float32Array(cut.slice(vStart * 4, (vStart + vCount) * 4))
    const chunkFaces = []
    for (let r = 1; r < rowsInChunk; r++) {
      const base = r * stride
      for (let i = 1; i <= across; i++) {
        const a = base + i,
          b = a - stride
        chunkFaces.push(a, b, a - 1, a - 1, b, b - 1)
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(chunkPos, 3))
    g.setAttribute('normal', new T.BufferAttribute(chunkNorm, 3))
    if (bank.length) g.setAttribute('bank',new T.Float32BufferAttribute(bank.slice(vStart*2,(vStart+vCount)*2),2))
    g.setAttribute('cut', new T.BufferAttribute(chunkCut, 4))
    g.setIndex(chunkFaces)
    g.computeBoundingSphere()
    g.computeBoundingBox()
    const mesh = addMesh(world, g, grassMat)
    mesh.userData.playingSurface = true
    mesh.receiveShadow = true
  }
  fullGround.dispose()
  return west.length ? rim.concat(west.reverse()) : rim
}

export function granite(world, rim, chart, stacks, plan, clock) {
  const r = random(708)
  const buckets = new Map()
  const getBucket = (z) => {
    const key = Math.floor(z / 75)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { pos: [], faces: [], shade: [] }
      buckets.set(key, bucket)
    }
    return bucket
  }
  const addPoint = (b, x, y, z, c) => {
    b.pos.push(x, y, z)
    b.shade.push(c)
  }
  const joinIn = (b, a, bb, c, d) => b.faces.push(a, bb, d, bb, c, d)
  // Jointed reef. Each block has a tilted cap, a chipped upper bevel and
  // a dark, undercut base. Clusters share the strike of the bedrock.
  function block(x, y, z, w, h, d, angle = 0.45, tilt = 0.057) {
    const bucket = getBucket(z)
    const n = 6,
      base = bucket.pos.length / 3,
      shade = 0.7 + r() * 0.48,
      offset = r() * 0.44
    const edges = Array.from({ length: n }, (_, i) => {
      const a = ((i + offset + r() * 0.23) * TAU) / n
      const dx = Math.cos(a) * w * (0.77 + r() * 0.36),
        dz = Math.sin(a) * d * (0.77 + r() * 0.36)
      return [
        dx * Math.cos(angle) - dz * Math.sin(angle),
        dz * Math.cos(angle) + dx * Math.sin(angle),
        dx * 0.2 + dz * 0.12 + r() * 0.22,
      ]
    })
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < n; i++) {
        const [dx, dz, slope] = edges[i],
          scale = [1.13, 1, 0.68 + r() * 0.25][j]
        const yy = [y - h, y - h * (0.07 + r() * 0.18) + slope, y + slope][j]
        addPoint(
          bucket,
          x + dx * scale + (j - 2) * h * tilt,
          yy,
          z + dz * scale,
          shade * (j === 2 ? 1.15 : 1),
        )
        const a = base + j * n + i,
          bb = base + j * n + ((i + 1) % n)
        if (j) joinIn(bucket, a, bb, bb - n, a - n)
        if (j === 0 && y - h > 0 && i > 0 && i < n - 1) bucket.faces.push(base, bb, a)
        if (j === 2 && i > 0 && i < n - 1) bucket.faces.push(base + 2 * n, a, bb)
      }
    }
    if (y - h < 0.5) chart.mark(x, z, Math.max(w, d))
  }
  // Continuous dark backing between the stepped faces, placed in the segment's Z-band.
  let along = 0
  rim.forEach(([x, y, z], i) => {
    if (!i) return
    const [xx, yy, zz] = rim[i - 1]
    const bucket = getBucket((z + zz) * 0.5)
    const p = bucket.pos.length / 3
    addPoint(bucket, xx, yy, zz, 0.66)
    addPoint(bucket, xx + 0.12, yy - 1, zz, 0.72)
    addPoint(bucket, xx + 1, -2, zz, 0.55)
    const a = p + 3
    addPoint(bucket, x, y, z, 0.66)
    addPoint(bucket, x + 0.12, y - 1, z, 0.72)
    addPoint(bucket, x + 1, -2, z, 0.55)
    joinIn(bucket, p, p + 1, a + 1, a)
    joinIn(bucket, p + 1, p + 2, a + 2, a + 1)
    along += Math.hypot(xx - x, zz - z)
    if (along < 1.25) return
    along = 0
    if (plan?.layout === 'cathedral' && z < -142 && z > -364) {
      chart.mark(x, z)
      return
    }
    const angle = Math.atan2(x - xx, zz - z)
    for (let j = 0; j < 3; j++) {
      const shift = [0, 1.2, 3.1][j] + r() * 0.93
      const px = x + Math.cos(angle) * shift,
        pz = z + Math.sin(angle) * shift
      const top = [y - 0.66 - r() * 1.4, y * (0.32 + r() * 0.48), 0.4 + r() * 3.1][j]
      block(px, top, pz, 1.12 + r() * 2.3, top + 2, 1.12 + r() * 1.94)
    }
    if (r() < 0.45) block(x + 5 + r() * 3, 0.5 + r(), z + r() * 6, 1.2, 3, 1.6)
  })
  function stack(x, z, width, h, n) {
    for (let j = 0; j < n; j++) {
      const a = r() * TAU,
        rad = Math.sqrt(r())
      const y = h * (1 - rad ** 2) * (0.7 + r() * 0.6)
      block(
        x + Math.cos(a) * rad * width,
        y,
        z + Math.sin(a) * rad * width * 0.68,
        width * (0.13 + r() * 0.28),
        y + 3,
        width * (0.11 + r() * 0.22),
      )
    }
  }
  for (const [x, z, w, h] of stacks ?? [
    [13, -32, 8.2, 10],
    [20, -24, 5, 4],
    [14, -45, 7, 8],
    [9, -53, 4, 3],
    [-32, -80, 9, 7],
    [-24, -89, 5, 2.2],
    [32, -101, 5, 3],
    [46, -104, 10, 6],
    [19, -165, 5, 4],
    [55, -188, 8, 5],
    [67, -188, 6, 3],
    [96, -241, 16, 9],
    [77, -217, 28, 11],
    [130, -288, 24, 8],
    [-2, -243, 14, 8],
  ])
    stack(x, z, w, h, Math.ceil(w * 3.6))
  if (plan?.layout === 'glass') {
    for (let i = 0; i < 90; i++) {
      const z = -146 + (r() - 0.5) * 41
      const gap = Math.abs(z + 146) < 7
      const h = gap ? 20 + r() * 4 : 14 + r() * 16
      block((gap ? 65 : 60) + r() * 12, h, z, 4 + r() * 4, h + 2, 3 + r() * 2, 0.2, 0.04)
    }
    for (let j = 0; j < 32; j++) {
      const z = -146 + (r() - 0.5) * 42
      if (Math.abs(z + 146) > 5) block(52 + r() * 14, 1 + 6 * r(), z, 3, 10, 3)
    }
  }
  if (plan?.layout === 'cathedral') {
    // Deep recesses between the crumbling buttresses at the back of the beach.
    for (let n = 134; n < 452; n += 2.4) {
      const x = -49 - 6 * Math.cos(0.05 * n) + Math.max(0, n - 314) * 0.4
      const roof = 34 + 7 * Math.sin(n * 0.063) + r() * 6
      const opening = Math.max(0, 1 - ((n - 218) / 13) ** 2, 1 - ((n - 321) / 11) ** 2)
      block(x - 3, roof, -n, 5 + r() * 3, roof - 3 - 14 * Math.sqrt(opening), 3 + r() * 2, 0.11, 0.026)
      if (!opening) block(x + 1, 7 + r() * 8, -n, 3, 12, 3, 0.38)
    }
    // Three uneven granite ribs. Clear the flight path at (80,14,-386).
    for (let i = -13; i <= 13; i++)
      for (let k = -1; k <= 1; k++) {
        const x = i * 2.55,
          depth = 1 - (x / 34) ** 2
        const top = 30 + 12 * depth + r() * 6
        const underside = 29 * Math.sqrt(Math.max(0, 1 - (x / 21) ** 2))
        block(80 + x, top, -386 + k * 6 + r() * 2, 4 + r() * 2, top - underside + 3 + r() * 2, 6, 0.4, 0.03)
      }
    for (const [x, z] of [
      [60, -375],
      [105, -386],
      [108, -405],
      [59, -402],
    ]) {
      for (let i = 0; i < 19; i++) {
        const y = 7 + 16 * r()
        block(x + r() * 11 - 5, y, z + r() * 14 - 7, 3 + r() * 2, y + 3, 4, 0.2, 0.08)
      }
    }
  }
  if (plan?.layout === 'staircase') {
    for (let i = 0; i < 200; i++) {
      const a = r() * TAU,
        k = Math.sqrt(r()) * 1.16
      const x = 83 + 29 * k * Math.sin(a),
        z = -360 + 21 * k * Math.cos(a)
      const y = 9.7 - k * 1.2 + r() * 1.7
      block(x, y, z, 3 + r() * 3, y + 2, 3 + r() * 3)
    }
    stack(61, -382, 24, 17, 108)
    stack(98, -385, 22, 14, 82)
  }
  if (plan?.impact) {
    const [x, z] = plan.impact
    for (const side of [-1, 1])
      for (let j = 0; j < 42; j++) {
        const d = r() * 27 - 12
        const y = (0.5 + r() * 0.5) * (side > 0 ? 10 - 0.34 * Math.abs(d) : 15 - 0.48 * Math.abs(d))
        block(
          x + d,
          y,
          z + side * (7 + 0.22 * d + 4 * r()),
          1.3 + r() * 2.4,
          y + 3,
          1 + r() * 1.5,
          side * 0.22,
          -0.31,
        )
      }
  }
  const graniteMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { t: clock, slot: { value: new T.Vector2(...(plan?.impact ?? [5000, 5000])) } },
    vertexShader: `
      attribute float shade;
      varying float tint;
      varying vec3 p;
      void main(){
        p=position; tint=shade;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      grain +
      `
      varying float tint;
      varying vec3 p;
      uniform float t;
      uniform vec2 slot;
      void main(){
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        vec3 eye=normalize(cameraPosition-p);
        vec3 light=normalize(vec3(1.,.36,-.5));
        float key=max(dot(n,light),0.);
        vec2 uv=vec2(p.x*.89+p.z,p.y-.23*p.x-.13*p.z);
        float flake=noise(uv*vec2(2.,.5));
        float grit=noise(uv*vec2(7.,10.));
        float split=noise(uv*vec2(1.,6.)+flake*.4);
        float wet=1.-smoothstep(1.,6.,p.y+.97*flake);
        float vein=smoothstep(.79,.94,split)*.12;
        vec3 col=mix(vec3(.088,.144,.194),vec3(.49,.46,.439),.27+.47*n.y);
        col+=vec3(.5,.33,.2)*key;
        col*=tint*(.72+.31*flake+.18*grit);
        col+=vein;
        col*=.74+.27*smoothstep(.2,5.,p.y)+.14*noise(uv*.6);
        col+=vec3(.18,.128,.06)*smoothstep(.79,.88,split)*flake;
        col=mix(col,col*vec3(.36,.50,.65)+vec3(.015,.05,.10),wet);
        float shine=pow(max(0.,dot(n,normalize(eye+light))),26.);
        col+=vec3(.94,.84,.62)*shine*(.13+wet)*grit;
        col+=vec3(.13,.18,.20)*wet*max(0.,n.y);
        col+=vec3(.32,.25,.09)*smoothstep(.66,.84,flake)*smoothstep(6.,11.,p.y)*max(0.,n.y);
        float age=mod(t+2.,9.)-4.;
        float stream=noise(vec2(p.x*.94+p.z*1.3,p.y*.16+t*1.5));
        float spray=(1.-smoothstep(9.,21.,distance(p.xz,slot)))*smoothstep(.24,1.6,age)*(1.-smoothstep(2.,5.,age));
        col=mix(col,vec3(.87,.96,1.),spray*smoothstep(.34,.84,stream+.23*grit));
        gl_FragColor=vec4(haze(col,distance(p,cameraPosition)),1.);
      }`,
  })
  addChunked(world, buckets, graniteMat)
}
