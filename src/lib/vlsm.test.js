import { describe, expect, it } from 'vitest';
import { parseCidr, prefixForHosts, rangeToCidrs, intToIp } from './ip';
import { planVlsm } from './vlsm';
import { consoleTranscript, dhcpConfig, routerConfig, switchConfig, toCiscoName, toCsv } from './cisco';

describe('ip', () => {
  it('menormalkan alamat ke network-nya', () => {
    const c = parseCidr('192.168.10.77/26');
    expect(intToIp(c.network)).toBe('192.168.10.64');
    expect(c.prefix).toBe(26);
  });

  it('menolak input yang salah', () => {
    expect(parseCidr('192.168.1.300/24')).toBeNull();
    expect(parseCidr('10.0.0.0/33')).toBeNull();
    expect(parseCidr('halo')).toBeNull();
  });

  it('memilih prefix terkecil yang muat', () => {
    expect(prefixForHosts(50)).toBe(26); // 64 alamat, 62 host
    expect(prefixForHosts(62)).toBe(26);
    expect(prefixForHosts(63)).toBe(25);
    expect(prefixForHosts(2)).toBe(30);
    expect(prefixForHosts(2, { slash31: true })).toBe(31);
  });

  it('memecah sisa ruang menjadi blok CIDR selaras', () => {
    const start = parseCidr('192.168.10.116/32').network;
    const end = parseCidr('192.168.11.0/32').network;
    expect(rangeToCidrs(start, end).map((c) => `${intToIp(c.network)}/${c.prefix}`)).toEqual([
      '192.168.10.116/30',
      '192.168.10.120/29',
      '192.168.10.128/25',
    ]);
  });
});

describe('planVlsm', () => {
  const needs = [
    { name: 'Server', hosts: 10, vlan: 30 },
    { name: 'Staf', hosts: 50, vlan: 10 },
    { name: 'Link R1-R2', hosts: 2 },
    { name: 'Keuangan', hosts: 20, vlan: 20 },
  ];

  it('mengalokasikan dari kebutuhan terbesar', () => {
    const plan = planVlsm('192.168.10.0/24', needs);
    expect(plan.subnets.map((s) => `${s.name} ${s.network}/${s.prefix}`)).toEqual([
      'Staf 192.168.10.0/26',
      'Keuangan 192.168.10.64/27',
      'Server 192.168.10.96/28',
      'Link R1-R2 192.168.10.112/30',
    ]);
    expect(plan.used).toBe(116);
    expect(plan.free.map((f) => f.cidr)).toEqual(['192.168.10.116/30', '192.168.10.120/29', '192.168.10.128/25']);
  });

  it('menghitung host terpakai dan terbuang', () => {
    const staf = planVlsm('192.168.10.0/24', needs).subnets[0];
    expect(staf).toMatchObject({ first: '192.168.10.1', last: '192.168.10.62', broadcast: '192.168.10.63', usable: 62, wasted: 12 });
  });

  it('memberi tahu kalau ruang alamat habis', () => {
    const plan = planVlsm('192.168.10.0/26', [{ name: 'A', hosts: 30 }, { name: 'B', hosts: 30 }, { name: 'C', hosts: 2 }]);
    expect(plan.error).toBe('full');
  });

  it('menolak kebutuhan yang lebih besar dari blok', () => {
    expect(planVlsm('10.0.0.0/28', [{ name: 'Besar', hosts: 100 }]).error).toBe('too-big');
  });

  it('menolak jumlah host yang tidak valid', () => {
    expect(planVlsm('10.0.0.0/24', [{ name: 'X', hosts: 0 }]).error).toBe('hosts');
  });

  it('memakai /31 untuk link kalau diminta', () => {
    const plan = planVlsm('10.0.0.0/30', [{ name: 'L1', hosts: 2 }, { name: 'L2', hosts: 2 }], { slash31: true });
    expect(plan.subnets.map((s) => `${s.network}/${s.prefix}`)).toEqual(['10.0.0.0/31', '10.0.0.2/31']);
    expect(plan.subnets[0].broadcast).toBeNull();
  });
});

describe('cisco', () => {
  const plan = planVlsm('192.168.10.0/24', [
    { name: 'Staf Kantor', hosts: 50, vlan: 10 },
    { name: 'Link R1-R2', hosts: 2 },
  ]);

  it('membuat nama yang aman untuk IOS', () => {
    expect(toCiscoName('Staf Kantor', 'X')).toBe('STAF_KANTOR');
    expect(toCiscoName('  ', 'VLAN10')).toBe('VLAN10');
  });

  it('membuat subinterface router-on-a-stick', () => {
    const cfg = routerConfig(plan);
    expect(cfg).toContain('interface GigabitEthernet0/0.10');
    expect(cfg).toContain(' encapsulation dot1Q 10');
    expect(cfg).toContain(' ip address 192.168.10.1 255.255.255.192');
    expect(cfg).toContain('! Link LINK_R1_R2: 192.168.10.64/30');
  });

  it('membuat VLAN di switch dan pool DHCP', () => {
    expect(switchConfig(plan)).toContain('vlan 10\n name STAF_KANTOR');
    const dhcp = dhcpConfig(plan, { dns: '8.8.8.8' });
    expect(dhcp).toContain('ip dhcp pool STAF_KANTOR');
    expect(dhcp).toContain(' network 192.168.10.0 255.255.255.192');
    expect(dhcp).toContain(' dns-server 8.8.8.8');
    expect(dhcp).not.toContain('LINK');
  });

  it('mengekspor CSV', () => {
    const csv = toCsv(plan).split('\n');
    expect(csv[0]).toMatch(/^Nama,VLAN/);
    expect(csv[1]).toContain('Staf Kantor,10,50,192.168.10.0,/26');
  });
});

describe('consoleTranscript', () => {
  it('menampilkan prompt sesuai mode IOS', () => {
    const cfg = ['interface Gi0/0', ' no shutdown', '!', 'interface Gi0/0.10', ' encapsulation dot1Q 10', 'vlan 10', ' name STAF', 'ip dhcp pool STAF', ' network 10.0.0.0 255.255.255.0'].join('\n');
    const t = consoleTranscript(cfg, 'R1');
    const p = (text) => t.find((l) => l.text === text).prompt;
    expect(t[0]).toEqual({ prompt: 'R1#', text: 'configure terminal' });
    expect(p('no shutdown')).toBe('R1(config-if)#');
    expect(p('!')).toBe('R1(config-if)#');
    expect(p('interface Gi0/0.10')).toBe('R1(config-if)#');
    expect(p('encapsulation dot1Q 10')).toBe('R1(config-subif)#');
    expect(p('name STAF')).toBe('R1(config-vlan)#');
    expect(p('network 10.0.0.0 255.255.255.0')).toBe('R1(dhcp-config)#');
    expect(t.at(-2)).toEqual({ prompt: 'R1(dhcp-config)#', text: 'end' });
  });
});
