// Membuat konfigurasi Cisco IOS dari hasil VLSM.
// Subnet yang punya VLAN dianggap LAN: dapat subinterface, VLAN di switch, dan pool DHCP.
// Subnet tanpa VLAN dianggap link antar-router dan hanya dicantumkan sebagai komentar.

export const toCiscoName = (name, fallback) =>
  (String(name || fallback).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || fallback);

const lans = (plan) => plan.subnets.filter((s) => Number.isInteger(s.vlan) && s.vlan > 0);
const links = (plan) => plan.subnets.filter((s) => !(Number.isInteger(s.vlan) && s.vlan > 0));

export function routerConfig(plan, { parent = 'GigabitEthernet0/0' } = {}) {
  const out = [`! Router-on-a-stick: ${plan.base.cidr}`, `interface ${parent}`, ' no shutdown', '!'];
  for (const s of lans(plan)) {
    out.push(
      `interface ${parent}.${s.vlan}`,
      ` description ${toCiscoName(s.name, `VLAN${s.vlan}`)}`,
      ` encapsulation dot1Q ${s.vlan}`,
      ` ip address ${s.first} ${s.mask}`,
      '!',
    );
  }
  for (const s of links(plan)) {
    out.push(`! Link ${toCiscoName(s.name, 'LINK')}: ${s.network}/${s.prefix}, host ${s.first} - ${s.last}`);
  }
  return out.join('\n');
}

export function switchConfig(plan, { trunk = 'GigabitEthernet0/1' } = {}) {
  const out = [];
  for (const s of lans(plan)) out.push(`vlan ${s.vlan}`, ` name ${toCiscoName(s.name, `VLAN${s.vlan}`)}`, '!');
  if (out.length) out.push(`interface ${trunk}`, ' switchport mode trunk', '!');
  return out.join('\n') || '! Belum ada subnet dengan VLAN.';
}

export function dhcpConfig(plan, { dns = '1.1.1.1' } = {}) {
  const out = [];
  for (const s of lans(plan)) {
    if (s.prefix >= 30) continue; // terlalu kecil untuk pool DHCP
    out.push(`ip dhcp excluded-address ${s.first}`);
  }
  if (out.length) out.push('!');
  for (const s of lans(plan)) {
    if (s.prefix >= 30) continue;
    out.push(
      `ip dhcp pool ${toCiscoName(s.name, `VLAN${s.vlan}`)}`,
      ` network ${s.network} ${s.mask}`,
      ` default-router ${s.first}`,
      ` dns-server ${dns}`,
      '!',
    );
  }
  return out.join('\n') || '! Belum ada subnet LAN (dengan VLAN) yang cukup besar untuk DHCP.';
}

export function toCsv(plan) {
  const head = ['Nama', 'VLAN', 'Host diminta', 'Network', 'Prefix', 'Subnet mask', 'Host pertama', 'Host terakhir', 'Broadcast', 'Host terpakai', 'Terbuang'];
  const rows = plan.subnets.map((s) => [
    s.name, s.vlan ?? '', s.hosts, s.network, `/${s.prefix}`, s.mask, s.first, s.last, s.broadcast ?? '-', s.usable, s.wasted,
  ]);
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
