// 40 beats at 120 bpm. Synthesize the complete stereo mix without samples.
import fs from 'node:fs'
const sr = 48000,
  N = 20 * sr,
  left = new Float32Array(N),
  right = new Float32Array(N)
let seed = 1682
const noise = () => 2 * ((seed = (seed * 16807) % 2147483647) / 2147483647) - 1
const sin = (x) => Math.sin(2 * Math.PI * x),
  hz = (n) => 440 * 2 ** ((n - 69) / 12)
function hit(time, len, vol, fn, pan = 0) {
  const start = Math.round(time * sr)
  for (let j = 0; j < len * sr && start + j < N; j++) {
    let t = j / sr,
      v = vol * fn(t, t / len) * Math.min(1, j / 35, (len - t) * 150)
    left[j + start] += v * (1 - pan)
    right[j + start] += v * (1 + pan)
  }
}
function hat(t, len, vol) {
  let last = 0
  hit(
    t,
    len,
    vol,
    (x, u) => {
      let z = noise(),
        y = z - last
      last = z
      return y * Math.exp(-5 * u)
    },
    noise() * 0.48,
  )
}
function kick(t, v = 1) {
  hit(
    t,
    0.39,
    v * 0.81,
    (x) =>
      Math.tanh(1.68 * sin(49 * x + 2.7 * (1 - Math.exp(-x * 42)))) * Math.exp(-10 * x) +
      noise() * 0.18 * Math.exp(-410 * x),
  )
}
function clap(t) {
  hit(t, 0.23, 0.3, (x) => (noise() * 0.8 + 0.5 * sin(184 * x) * Math.exp(-x * 19)) * Math.exp(-17 * x))
  for (let k = 0; k < 3; k++) hat(t + k * 0.009, 0.065, 0.2)
}
function bass(t, n, len) {
  let h = hz(n)
  hit(
    t,
    len,
    0.44,
    (x, u) =>
      Math.min(x * 195, 1, (1 - u) * 6) *
      Math.exp(-u * 0.85) *
      Math.tanh(
        1.6 * sin(h * x + 0.09 * Math.exp(-60 * x)) +
          0.63 * sin(2 * h * x) +
          0.35 * sin(3 * h * x) * Math.exp(-x * 11),
      ),
  )
}
function key(t, n, len, v, pan = 0) {
  const h = hz(n)
  hit(
    t,
    len,
    v,
    (x, u) =>
      Math.min(1, x * 220) *
      Math.exp(-u * 3.2) *
      (sin(h * x + 0.35 * sin(2 * h * x) * Math.exp(-13 * x)) +
        0.31 * sin(h * 2.004 * x) +
        0.15 * sin(h * 3 * x)),
    pan,
  )
}
const roots = [29, 29, 32, 34, 36, 29, 32, 34, 36, 29]
const chords = [
  [60, 63, 68, 70],
  [60, 63, 68, 70],
  [60, 63, 67, 70],
  [62, 65, 68, 72],
  [64, 67, 70, 73],
]
for (let bar = 0; bar < 10; bar++) {
  let t = bar * 2,
    r = roots[bar]
  for (let j = 0; j < 16; j++) {
    if (bar === 9 && j >= 8) break
    const x = t + j * 0.125 + (j % 2 ? 0.013 : 0)
    if ([0, 6, 10].includes(j) || (j === 12 && bar % 2)) kick(x, j === 10 ? 0.72 : 1)
    if (j === 4 || j === 12) clap(x)
    if (j % 2 === 0 || j === 15 || j === 7) hat(x, j === 14 ? 0.25 : 0.073, j % 4 === 2 ? 0.13 : 0.06)
    if ([0, 3, 6, 9, 11, 14].includes(j))
      bass(
        x,
        r + ({ 3: 12, 9: 7, 11: 12, 14: bar % 2 ? 10 : 7 }[j] || 0),
        j === 0 ? 0.32 : j === 6 ? 0.27 : 0.115,
      )
    if ([2, 7, 10, 13].includes(j))
      chords[bar % 5].forEach((n, k) =>
        key(x + k * 0.006, n, j === 7 ? 0.39 : 0.19, 0.097, k % 2 ? 0.33 : -0.33),
      )
  }
}
for (let start of [3, 8.5, 13, 17]) {
  ;[72, 75, 77, 80, 77, 75].forEach((n, i) => {
    let time = start + [0, 0.19, 0.375, 0.75, 1.13, 1.25][i]
    key(time, n, 0.36, 0.179, -0.13)
    key(time + 0.25, n, 0.34, 0.049, 0.56)
  })
}
for (let i = 0; i < 7; i++)
  key(6.16 + i * 0.105, 72 + [0, 3, 5, 7, 10, 12, 15][i], 0.21, 0.12, i * 0.09 - 0.32)
for (const x of [3, 5.5, 8.5, 11, 13, 15, 17]) {
  let z = 0
  hit(
    x - 0.31,
    0.46,
    0.29,
    (t, u) => {
      z = 0.76 * z + 0.24 * noise()
      return z * Math.exp(-((u - 0.67) ** 2) * 35) + sin(80 * t + 390 * t * t) * 0.26 * Math.sin(Math.PI * u)
    },
    0.2,
  )
  hit(x, 0.16, 0.26, (t) => sin(69 * t + 4 * (1 - Math.exp(-28 * t))) * Math.exp(-t * 18))
}
hat(0, 2.5, 0.065)
kick(19)
bass(19, 29, 0.75)
;[53, 60, 63, 68, 72, 77].forEach((n, k) => key(19 + k * 0.012, n, 1, 0.15, k % 2 ? 0.36 : -0.36))
const buf = Buffer.alloc(44 + 4 * N)
buf.write('RIFF')
buf.writeUInt32LE(buf.length - 8, 4)
buf.write('WAVEfmt ', 8)
;[16, 0, 1, 2, 48000, 0, 60928, 2, 4, 16].forEach((n, i) => buf.writeUInt16LE(n, 16 + i * 2))
buf.write('data', 36)
buf.writeUInt32LE(4 * N, 40)
for (let i = 0; i < N; i++)
  for (let ch = 0; ch < 2; ch++)
    buf.writeInt16LE(
      Math.round(29000 * Math.tanh((ch ? right : left)[i] * 1.31) * Math.min(1, (N - i) / 7200)),
      44 + i * 4 + 2 * ch,
    )
fs.writeFileSync(new URL('./assets/club.wav', import.meta.url), buf)
