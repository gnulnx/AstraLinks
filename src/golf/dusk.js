// Sky and distant water share the same band of warm haze. This keeps the
// edge of the finite water mesh invisible at both tee and flyover heights.
export const duskHorizon = `
  uniform vec2 sunOffset;
  vec3 sunset(vec3 ray,vec3 color) {
    float radius=length(ray-normalize(vec3(sunOffset,-1.)));
    float halo=exp(-24.*radius);
    color+=vec3(.46,.36,.138)*halo;
    return mix(color,vec3(1.,.975,.80),1.-smoothstep(.017,.020,radius));
  }
  vec3 horizon(vec3 ray) {
    float gleam = max(0.,dot(normalize(ray.xz), normalize(vec2(sunOffset.x,-1.))));
    return mix(vec3(.85,.59,.58), vec3(1.,.80,.53), pow(gleam,5.))
         + vec3(.065,.089,.09)*pow(gleam,84.);
  }
`

export function eveningSky(material, sunOffset) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sunOffset = sunOffset
    shader.vertexShader =
      'varying vec3 dome;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      dome=position;
    `,
      )
    shader.fragmentShader =
      duskHorizon +
      'varying vec3 dome;\n' +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        `
        #include <colorspace_fragment>
        vec3 ray=normalize(dome);
        float alt=ray.y;
        vec3 light=normalize(vec3(sunOffset,-1.));
        float distanceToSun=length(ray-light);
        // Keep the painted highlights distinct from violet cloud shadows.
        vec3 source=gl_FragColor.rgb;
        float luma=dot(source,vec3(.27,.57,.16));
        float bank=smoothstep(.24,.94,luma);
        vec3 cloud=mix(vec3(.22,.19,.36),vec3(1.,.66,.43),bank);
        cloud+=vec3(.15,.24,.22)*smoothstep(.82,.985,luma);
        cloud+=.35*(source-vec3(luma));
        cloud=mix(cloud,vec3(.22,.21,.40),smoothstep(.24,.8,alt));
        vec3 air=horizon(ray);
        float haze=smoothstep(-.008,.09,alt);
        vec3 sky=mix(air,cloud,haze);
        sky+=vec3(.31,.115,.012)*exp(-4.1*distanceToSun)*haze;
        gl_FragColor.rgb=sunset(ray,sky);
      `,
      )
  }
}
