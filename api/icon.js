// Ícone PWA gerado em runtime (PNG 192/512) para o repo ficar só com texto.
// Desenho: 3 colunas Kanban sobre fundo escuro do dashboard.
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function pixel(x, y, size) {
  const bg = [15, 23, 42], panel = [30, 41, 59];
  const cols = [[56, 189, 248], [52, 211, 153], [251, 191, 36]];
  const heights = [0.72, 0.52, 0.62];
  const m = size * 0.14, gap = size * 0.06, w = (size - 2 * m - 2 * gap) / 3;
  for (let i = 0; i < 3; i++) {
    const x0 = m + i * (w + gap), y0 = size - m - size * heights[i];
    if (x >= x0 && x < x0 + w && y >= y0 && y < size - m) {
      const border = Math.max(2, size / 64);
      if (x < x0 + border || x >= x0 + w - border || y < y0 + border || y >= size - m - border) return cols[i];
      const rel = (y - y0) / size;
      const card = Math.floor((rel - 0.04) / 0.13);
      if (rel > 0.04 && card >= 0 && card < 3 && (rel - 0.04) % 0.13 < 0.08
          && x > x0 + size * 0.03 && x < x0 + w - size * 0.03) return cols[i];
      return panel;
    }
  }
  return bg;
}

function makePng(size) {
  const raw = Buffer.alloc(size * (1 + size * 3));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y, size);
      raw[o++] = r; raw[o++] = g; raw[o++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = (req, res) => {
  const size = req.query && req.query.size === '512' ? 512 : 192;
  const png = makePng(size);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.end(png);
};
module.exports.makePng = makePng;
