import { blockSize, intToIp, parseCidr, prefixForHosts, prefixToMask, rangeToCidrs, usableHosts } from './ip';

/**
 * Membagi satu blok alamat ke beberapa subnet dengan VLSM.
 *
 * Langkahnya:
 * 1. Tiap kebutuhan diberi blok terkecil yang muat (pangkat 2 >= host + 2).
 * 2. Kebutuhan diurutkan dari blok terbesar ke terkecil.
 * 3. Blok dialokasikan berurutan dari awal network. Karena ukurannya menurun dan
 *    semuanya pangkat 2, setiap blok otomatis selaras dengan batas subnetnya.
 *
 * @param {string} baseCidr  contoh "192.168.10.0/24"
 * @param {{name: string, hosts: number, vlan?: number}[]} needs
 * @param {{slash31?: boolean}} options
 */
export function planVlsm(baseCidr, needs, options = {}) {
  const base = parseCidr(baseCidr);
  if (!base) return { error: 'base', message: 'Blok alamat belum valid. Contoh: 192.168.10.0/24' };

  const baseSize = blockSize(base.prefix);
  const baseEnd = base.network + baseSize;

  const items = [];
  for (const [index, need] of needs.entries()) {
    const hosts = Number(need.hosts);
    if (!Number.isInteger(hosts) || hosts < 1) {
      return { error: 'hosts', index, message: `Jumlah host untuk "${need.name || `baris ${index + 1}`}" harus bilangan bulat ≥ 1.` };
    }
    const prefix = prefixForHosts(hosts, options);
    if (prefix === null || prefix < base.prefix) {
      return { error: 'too-big', index, message: `"${need.name || `Baris ${index + 1}`}" butuh ${hosts} host, lebih besar dari blok ${baseCidr}.` };
    }
    items.push({ ...need, hosts, index, prefix });
  }

  // Urutkan dari blok terbesar; kalau sama besar, ikuti urutan input.
  const sorted = [...items].sort((a, b) => a.prefix - b.prefix || a.index - b.index);

  let cursor = base.network;
  const subnets = [];
  for (const it of sorted) {
    const size = blockSize(it.prefix);
    if (cursor + size > baseEnd) {
      const used = cursor - base.network;
      return {
        error: 'full',
        index: it.index,
        message: `Ruang alamat habis di "${it.name || `baris ${it.index + 1}`}". Terpakai ${used} dari ${baseSize} alamat.`,
      };
    }
    const network = cursor;
    const broadcast = cursor + size - 1;
    const usable = usableHosts(it.prefix);
    const first = it.prefix >= 31 ? network : network + 1;
    const last = it.prefix >= 31 ? broadcast : broadcast - 1;
    subnets.push({
      name: it.name,
      vlan: it.vlan,
      index: it.index,
      hosts: it.hosts,
      prefix: it.prefix,
      size,
      network: intToIp(network),
      networkInt: network,
      broadcast: it.prefix >= 31 ? null : intToIp(broadcast),
      mask: prefixToMask(it.prefix),
      first: intToIp(first),
      last: intToIp(last),
      usable,
      wasted: usable - it.hosts,
    });
    cursor += size;
  }

  const used = cursor - base.network;
  return {
    base: { cidr: `${intToIp(base.network)}/${base.prefix}`, network: base.network, prefix: base.prefix, size: baseSize },
    subnets,
    used,
    free: rangeToCidrs(cursor, baseEnd).map((c) => ({ ...c, cidr: `${intToIp(c.network)}/${c.prefix}`, size: blockSize(c.prefix) })),
    utilization: used / baseSize,
  };
}
