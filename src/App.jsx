import { useEffect, useState } from 'react';
import { Check, Copy, Download, Link2, Plus, Trash2 } from 'lucide-react';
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
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

const nf = new Intl.NumberFormat('id-ID');

/* ---------- Peta ruang alamat ---------- */

const TONES = ['bg-signal', 'bg-ink', 'bg-muted', 'bg-signal/60', 'bg-ink/60'];

function AddressMap({ plan }) {
  const total = plan.base.size;
  return (
    <div>
      <div className="flex h-10 overflow-hidden rounded-lg border border-rule" role="img" aria-label="Peta pemakaian ruang alamat">
        {plan.subnets.map((s, i) => {
          const w = (s.size / total) * 100;
          return (
            <div
              key={s.network}
              title={`${s.name || 'Tanpa nama'}: ${s.network}/${s.prefix}`}
              className={`${TONES[i % TONES.length]} flex min-w-[2px] items-center justify-center border-r border-paper/60 font-mono text-[11px] text-paper`}
              style={{ width: `${w}%` }}
            >
              {w > 9 && <span className="truncate px-1">/{s.prefix}</span>}
            </div>
          );
        })}
        {plan.free.length > 0 && <div className="free-hatch flex-1" title="Belum terpakai" />}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
        {plan.subnets.map((s, i) => (
          <li key={s.network} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${TONES[i % TONES.length]}`} />
            {s.name || 'Tanpa nama'}
          </li>
        ))}
        {plan.free.length > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="free-hatch h-2.5 w-2.5 rounded-sm border border-rule" />
            Belum terpakai
          </li>
        )}
      </ul>
    </div>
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
    const hash = encodeState({ base, rows, slash31 });
    window.history.replaceState(null, '', `#${hash}`);
  }, [base, rows, slash31]);

  const configs = !plan.error && {
    router: routerConfig(plan, { parent }),
    switch: switchConfig(plan),
    dhcp: dhcpConfig(plan, { dns }),
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <p className="flex items-center gap-2 font-medium">
            <span aria-hidden className="block h-2 w-2 rotate-45 bg-signal" />
            VLSM Planner
          </p>
          <nav className="flex items-center gap-4 text-sm text-muted">
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-ink">
              Kode sumber
            </a>
            <a href={AUTHOR} target="_blank" rel="noreferrer" className="hover:text-ink">
              Pembuat
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <h1 className="max-w-3xl text-3xl font-medium tracking-tight sm:text-4xl">
          Bagi blok alamat dengan VLSM, lalu dapatkan konfigurasi Cisco-nya.
        </h1>
        <p className="mt-3 max-w-2xl text-muted">
          Tulis kebutuhan host tiap bagian. Subnet dibagi dari kebutuhan terbesar ke terkecil agar tidak ada alamat yang
          tumpang tindih, dan bagian yang punya VLAN langsung dibuatkan subinterface, VLAN, dan pool DHCP.
        </p>

        <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          {/* ---------- Input ---------- */}
          <section className="card h-fit p-5 sm:p-6" aria-labelledby="input-title">
            <h2 id="input-title" className="font-mono text-xs text-muted">
              Kebutuhan
            </h2>

            <label className="mt-4 block">
              <span className="text-sm font-medium">Blok alamat</span>
              <input
                className="field mt-1.5"
                value={base}
                onChange={(e) => set({ base: e.target.value })}
                aria-invalid={plan.error === 'base'}
                spellCheck={false}
                placeholder="192.168.10.0/24"
              />
            </label>

            <div className="mt-5 grid grid-cols-[1fr_5rem_4.5rem_2rem] gap-2 font-mono text-[11px] text-muted">
              <span>Nama</span>
              <span>Host</span>
              <span>VLAN</span>
              <span />
            </div>
            <ul className="mt-1.5 space-y-2">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[1fr_5rem_4.5rem_2rem] items-center gap-2">
                  <input
                    className="field font-sans"
                    value={r.name}
                    onChange={(e) => setRow(r.id, { name: e.target.value })}
                    placeholder="Nama bagian"
                    aria-label="Nama bagian"
                  />
                  <input
                    className="field"
                    value={r.hosts}
                    onChange={(e) => setRow(r.id, { hosts: e.target.value.replace(/[^\d]/g, '') })}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label={`Jumlah host ${r.name}`}
                    aria-invalid={r.id === errorRowId}
                  />
                  <input
                    className="field"
                    value={r.vlan}
                    onChange={(e) => setRow(r.id, { vlan: e.target.value.replace(/[^\d]/g, '') })}
                    inputMode="numeric"
                    placeholder="-"
                    aria-label={`VLAN ${r.name}`}
                    aria-invalid={!validVlan(r.vlan) || dupVlan.includes(r.vlan)}
                  />
                  <button
                    onClick={() => set({ rows: rows.filter((x) => x.id !== r.id) })}
                    className="grid h-9 w-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-signal"
                    aria-label={`Hapus ${r.name || 'baris'}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>

            <button
              onClick={() => set({ rows: [...rows, ...withIds([{ name: '', hosts: '', vlan: '' }])] })}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-rule px-3 py-2 text-sm text-muted hover:border-ink/40 hover:text-ink"
            >
              <Plus className="h-4 w-4" /> Tambah bagian
            </button>

            <p className="mt-3 text-xs leading-relaxed text-muted">
              Kosongkan VLAN untuk link antar-router. VLAN yang valid: 1–4094.
              {dupVlan.length > 0 && <span className="text-signal"> VLAN {dupVlan.join(', ')} dipakai lebih dari sekali.</span>}
            </p>

            <div className="mt-6 space-y-4 border-t border-rule pt-5">
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={slash31}
                  onChange={(e) => set({ slash31: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[var(--signal)]"
                />
                <span>
                  Pakai /31 untuk link 2 host
                  <span className="block text-xs text-muted">RFC 3021, menghemat 2 alamat per link point-to-point.</span>
                </span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm">
                  <span className="font-medium">Interface router</span>
                  <input className="field mt-1.5" value={parent} onChange={(e) => setParent(e.target.value)} spellCheck={false} />
                </label>
                <label className="block text-sm">
                  <span className="font-medium">DNS untuk DHCP</span>
                  <input className="field mt-1.5" value={dns} onChange={(e) => setDns(e.target.value)} spellCheck={false} />
                </label>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-2 border-t border-rule pt-5 text-sm">
              <span className="w-full font-mono text-xs text-muted">Contoh</span>
              {[
                ['kantor', 'Kantor kecil'],
                ['cabang', 'Kantor cabang'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setState({ base: PRESETS[k].base, rows: withIds(PRESETS[k].rows), slash31 })}
                  className="rounded-lg border border-rule px-3 py-1.5 hover:border-ink/40"
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => setState({ base, rows: withIds([{ name: '', hosts: '', vlan: '' }]), slash31 })}
                className="rounded-lg px-3 py-1.5 text-muted hover:text-ink"
              >
                Kosongkan
              </button>
            </div>
          </section>

          {/* ---------- Hasil ---------- */}
          <section className="min-w-0 space-y-6" aria-labelledby="result-title" aria-live="polite">
            <h2 id="result-title" className="sr-only">
              Hasil
            </h2>

            {plan.error ? (
              <div className="card border-signal/50 p-5 sm:p-6">
                <p className="font-mono text-xs text-signal">Belum bisa dihitung</p>
                <p className="mt-2">{plan.message}</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.6fr_1fr_1fr_1fr]">
                  {[
                    ['Blok', plan.base.cidr],
                    ['Subnet', plan.subnets.length],
                    ['Terpakai', `${Math.round(plan.utilization * 100)}%`],
                    ['Sisa alamat', nf.format(plan.base.size - plan.used)],
                  ].map(([k, v]) => (
                    <div key={k} className="card p-4">
                      <p className="font-mono text-[11px] text-muted">{k}</p>
                      <p className="mt-1 break-all text-base font-medium sm:whitespace-nowrap sm:text-lg">{v}</p>
                    </div>
                  ))}
                </div>

                <div className="card p-5 sm:p-6">
                  <h3 className="mb-4 font-mono text-xs text-muted">Peta ruang alamat</h3>
                  <AddressMap plan={plan} />
                  {plan.free.length > 0 && (
                    <p className="mt-4 text-sm text-muted">
                      Blok yang masih bisa dipakai:{' '}
                      <span className="font-mono text-ink">{plan.free.map((f) => f.cidr).join(', ')}</span>
                    </p>
                  )}
                </div>

                <div className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3 sm:px-6">
                    <div role="tablist" aria-label="Konfigurasi" className="flex gap-1">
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
                          className={`rounded-lg px-3 py-1.5 text-sm ${tab === k ? 'bg-ink text-paper' : 'text-muted hover:text-ink'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => copy('cfg', configs[tab])}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm hover:border-ink/40"
                      >
                        {copied === 'cfg' ? <Check className="h-4 w-4 text-signal" /> : <Copy className="h-4 w-4" />}
                        {copied === 'cfg' ? 'Disalin' : 'Salin'}
                      </button>
                      <button
                        onClick={() => download(`${tab}.txt`, configs[tab], 'text/plain')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm hover:border-ink/40"
                      >
                        <Download className="h-4 w-4" /> .txt
                      </button>
                    </div>
                  </div>
                  <pre role="tabpanel" className="max-h-[28rem] overflow-auto px-5 py-4 font-mono text-[13px] leading-relaxed sm:px-6">
                    {configs[tab]}
                  </pre>
                </div>
              </>
            )}
          </section>
        </div>

        {!plan.error && (
          <div className="mt-6">
                <div className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3 sm:px-6">
                    <h3 className="font-mono text-xs text-muted">Pembagian subnet</h3>
                    <div className="flex gap-2">
                      <button
                        onClick={() => copy('link', window.location.href)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm hover:border-ink/40"
                      >
                        {copied === 'link' ? <Check className="h-4 w-4 text-signal" /> : <Link2 className="h-4 w-4" />}
                        {copied === 'link' ? 'Link disalin' : 'Salin link'}
                      </button>
                      <button
                        onClick={() => download('vlsm.csv', toCsv(plan), 'text/csv')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-3 py-1.5 text-sm hover:border-ink/40"
                      >
                        <Download className="h-4 w-4" /> CSV
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[52rem] text-left text-sm">
                      <thead className="font-mono text-[11px] text-muted">
                        <tr className="border-b border-rule">
                          {['Nama', 'VLAN', 'Host', 'Network', 'Subnet mask', 'Rentang host', 'Broadcast', 'Sisa'].map((h) => (
                            <th key={h} className="whitespace-nowrap px-4 py-2.5 font-normal first:pl-5 sm:first:pl-6">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="font-mono text-[13px]">
                        {plan.subnets.map((s) => (
                          <tr key={s.network} className="border-b border-rule last:border-0">
                            <td className="px-4 py-2.5 pl-5 font-sans font-medium sm:pl-6">{s.name || '-'}</td>
                            <td className="px-4 py-2.5 text-muted">{s.vlan ?? '-'}</td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {s.hosts}
                              <span className="text-muted"> / {s.usable}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {s.network}
                              <span className="text-signal">/{s.prefix}</span>
                            </td>
                            <td className="px-4 py-2.5 text-muted">{s.mask}</td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {s.first} – {s.last}
                            </td>
                            <td className="px-4 py-2.5 text-muted">{s.broadcast ?? '-'}</td>
                            <td className="px-4 py-2.5 text-muted">{s.wasted}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
          </div>
        )}
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-4 py-5 font-mono text-xs text-muted sm:px-6">
          <span>VLSM Planner · Khadi Akbar Mulyadi</span>
          <span>Semua perhitungan berjalan di browser, tidak ada data yang dikirim.</span>
        </div>
      </footer>
    </div>
  );
}
