import { useEffect, useState } from 'react';
import { planVlsm } from './lib/vlsm';
import { consoleTranscript, dhcpConfig, routerConfig, switchConfig, toCsv } from './lib/cisco';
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

// Setiap subnet dapat warna sendiri, dipakai di peta dan tabel.
const COLORS = ['#2f7fd1', '#e8a317', '#3f9a4b', '#b452b0', '#e0662f', '#5b67d6'];
const colorOf = (i) => COLORS[i % COLORS.length];

/* ---------- Bingkai jendela ---------- */

function Window({ title, icon, menu, children, className = '' }) {
  return (
    <section className={`win flex flex-col ${className}`} aria-label={title}>
      <div className="win-title">
        {icon}
        <span className="truncate">{title}</span>
        <span className="win-ctl" aria-hidden>
          <span>&#x2500;</span>
          <span>&#x2610;</span>
          <span>&#x2715;</span>
        </span>
      </div>
      {menu && <div className="flex gap-1 border-b border-[#d7d7d7] bg-white px-1 py-0.5">{menu}</div>}
      {children}
    </section>
  );
}

const MenuItem = ({ children, ...rest }) => (
  <button className="px-2 py-0.5 hover:bg-hl-soft" {...rest}>
    {children}
  </button>
);

// Ikon kecil buatan sendiri: layar console dan dokumen.
const PuttyIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <rect x="1" y="2" width="14" height="10" fill="#000" stroke="#555" />
    <path d="M3 5l2 1.5L3 8" stroke="#bbb" fill="none" />
    <rect x="5" y="12" width="6" height="2" fill="#777" />
  </svg>
);
const DocIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <path d="M3 1h7l3 3v11H3z" fill="#fff" stroke="#6b6b6b" />
    <path d="M5 6h6M5 8.5h6M5 11h4" stroke="#2f7fd1" />
  </svg>
);

/* ---------- Console ---------- */

function Console({ title, lines, copyKey, raw, file, copied, copy }) {
  return (
    <Window
      title={title}
      icon={<PuttyIcon />}
      menu={
        <>
          <MenuItem onClick={() => copy(copyKey, raw)}>{copied === copyKey ? 'Disalin' : 'Salin konfigurasi'}</MenuItem>
          <MenuItem onClick={() => download(file, raw, 'text/plain')}>Unduh .txt</MenuItem>
        </>
      }
    >
      <pre className="putty max-h-[34rem] min-h-[16rem] flex-1 overflow-auto whitespace-pre-wrap p-1.5">
        {lines.map((l, i) => {
          const last = i === lines.length - 1;
          return (
            <span key={i}>
              {l.prompt}
              {l.text}
              {last && <span className="cursor" aria-hidden />}
              {!last && '\n'}
            </span>
          );
        })}
      </pre>
    </Window>
  );
}

/* ---------- Aplikasi ---------- */

