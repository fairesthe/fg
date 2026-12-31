// noise --------------------
export function hash_2d(x, y, seed) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123
  return n - Math.floor(n)
}

function smoothstep(t) {
  return t * t * (3 - 2 * t)
}

function value_noise(x, y, seed) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = smoothstep(x - ix)
  const fy = smoothstep(y - iy)

  const a = hash_2d(ix, iy, seed)
  const b = hash_2d(ix + 1, iy, seed)
  const c = hash_2d(ix, iy + 1, seed)
  const d = hash_2d(ix + 1, iy + 1, seed)

  const top = a + (b - a) * fx
  const bottom = c + (d - c) * fx
  return top + (bottom - top) * fy
}

export function fbm(x, y, seed) {
  let value = 0
  let amp = 0.5
  let freq = 1
  let norm = 0

  for (let i = 0; i < 3; i++) {
    value += value_noise(x * freq, y * freq, seed + i * 19.3) * amp
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return value / norm
}
