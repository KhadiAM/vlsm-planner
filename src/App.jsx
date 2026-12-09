import { useEffect, useState } from 'react';
import { planVlsm } from './lib/vlsm';
import { dhcpConfig, routerConfig, switchConfig, toCsv } from './lib/cisco';
import { PRESETS, decodeState, encodeState } from './lib/share';

const REPO = 'https://github.com/KhadiAM/vlsm-planner';
const AUTHOR = 'https://khadiam.netlify.app';

let nextId = 1;
const withIds = (rows) => rows.map((r) => ({ id: nextId++, name: r.name, hosts: String(r.hosts ?? ''), vlan: String(r.vlan ?? '') }));

function initialState() {
  const fromUrl = decodeState(window.location.hash);
  const s = fromUrl ?? { ...PRESETS.kantor, slash31: false };
  return { base: s.base, rows: withIds(s.rows), slash31: Boolean(s.slash31) };
}

const validVlan = (v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 4094);

function useCopied() {
  const [key, setKey] = useState(null);
  const copy = async (k, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setKey(k);
      setTimeout(() => setKey((cur) => (cur === k ? null : cur)), 1600);
    } catch {
      /* clipboard diblokir */
    }
  };
  return [key, copy];
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// Setiap subnet dapat warna sendiri, dipakai di peta, legenda, dan tabel.
const COLORS = ['#5da9e9', '#f2a93b', '#7cc47f', '#d48ad0', '#ef8a62', '#9ea7f5'];
const colorOf = (i) => COLORS[i % COLORS.length];

/* ---------- Pewarnaan sintaks konfigurasi IOS ---------- */

const KEYWORDS = /^(\s*)(interface|ip|no|encapsulation|description|vlan|name|switchport|network|default-router|dns-server)\b/;

function ConfigLine({ line }) {
  if (line.startsWith('!')) return <span className="text-dim">{line}</span>;
  const m = line.match(KEYWORDS);
  const rest = m ? line.slice(m[0].length) : line;
  const parts = rest.split(/(\d{1,3}(?:\.\d{1,3}){3})/g);
  return (
    <>
      {m && (
        <>
          {m[1]}
          <span className="text-kw">{m[2]}</span>
        </>
      )}
      {parts.map((p, i) => (i % 2 ? <span key={i} className="text-ip">{p}</span> : p))}
    </>
  );
}

/* ---------- Aplikasi ---------- */