export default function App() {
  const [state, setState] = useState(initialState);
  const [parent, setParent] = useState('GigabitEthernet0/0');
  const [dns, setDns] = useState('1.1.1.1');
  const [cat, setCat] = useState('needs');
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

  // R1 menjalankan subinterface dan DHCP; SW1 menyimpan VLAN dan trunk.
  const r1 = !plan.error && `${routerConfig(plan, { parent })}\n!\n${dhcpConfig(plan, { dns })}`;
  const sw1 = !plan.error && switchConfig(plan);

  const categories = [
    ['needs', 'Kebutuhan'],
    ['options', 'Opsi'],
  ];

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 p-3 sm:p-5 lg:grid-cols-[30rem_minmax(0,1fr)]">
      <h1 className="sr-only">VLSM Planner</h1>

      {/* ---------- Dialog isian ---------- */}
      <Window title="Konfigurasi VLSM Planner" icon={<DocIcon />} className="h-fit">
        <div className="grid flex-1 grid-cols-[6.5rem_1fr] gap-2 p-2">
          <div>
            <p className="mb-0.5">Kategori:</p>
            <nav className="tree min-h-[10rem] border border-[#828790] bg-white p-0.5" aria-label="Kategori">
              {categories.map(([k, label]) => (
                <button key={k} aria-current={cat === k} onClick={() => setCat(k)}>
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="min-w-0 space-y-2">
            {cat === 'needs' ? (
              <>
                <fieldset className="group">
                  <legend>Blok alamat yang dibagi</legend>
                  <input
                    className="field font-mono"
                    value={base}
                    onChange={(e) => set({ base: e.target.value })}
                    aria-invalid={plan.error === 'base'}
                    aria-label="Blok alamat"
                    spellCheck={false}
                    placeholder="192.168.10.0/24"
                  />
                </fieldset>

                <fieldset className="group">
                  <legend>Bagian dan jumlah host</legend>
                  <table className="w-full">
                    <thead className="text-left text-dim">
                      <tr>
                        <th className="w-3 font-normal" />
                        <th className="font-normal">Nama</th>
                        <th className="w-14 font-normal">Host</th>
                        <th className="w-12 font-normal">VLAN</th>
                        <th className="w-5 font-normal" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const placed = plan.subnets?.findIndex((s) => s.index === active.indexOf(r));
                        return (
                          <tr key={r.id}>
                            <td className="pr-1">
                              <span
                                aria-hidden
                                className="block h-2.5 w-2.5 border border-black/30"
                                style={{ background: placed >= 0 ? colorOf(placed) : '#fff' }}
                              />
                            </td>
                            <td className="py-0.5 pr-1">
                              <input className="field" value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} aria-label="Nama bagian" />
                            </td>
                            <td className="py-0.5 pr-1">
                              <input
                                className="field"
                                value={r.hosts}
                                onChange={(e) => setRow(r.id, { hosts: e.target.value.replace(/[^\d]/g, '') })}
                                inputMode="numeric"
                                aria-label={`Jumlah host ${r.name}`}
                                aria-invalid={r.id === errorRowId}
                              />
                            </td>
                            <td className="py-0.5 pr-1">
                              <input
                                className="field"
                                value={r.vlan}
                                onChange={(e) => setRow(r.id, { vlan: e.target.value.replace(/[^\d]/g, '') })}
                                inputMode="numeric"
                                aria-label={`VLAN ${r.name}`}
                                aria-invalid={!validVlan(r.vlan) || dupVlan.includes(r.vlan)}
                              />
                            </td>
                            <td>
                              <button
                                onClick={() => set({ rows: rows.filter((x) => x.id !== r.id) })}
                                className="px-1 text-dim hover:text-[#e81123]"
                                aria-label={`Hapus ${r.name || 'baris'}`}
                                title="Hapus"
                              >
                                &#x2715;
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button className="btn" onClick={() => set({ rows: [...rows, ...withIds([{ name: '', hosts: '', vlan: '' }])] })}>
                      Tambah
                    </button>
                    <button className="btn" onClick={() => setState({ base, rows: withIds([{ name: '', hosts: '', vlan: '' }]), slash31 })}>
                      Kosongkan
                    </button>
                  </div>
                  <p className="mt-2 text-dim">VLAN dikosongkan untuk link antar-router, yang tidak butuh DHCP.</p>
                  {dupVlan.length > 0 && <p className="mt-1 text-[#c50f1f]">VLAN {dupVlan.join(', ')} dipakai dua kali.</p>}
                </fieldset>

                <fieldset className="group">
                  <legend>Muat contoh</legend>
                  <div className="flex flex-wrap gap-2">
                    {[
                      ['kantor', 'Kantor kecil'],
                      ['cabang', 'Kantor cabang'],
                    ].map(([k, label]) => (
                      <button key={k} className="btn" onClick={() => setState({ base: PRESETS[k].base, rows: withIds(PRESETS[k].rows), slash31 })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </>
            ) : (
              <>
                <fieldset className="group">
                  <legend>Link antar-router</legend>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={slash31} onChange={(e) => set({ slash31: e.target.checked })} />
                    Pakai /31 untuk link 2 host (RFC 3021)
                  </label>
                </fieldset>
                <fieldset className="group">
                  <legend>Router R1</legend>
                  <label className="block">
                    Interface ke switch:
                    <input className="field mt-0.5 font-mono" value={parent} onChange={(e) => setParent(e.target.value)} spellCheck={false} />
                  </label>
                </fieldset>
                <fieldset className="group">
                  <legend>DHCP</legend>
                  <label className="block">
                    DNS server:
                    <input className="field mt-0.5 font-mono" value={dns} onChange={(e) => setDns(e.target.value)} spellCheck={false} />
                  </label>
                </fieldset>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
          <a className="btn grid place-items-center" href={REPO} target="_blank" rel="noreferrer">
            Kode sumber
          </a>
          <a className="btn grid place-items-center" href={AUTHOR} target="_blank" rel="noreferrer">
            Pembuat
          </a>
          <span className="ml-auto flex gap-2">
            <button className="btn" onClick={() => copy('link', window.location.href)} disabled={Boolean(plan.error)}>
              {copied === 'link' ? 'Link disalin' : 'Salin link'}
            </button>
            <button className="btn" onClick={() => download('vlsm.csv', toCsv(plan), 'text/csv')} disabled={Boolean(plan.error)}>
              Unduh CSV
            </button>
          </span>
        </div>
      </Window>

      {/* ---------- Hasil ---------- */}
      <div className="min-w-0 space-y-4" aria-live="polite">
        <Window title={`Tabel subnet - ${plan.base?.cidr ?? base}`} icon={<DocIcon />}>
          {plan.error ? (
            <div className="flex items-start gap-3 bg-white p-4">
              <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden className="shrink-0">
                <circle cx="16" cy="16" r="15" fill="#e81123" />
                <path d="M10 10l12 12M22 10L10 22" stroke="#fff" strokeWidth="2.5" />
              </svg>
              <p className="pt-1.5">{plan.message}</p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5 bg-white p-3">
                <div className="flex h-7 border border-[#bcbcbc]" role="img" aria-label="Peta pemakaian ruang alamat">
                  {plan.subnets.map((s, i) => {
                    const w = (s.size / plan.base.size) * 100;
                    return (
                      <div
                        key={s.network}
                        title={`${s.name || '-'}: ${s.network}/${s.prefix}`}
                        className="flex min-w-[2px] items-center overflow-hidden border-r border-white px-1 text-xs text-white"
                        style={{ width: `${w}%`, background: colorOf(i) }}
                      >
                        {w > 10 && <span className="truncate">{s.name}</span>}
                      </div>
                    );
                  })}
                  {plan.free.length > 0 && <div className="free-hatch flex-1" title="belum terpakai" />}
                </div>
                {plan.free.length > 0 && (
                  <p className="text-dim">
                    Belum terpakai: <span className="font-mono text-black">{plan.free.map((f) => f.cidr).join(', ')}</span>
                  </p>
                )}
              </div>
              <div className="overflow-x-auto border-t border-[#d7d7d7] bg-white">
                <table className="listview w-full min-w-[46rem]">
                  <thead className="border-b border-[#e5e5e5] text-[#4c607a]">
                    <tr>
                      {['Bagian', 'VLAN', 'Host', 'Network', 'Mask', 'Rentang host', 'Broadcast', 'Sisa'].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {plan.subnets.map((s, i) => (
                      <tr key={s.network}>
                        <td>
                          <span className="mr-1.5 inline-block h-2.5 w-2.5 align-[-1px]" style={{ background: colorOf(i) }} />
                          {s.name || '-'}
                        </td>
                        <td>{s.vlan ?? '-'}</td>
                        <td>
                          {s.hosts} dari {s.usable}
                        </td>
                        <td className="font-mono">
                          {s.network}/{s.prefix}
                        </td>
                        <td className="font-mono">{s.mask}</td>
                        <td className="font-mono">
                          {s.first} - {s.last}
                        </td>
                        <td className="font-mono">{s.broadcast ?? '-'}</td>
                        <td>{s.wasted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="statusbar">
                <span>{plan.subnets.length} subnet</span>
                <span>{Math.round(plan.utilization * 100)}% terpakai</span>
                <span>Sisa {plan.base.size - plan.used} alamat</span>
              </div>
            </>
          )}
        </Window>

        {!plan.error && (
          <div className="grid gap-4 xl:grid-cols-2">
            <Console title="COM3 - PuTTY (R1)" lines={consoleTranscript(r1, 'R1')} raw={r1} file="r1.txt" copyKey="r1" copied={copied} copy={copy} />
            <Console title="COM4 - PuTTY (SW1)" lines={consoleTranscript(sw1, 'SW1')} raw={sw1} file="sw1.txt" copyKey="sw1" copied={copied} copy={copy} />
          </div>
        )}
      </div>
    </div>
  );
}
