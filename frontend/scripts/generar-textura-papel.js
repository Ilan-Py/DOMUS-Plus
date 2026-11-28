// Genera assets/textura-cartulina.png: un tile de 256 × 256 px que se repite sin costura, con la textura de una
// cartulina (puntitos de grano y fibras cortas, oscuras y claras) sobre fondo transparente. Se pone encima del color
// de los banners con opacidad baja (components/TexturaPapel.js).
//
// Es determinístico (misma semilla → mismo archivo) y no usa dependencias: escribe el PNG a mano con zlib.
//   node scripts/generar-textura-papel.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const LADO = 256;
const SEMILLA = 20261128;

// PRNG chico y repetible (mulberry32).
function prng(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = prng(SEMILLA);
const entre = (a, b) => a + azar() * (b - a);

// RGBA, todo transparente al principio.
const px = new Uint8Array(LADO * LADO * 4);
const TINTA = [92, 67, 48]; // marrón cálido (fibra oscura)
const LUZ = [255, 253, 249]; // cartulina (fibra clara)

// Pinta un punto mezclando con lo que ya hay (las coordenadas dan la vuelta: el tile no tiene costura).
function punto(x, y, color, alfa) {
  const xi = ((Math.round(x) % LADO) + LADO) % LADO;
  const yi = ((Math.round(y) % LADO) + LADO) % LADO;
  const i = (yi * LADO + xi) * 4;
  const a0 = px[i + 3] / 255;
  const a1 = alfa / 255;
  const a = a1 + a0 * (1 - a1);
  if (a === 0) return;
  for (let c = 0; c < 3; c += 1) px[i + c] = Math.round((color[c] * a1 + px[i + c] * a0 * (1 - a1)) / a);
  px[i + 3] = Math.round(a * 255);
}

// 1) Grano: puntitos sueltos, la mayoría oscuros.
for (let n = 0; n < LADO * LADO * 0.07; n += 1) {
  const claro = azar() < 0.3;
  punto(entre(0, LADO), entre(0, LADO), claro ? LUZ : TINTA, claro ? entre(30, 70) : entre(8, 26));
}

// 2) Fibras: trazos cortos y apenas curvos, como las fibras de la pulpa de una cartulina.
function fibra(claro) {
  let x = entre(0, LADO);
  let y = entre(0, LADO);
  let angulo = entre(0, Math.PI * 2);
  const largo = entre(6, 30);
  const alfa = claro ? entre(40, 85) : entre(12, 30);
  for (let s = 0; s < largo; s += 0.6) {
    punto(x, y, claro ? LUZ : TINTA, alfa * (1 - Math.abs(s / largo - 0.5))); // más fina en las puntas
    angulo += entre(-0.18, 0.18);
    x += Math.cos(angulo) * 0.6;
    y += Math.sin(angulo) * 0.6;
  }
}
for (let n = 0; n < 90; n += 1) fibra(false);
for (let n = 0; n < 60; n += 1) fibra(true);

// --- PNG (RGBA 8 bits, sin entrelazado) ---
function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function bloque(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(LADO, 0);
ihdr.writeUInt32BE(LADO, 4);
ihdr[8] = 8; // bits por canal
ihdr[9] = 6; // RGBA
const filas = Buffer.alloc(LADO * (LADO * 4 + 1));
for (let y = 0; y < LADO; y += 1) {
  filas[y * (LADO * 4 + 1)] = 0; // sin filtro
  Buffer.from(px.buffer, y * LADO * 4, LADO * 4).copy(filas, y * (LADO * 4 + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloque('IHDR', ihdr),
  bloque('IDAT', zlib.deflateSync(filas, { level: 9 })),
  bloque('IEND', Buffer.alloc(0)),
]);
const destino = path.join(__dirname, '..', 'assets', 'textura-cartulina.png');
fs.writeFileSync(destino, png);
console.log(`${destino}: ${(png.length / 1024).toFixed(1)} KB`);
