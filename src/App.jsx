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
const COLORS = ['var(--cyan)', 'var(--amber)', 'var(--green)', 'var(--magenta)', 'var(--blue)'];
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
          <span className="text-cyan">{m[2]}</span>
        </>
      )}
      {parts.map((p, i) => (i % 2 ? <span key={i} className="text-amber">{p}</span> : p))}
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

  return (
    <div className="flex min-h-screen flex-col pb-10">
      {/* ---------- Bilah judul ---------- */}
      <header className="flex items-center justify-between gap-4 border-b border-line px-4 py-2.5 text-[13px]">
        <p className="truncate">
          <span className="text-green">khadi@lab</span>
          <span className="text-dim">:</span>
          <span className="text-blue">~/vlsm-planner</span>
          <span className="text-dim">$ </span>
          <span>plan {plan.base?.cidr ?? base}</span>
        </p>
        <nav className="flex shrink-0 gap-4 text-dim">
          <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-text">
            [source]
          </a>
          <a href={AUTHOR} target="_blank" rel="noreferrer" className="hover:text-text">
            [author]
          </a>
        </nav>
      </header>

      <main className="mx-auto grid w-full max-w-[1400px] flex-1 gap-4 p-4 lg:grid-cols-[23rem_minmax(0,1fr)]">
        {/* ---------- Kebutuhan ---------- */}
        <section className="pane h-fit" aria-labelledby="req">
          <h1 id="req" className="pane-title">
            <span className="text-cyan">■</span> Kebutuhan
          </h1>
          <div className="p-3">
            <label className="block">
              <span className="text-[11px] text-dim">blok alamat</span>
              <input
                className="cell text-base text-amber"
                value={base}
                onChange={(e) => set({ base: e.target.value })}
                aria-invalid={plan.error === 'base'}
                spellCheck={false}
                placeholder="192.168.10.0/24"
              />
            </label>

            <table className="mt-4 w-full text-[13px]">
              <thead className="text-left text-[11px] text-dim">
                <tr>
                  <th className="w-3 font-normal" />
                  <th className="font-normal">nama</th>
                  <th className="w-16 font-normal">host</th>
                  <th className="w-14 font-normal">vlan</th>
                  <th className="w-6 font-normal" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const placed = plan.subnets?.findIndex((s) => s.index === active.indexOf(r));
                  return (
                    <tr key={r.id}>
                      <td>
                        <span
                          aria-hidden
                          className="block h-2 w-2"
                          style={{ background: placed >= 0 ? colorOf(placed) : 'var(--line)' }}
                        />
                      </td>
                      <td className="pr-2">
                        <input className="cell" value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} placeholder="nama" aria-label="Nama bagian" />
                      </td>
                      <td className="pr-2">
                        <input
                          className="cell"
                          value={r.hosts}
                          onChange={(e) => setRow(r.id, { hosts: e.target.value.replace(/[^\d]/g, '') })}
                          inputMode="numeric"
                          placeholder="0"
                          aria-label={`Jumlah host ${r.name}`}
                          aria-invalid={r.id === errorRowId}
                        />
                      </td>
                      <td className="pr-1">
                        <input
                          className="cell"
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
                          className="px-1 text-dim hover:text-red"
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
              className="mt-3 text-[13px] text-cyan hover:underline"
            >
              + tambah baris
            </button>

            <p className="mt-3 text-[11px] leading-relaxed text-dim">
              # VLAN kosong = link antar-router (tanpa DHCP).
              {dupVlan.length > 0 && <span className="block text-red"># VLAN {dupVlan.join(', ')} dipakai dua kali.</span>}
            </p>

            <div className="mt-4 space-y-3 border-t border-line pt-3 text-[13px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={slash31} onChange={(e) => set({ slash31: e.target.checked })} className="accent-[var(--cyan)]" />
                /31 untuk link 2 host <span className="text-dim">(RFC 3021)</span>
              </label>
              <label className="block">
                <span className="text-[11px] text-dim">interface router</span>
                <input className="cell" value={parent} onChange={(e) => setParent(e.target.value)} spellCheck={false} />
              </label>
              <label className="block">
                <span className="text-[11px] text-dim">dns-server</span>
                <input className="cell" value={dns} onChange={(e) => setDns(e.target.value)} spellCheck={false} />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-[12px] text-dim">
              <span>contoh:</span>
              {[
                ['kantor', 'kantor-kecil'],
                ['cabang', 'kantor-cabang'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setState({ base: PRESETS[k].base, rows: withIds(PRESETS[k].rows), slash31 })}
                  className="text-text hover:text-cyan"
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => setState({ base, rows: withIds([{ name: '', hosts: '', vlan: '' }]), slash31 })}
                className="hover:text-red"
              >
                kosongkan
              </button>
            </div>
          </div>
        </section>

        {/* ---------- Hasil ---------- */}
        <div className="min-w-0 space-y-4" aria-live="polite">
          {plan.error ? (
            <section className="pane">
              <h2 className="pane-title">
                <span className="text-red">■</span> Error
              </h2>
              <p className="p-3 text-red">% {plan.message}</p>
            </section>
          ) : (
            <>
              {/* Peta alamat */}
              <section className="pane">
                <h2 className="pane-title">
                  <span className="text-amber">■</span> Peta {plan.base.cidr}
                  <span className="ml-auto normal-case tracking-normal">
                    {plan.used}/{plan.base.size} alamat
                  </span>
                </h2>
                <div className="p-3">
                  <div className="flex h-12 border border-line" role="img" aria-label="Peta pemakaian ruang alamat">
                    {plan.subnets.map((s, i) => {
                      const w = (s.size / plan.base.size) * 100;
                      return (
                        <div
                          key={s.network}
                          title={`${s.name || '-'}: ${s.network}/${s.prefix}`}
                          className="flex min-w-[2px] flex-col justify-center overflow-hidden border-r border-bg px-1.5 text-[11px] leading-tight text-bg"
                          style={{ width: `${w}%`, background: colorOf(i) }}
                        >
                          {w > 10 && (
                            <>
                              <span className="truncate font-semibold">{s.name}</span>
                              <span className="truncate">/{s.prefix}</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                    {plan.free.length > 0 && <div className="free-hatch flex-1" title="belum terpakai" />}
                  </div>
                  {plan.free.length > 0 && (
                    <p className="mt-2 text-[12px] text-dim">
                      bebas: <span className="text-text">{plan.free.map((f) => f.cidr).join('  ')}</span>
                    </p>
                  )}
                </div>
              </section>

              {/* Tabel subnet */}
              <section className="pane">
                <h2 className="pane-title">
                  <span className="text-green">■</span> show subnets
                  <span className="ml-auto flex gap-3 normal-case tracking-normal">
                    <button onClick={() => copy('link', window.location.href)} className="hover:text-cyan">
                      {copied === 'link' ? '[link disalin]' : '[salin link]'}
                    </button>
                    <button onClick={() => download('vlsm.csv', toCsv(plan), 'text/csv')} className="hover:text-cyan">
                      [csv]
                    </button>
                  </span>
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[50rem] text-left text-[13px]">
                    <thead className="text-[11px] text-dim">
                      <tr className="border-b border-line">
                        {['NAMA', 'VLAN', 'HOST', 'NETWORK', 'MASK', 'RENTANG HOST', 'BROADCAST', 'SISA'].map((h) => (
                          <th key={h} className="whitespace-nowrap px-3 py-2 font-normal">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {plan.subnets.map((s, i) => (
                        <tr key={s.network} className="border-b border-line/60 last:border-0 odd:bg-bg/40">
                          <td className="whitespace-nowrap px-3 py-1.5">
                            <span className="mr-2 inline-block h-2 w-2 align-middle" style={{ background: colorOf(i) }} />
                            {s.name || '-'}
                          </td>
                          <td className="px-3 py-1.5 text-dim">{s.vlan ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">
                            {s.hosts}
                            <span className="text-dim">/{s.usable}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-cyan">
                            {s.network}
                            <span className="text-amber">/{s.prefix}</span>
                          </td>
                          <td className="px-3 py-1.5 text-dim">{s.mask}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">
                            {s.first} <span className="text-dim">→</span> {s.last}
                          </td>
                          <td className="px-3 py-1.5 text-dim">{s.broadcast ?? '-'}</td>
                          <td className={`px-3 py-1.5 ${s.wasted > s.hosts ? 'text-amber' : 'text-dim'}`}>{s.wasted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Konfigurasi */}
              <section className="pane">
                <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 text-[12px]" role="tablist" aria-label="Konfigurasi">
                  {[
                    ['router', 'router'],
                    ['switch', 'switch'],
                    ['dhcp', 'dhcp'],
                  ].map(([k, label], i) => (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={tab === k}
                      onClick={() => setTab(k)}
                      className={`px-3 py-2 ${tab === k ? 'bg-bg text-text' : 'text-dim hover:text-text'}`}
                    >
                      {i + 1}:{label}
                      {tab === k && '*'}
                    </button>
                  ))}
                  <span className="ml-auto flex gap-3 px-2 text-dim">
                    <button onClick={() => copy('cfg', configs[tab])} className="hover:text-cyan">
                      {copied === 'cfg' ? '[disalin]' : '[salin]'}
                    </button>
                    <button onClick={() => download(`${tab}.txt`, configs[tab], 'text/plain')} className="hover:text-cyan">
                      [.txt]
                    </button>
                  </span>
                </div>
                <pre role="tabpanel" className="max-h-[30rem] overflow-auto bg-bg p-3 text-[13px] leading-relaxed">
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

      {/* ---------- Status bar ---------- */}
      <footer className="fixed inset-x-0 bottom-0 flex h-7 items-center gap-3 overflow-hidden bg-cyan px-3 text-[12px] text-bg">
        <span className="font-semibold">VLSM</span>
        {plan.error ? (
          <span className="truncate">{plan.message}</span>
        ) : (
          <>
            <span>{plan.subnets.length} subnet</span>
            <span>│ {Math.round(plan.utilization * 100)}% terpakai</span>
            <span className="hidden sm:inline">│ sisa {plan.base.size - plan.used} alamat</span>
            <span className="hidden sm:inline">│ /31 {slash31 ? 'on' : 'off'}</span>
          </>
        )}
        <span className="ml-auto hidden truncate sm:inline">Khadi Akbar Mulyadi</span>
      </footer>
    </div>
  );
}