export default function App() {
  const [state, setState] = useState(initialState);
  const [parent, setParent] = useState('GigabitEthernet0/0');
  const [dns, setDns] = useState('1.1.1.1');
  const [tab, setTab] = useState('router');
  const [copied, copy] = useCopied();

  const { base, rows, slash31 } = state;
  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const setRow = (id, patch) => set({ rows: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  const active = rows.filter((r) => r.name.trim() || r.hosts !== '');
  const plan = planVlsm(
    base,
    active.map((r) => ({
      name: r.name.trim(),
      hosts: r.hosts === '' ? NaN : Number(r.hosts),
      vlan: r.vlan !== '' && validVlan(r.vlan) ? Number(r.vlan) : undefined,
    })),
    { slash31 },
  );
  const errorRowId = plan.error && plan.index !== undefined ? active[plan.index]?.id : null;

  const vlanCounts = rows.reduce((m, r) => (r.vlan ? m.set(r.vlan, (m.get(r.vlan) ?? 0) + 1) : m), new Map());
  const dupVlan = [...vlanCounts].filter(([, n]) => n > 1).map(([v]) => v);

  // Simpan rencana di URL agar bisa dibagikan.
  useEffect(() => {
    window.history.replaceState(null, '', `#${encodeState({ base, rows, slash31 })}`);
  }, [base, rows, slash31]);

  const configs = !plan.error && {
    router: routerConfig(plan, { parent }),
    switch: switchConfig(plan),
    dhcp: dhcpConfig(plan, { dns }),
  };
  const hostname = { router: 'R1', switch: 'SW1', dhcp: 'R1' }[tab];

  const summary = !plan.error && [
    `${plan.subnets.length} subnet`,
    `${Math.round(plan.utilization * 100)}% terpakai`,
    `sisa ${plan.base.size - plan.used} alamat`,
  ];

  return (
    <div className="min-h-screen">
      {/* ---------- Judul ---------- */}
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-end justify-between gap-x-8 gap-y-3 px-4 py-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">VLSM Planner</h1>
            <p className="mt-1 max-w-2xl text-sm text-dim">
              Bagi satu blok IPv4 ke beberapa subnet sesuai jumlah host, lalu salin konfigurasinya ke router dan switch Cisco.
            </p>
          </div>
          <nav className="flex gap-5 text-sm text-dim">
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-text hover:underline">
              Kode sumber
            </a>
            <a href={AUTHOR} target="_blank" rel="noreferrer" className="hover:text-text hover:underline">
              Khadi Akbar Mulyadi
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1400px] gap-4 p-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
        {/* ---------- Kebutuhan ---------- */}
        <section className="pane h-fit" aria-labelledby="req">
          <h2 id="req" className="pane-title">
            Kebutuhan
          </h2>
          <div className="p-4">
            <label className="block text-sm">
              <span className="text-dim">Blok alamat</span>
              <input
                className="cell mt-1 font-mono text-base text-amber"
                value={base}
                onChange={(e) => set({ base: e.target.value })}
                aria-invalid={plan.error === 'base'}
                spellCheck={false}
                placeholder="192.168.10.0/24"
              />
            </label>

            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-dim">
                <tr>
                  <th className="w-4 font-normal" />
                  <th className="pb-1 font-normal">Bagian</th>
                  <th className="w-[4.5rem] pb-1 font-normal">Host</th>
                  <th className="w-16 pb-1 font-normal">VLAN</th>
                  <th className="w-6 font-normal" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const placed = plan.subnets?.findIndex((s) => s.index === active.indexOf(r));
                  return (
                    <tr key={r.id}>
                      <td className="py-1">
                        <span
                          aria-hidden
                          className="block h-2.5 w-2.5 rounded-sm"
                          style={{ background: placed >= 0 ? colorOf(placed) : 'var(--line)' }}
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <input className="cell" value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} placeholder="Nama" aria-label="Nama bagian" />
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          className="cell font-mono"
                          value={r.hosts}
                          onChange={(e) => setRow(r.id, { hosts: e.target.value.replace(/[^\d]/g, '') })}
                          inputMode="numeric"
                          placeholder="0"
                          aria-label={`Jumlah host ${r.name}`}
                          aria-invalid={r.id === errorRowId}
                        />
                      </td>
                      <td className="py-1 pr-1">
                        <input
                          className="cell font-mono"
                          value={r.vlan}
                          onChange={(e) => setRow(r.id, { vlan: e.target.value.replace(/[^\d]/g, '') })}
                          inputMode="numeric"
                          placeholder="-"
                          aria-label={`VLAN ${r.name}`}
                          aria-invalid={!validVlan(r.vlan) || dupVlan.includes(r.vlan)}
                        />
                      </td>
                      <td className="text-right">
                        <button
                          onClick={() => set({ rows: rows.filter((x) => x.id !== r.id) })}
                          className="px-1 text-lg leading-none text-dim hover:text-red"
                          aria-label={`Hapus ${r.name || 'baris'}`}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <button
              onClick={() => set({ rows: [...rows, ...withIds([{ name: '', hosts: '', vlan: '' }])] })}
              className="btn mt-3"
            >
              Tambah bagian
            </button>

            <p className="mt-3 text-[13px] leading-relaxed text-dim">
              VLAN dikosongkan untuk link antar-router, yang tidak butuh DHCP.
              {dupVlan.length > 0 && <span className="block text-red">VLAN {dupVlan.join(', ')} dipakai dua kali.</span>}
            </p>

            <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={slash31} onChange={(e) => set({ slash31: e.target.checked })} className="h-4 w-4 accent-[var(--amber)]" />
                Pakai /31 untuk link 2 host <span className="text-dim">(RFC 3021)</span>
              </label>
              <label className="block">
                <span className="text-dim">Interface router ke switch</span>
                <input className="cell mt-1 font-mono" value={parent} onChange={(e) => setParent(e.target.value)} spellCheck={false} />
              </label>
              <label className="block">
                <span className="text-dim">DNS untuk DHCP</span>
                <input className="cell mt-1 font-mono" value={dns} onChange={(e) => setDns(e.target.value)} spellCheck={false} />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              <span className="mr-1 text-dim">Contoh:</span>
              {[
                ['kantor', 'Kantor kecil'],
                ['cabang', 'Kantor cabang'],
              ].map(([k, label]) => (
                <button key={k} onClick={() => setState({ base: PRESETS[k].base, rows: withIds(PRESETS[k].rows), slash31 })} className="btn">
                  {label}
                </button>
              ))}
              <button
                onClick={() => setState({ base, rows: withIds([{ name: '', hosts: '', vlan: '' }]), slash31 })}
                className="ml-auto text-dim hover:text-red"
              >
                Kosongkan
              </button>
            </div>
          </div>
        </section>

        {/* ---------- Hasil ---------- */}
        <div className="min-w-0 space-y-4" aria-live="polite">
          {plan.error ? (
            <section className="pane border-red/60">
              <h2 className="pane-title text-red">Belum bisa dihitung</h2>
              <p className="p-4">{plan.message}</p>
            </section>
          ) : (
            <>
              {/* Peta alamat */}
              <section className="pane">
                <h2 className="pane-title">
                  Pemakaian <span className="font-mono font-normal text-amber">{plan.base.cidr}</span>
                  <span className="ml-auto text-sm font-normal text-dim">{summary.join(' · ')}</span>
                </h2>
                <div className="p-4">
                  <div className="flex h-12 overflow-hidden rounded border border-line" role="img" aria-label="Peta pemakaian ruang alamat">
                    {plan.subnets.map((s, i) => {
                      const w = (s.size / plan.base.size) * 100;
                      return (
                        <div
                          key={s.network}
                          title={`${s.name || '-'}: ${s.network}/${s.prefix}`}
                          className="flex min-w-[2px] flex-col justify-center overflow-hidden border-r border-bg px-1.5 text-xs leading-tight text-bg"
                          style={{ width: `${w}%`, background: colorOf(i) }}
                        >
                          {w > 10 && (
                            <>
                              <span className="truncate font-semibold">{s.name}</span>
                              <span className="truncate font-mono">/{s.prefix}</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                    {plan.free.length > 0 && <div className="free-hatch flex-1" title="belum terpakai" />}
                  </div>
                  {plan.free.length > 0 && (
                    <p className="mt-2 text-sm text-dim">
                      Belum terpakai: <span className="font-mono text-text">{plan.free.map((f) => f.cidr).join('  ')}</span>
                    </p>
                  )}
                </div>
              </section>

              {/* Tabel subnet */}
              <section className="pane">
                <h2 className="pane-title">
                  Tabel subnet
                  <span className="ml-auto flex gap-2 font-normal">
                    <button onClick={() => copy('link', window.location.href)} className="btn">
                      {copied === 'link' ? 'Link disalin' : 'Salin link'}
                    </button>
                    <button onClick={() => download('vlsm.csv', toCsv(plan), 'text/csv')} className="btn">
                      Unduh CSV
                    </button>
                  </span>
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[50rem] text-left text-sm">
                    <thead className="text-dim">
                      <tr className="border-b border-line">
                        {['Bagian', 'VLAN', 'Host', 'Network', 'Mask', 'Rentang host', 'Broadcast', 'Sisa'].map((h) => (
                          <th key={h} className="whitespace-nowrap px-4 py-2 font-normal">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="font-mono text-[13px]">
                      {plan.subnets.map((s, i) => (
                        <tr key={s.network} className="border-b border-line/60 last:border-0">
                          <td className="whitespace-nowrap px-4 py-2 font-sans text-sm">
                            <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: colorOf(i) }} />
                            {s.name || '-'}
                          </td>
                          <td className="px-4 py-2 text-dim">{s.vlan ?? '-'}</td>
                          <td className="whitespace-nowrap px-4 py-2">
                            {s.hosts}
                            <span className="text-dim">/{s.usable}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2">
                            {s.network}
                            <span className="text-amber">/{s.prefix}</span>
                          </td>
                          <td className="px-4 py-2 text-dim">{s.mask}</td>
                          <td className="whitespace-nowrap px-4 py-2">
                            {s.first} <span className="text-dim">–</span> {s.last}
                          </td>
                          <td className="px-4 py-2 text-dim">{s.broadcast ?? '-'}</td>
                          <td className={`px-4 py-2 ${s.wasted > s.hosts ? 'text-amber' : 'text-dim'}`}>{s.wasted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Konfigurasi */}
              <section className="pane overflow-hidden">
                <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5 text-sm" role="tablist" aria-label="Konfigurasi">
                  {[
                    ['router', 'Router'],
                    ['switch', 'Switch'],
                    ['dhcp', 'DHCP'],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={tab === k}
                      onClick={() => setTab(k)}
                      className={`rounded px-3 py-1.5 font-medium ${tab === k ? 'bg-bg text-text' : 'text-dim hover:text-text'}`}
                    >
                      {label}
                    </button>
                  ))}
                  <span className="ml-auto flex gap-2 px-1">
                    <button onClick={() => copy('cfg', configs[tab])} className="btn">
                      {copied === 'cfg' ? 'Disalin' : 'Salin'}
                    </button>
                    <button onClick={() => download(`${tab}.txt`, configs[tab], 'text/plain')} className="btn">
                      Unduh .txt
                    </button>
                  </span>
                </div>
                <pre role="tabpanel" className="max-h-[30rem] overflow-auto bg-bg p-4 font-mono text-[13px] leading-relaxed">
                  <span className="text-dim">
                    {hostname}# configure terminal{'\n'}
                  </span>
                  {configs[tab].split('\n').map((line, i) => (
                    <span key={i}>
                      <ConfigLine line={line} />
                      {'\n'}
                    </span>
                  ))}
                  <span className="text-dim">{hostname}(config)# end</span>
                </pre>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
