// Only the local dev server and explicit local build can enable these features.
export function localFeatures(mode, env = process.env) {
  const local = mode === 'development' || mode === 'laptop'
  return {
    lan: local && env.ASTRALINKS_LAN !== '0',
    builder: local && env.ASTRALINKS_BUILDER !== '0',
  }
}
