// Menyimpan rencana di bagian # pada URL, supaya bisa dibagikan sebagai link.

export const PRESETS = {
  kantor: {
    base: '192.168.10.0/24',
    rows: [
      { name: 'Staf', hosts: 50, vlan: 10 },
      { name: 'Tamu', hosts: 25, vlan: 40 },
      { name: 'Keuangan', hosts: 20, vlan: 20 },
      { name: 'Server', hosts: 10, vlan: 30 },
      { name: 'Link ke ISP', hosts: 2, vlan: '' },
    ],
  },
  cabang: {
    base: '10.20.0.0/22',
    rows: [
      { name: 'Lantai 1', hosts: 200, vlan: 11 },
      { name: 'Lantai 2', hosts: 120, vlan: 12 },
      { name: 'CCTV', hosts: 60, vlan: 50 },
      { name: 'Wi-Fi tamu', hosts: 100, vlan: 60 },
      { name: 'Link R1-R2', hosts: 2, vlan: '' },
      { name: 'Link R2-R3', hosts: 2, vlan: '' },
    ],
  },
};

export function encodeState(state) {
  const json = JSON.stringify({
    b: state.base,
    r: state.rows.map((r) => [r.name, r.hosts, r.vlan]),
    o: state.slash31 ? 1 : 0,
  });
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeState(hash) {
  try {
    const raw = hash.replace(/^#/, '');
    if (!raw) return null;
    const json = decodeURIComponent(escape(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))));
    const d = JSON.parse(json);
    if (typeof d.b !== 'string' || !Array.isArray(d.r)) return null;
    return {
      base: d.b,
      rows: d.r.slice(0, 64).map(([name, hosts, vlan]) => ({ name: String(name ?? ''), hosts: hosts ?? '', vlan: vlan ?? '' })),
      slash31: d.o === 1,
    };
  } catch {
    return null;
  }
}
