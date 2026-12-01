// Utilitas alamat IPv4. Alamat disimpan sebagai bilangan 32-bit tak bertanda.

export const ipToInt = (ip) => ip.split('.').reduce((acc, o) => acc * 256 + Number(o), 0);

export const intToIp = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

export function isIp(text) {
  const parts = String(text).trim().split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

export const prefixToMask = (prefix) => intToIp(prefix === 0 ? 0 : 2 ** 32 - 2 ** (32 - prefix));

export const blockSize = (prefix) => 2 ** (32 - prefix);

// "192.168.10.7/24" -> { network: <int 192.168.10.0>, prefix: 24 }, atau null kalau tidak valid.
export function parseCidr(text) {
  const m = String(text).trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})$/);
  if (!m || !isIp(m[1])) return null;
  const prefix = Number(m[2]);
  if (prefix > 32) return null;
  const size = blockSize(prefix);
  const network = Math.floor(ipToInt(m[1]) / size) * size;
  return { network, prefix };
}

// Ukuran blok terkecil (pangkat 2) yang muat untuk `hosts` host + network + broadcast.
export function prefixForHosts(hosts, { slash31 = false } = {}) {
  if (slash31 && hosts <= 2) return 31; // link point-to-point, RFC 3021
  const needed = hosts + 2;
  let prefix = 32;
  while (prefix > 0 && blockSize(prefix) < needed) prefix -= 1;
  return blockSize(prefix) < needed ? null : prefix;
}

// Host yang bisa dipakai dalam satu blok.
export function usableHosts(prefix) {
  if (prefix === 32) return 1;
  if (prefix === 31) return 2;
  return blockSize(prefix) - 2;
}

// Pecah rentang [start, end) menjadi blok CIDR sebesar mungkin yang selaras.
export function rangeToCidrs(start, end) {
  const out = [];
  let cur = start;
  while (cur < end) {
    let prefix = 32;
    while (prefix > 0) {
      const size = blockSize(prefix - 1);
      if (cur % size !== 0 || cur + size > end) break;
      prefix -= 1;
    }
    out.push({ network: cur, prefix });
    cur += blockSize(prefix);
  }
  return out;
}
