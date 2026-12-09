# VLSM Planner

Alat web untuk membagi satu blok alamat IPv4 ke beberapa subnet dengan VLSM
(Variable Length Subnet Mask), lalu membuat konfigurasi Cisco IOS untuk router,
switch, dan DHCP dari hasil pembagiannya.

**Coba langsung:** https://khadiam.github.io/vlsm-planner/

![Tampilan VLSM Planner](docs/screenshot.png)

## Fitur

- Masukkan blok alamat (misalnya `192.168.10.0/24`) dan kebutuhan host tiap bagian.
- Subnet dibagi otomatis, lengkap dengan network, subnet mask, rentang host,
  broadcast, dan jumlah alamat yang terbuang.
- Peta pemakaian ruang alamat dan daftar blok yang masih bisa dipakai.
- Konfigurasi Cisco IOS:
  - **Router**: subinterface router-on-a-stick (`encapsulation dot1Q`) untuk tiap VLAN.
  - **Switch**: pembuatan VLAN dan port trunk.
  - **DHCP**: `excluded-address` untuk gateway dan pool per VLAN.
- Konfigurasi ditampilkan seperti sesi console PuTTY ke R1 dan SW1, lengkap dengan
  prompt tiap mode (`(config-if)`, `(config-subif)`, `(config-vlan)`, `(dhcp-config)`),
  supaya terlihat perintah mana masuk ke mode mana.
- Opsi /31 untuk link point-to-point (RFC 3021).
- Ekspor tabel ke CSV, salin atau unduh konfigurasi, dan link yang bisa dibagikan
  (seluruh rencana tersimpan di bagian `#` pada URL).
- Semua perhitungan berjalan di browser, tanpa server.

## Cara kerja VLSM di sini

Kode lengkapnya ada di [`src/lib/vlsm.js`](src/lib/vlsm.js).

1. **Tentukan ukuran blok tiap kebutuhan.** Satu subnet butuh alamat untuk host,
   ditambah 1 alamat network dan 1 broadcast. Ukuran blok harus pangkat 2, jadi
   dipilih pangkat 2 terkecil yang ≥ `host + 2`.
   Contoh: 50 host butuh 52 alamat, jadi bloknya 64 alamat (`/26`).
2. **Urutkan dari blok terbesar.** Ini kunci VLSM. Kalau blok besar dialokasikan
   dulu, setiap blok berikutnya otomatis jatuh di batas yang selaras, karena
   semua ukurannya pangkat 2 dan terus mengecil. Tidak ada subnet yang tumpang tindih.
3. **Alokasikan berurutan** dari alamat network blok induk. Kalau sebelum
   kebutuhan terakhir ruangnya sudah habis, aplikasi memberi tahu di bagian mana.
4. **Sisa ruang** dipecah jadi blok CIDR terbesar yang masih selaras
   (`rangeToCidrs` di [`src/lib/ip.js`](src/lib/ip.js)), supaya terlihat blok
   apa saja yang masih bisa dipakai nanti.

Contoh dengan `192.168.10.0/24`:

| Bagian     | Host | Blok | Hasil              | Rentang host                  |
| ---------- | ---: | ---: | ------------------ | ----------------------------- |
| Staf       |   50 |   64 | 192.168.10.0/26    | 192.168.10.1 – 192.168.10.62  |
| Keuangan   |   20 |   32 | 192.168.10.64/27   | 192.168.10.65 – 192.168.10.94 |
| Server     |   10 |   16 | 192.168.10.96/28   | 192.168.10.97 – 192.168.10.110 |
| Link R1-R2 |    2 |    4 | 192.168.10.112/30  | 192.168.10.113 – 192.168.10.114 |

Sisa yang masih bebas: `192.168.10.116/30`, `192.168.10.120/29`, `192.168.10.128/25`.

### Aturan konfigurasi Cisco

Ada di [`src/lib/cisco.js`](src/lib/cisco.js).

- Bagian yang punya **VLAN** dianggap LAN. Bagian ini mendapat subinterface di
  router, VLAN di switch, dan pool DHCP. Gateway-nya adalah host pertama subnet.
- Bagian **tanpa VLAN** dianggap link antar-router, jadi hanya dicatat sebagai
  komentar di konfigurasi router.
- Pool DHCP tidak dibuat untuk subnet `/30` ke atas, karena terlalu kecil.
- Nama bagian diubah ke huruf besar tanpa spasi (misalnya `Staf Kantor` menjadi
  `STAF_KANTOR`) agar aman dipakai di IOS.

## Menjalankan

```bash
npm install
npm run dev     # http://localhost:5173/vlsm-planner/
npm test        # unit test algoritma dan pembuat konfigurasi
npm run build
```

## Struktur

```
src/
  lib/ip.js          konversi alamat, parsing CIDR, pemecahan rentang
  lib/vlsm.js        algoritma VLSM
  lib/cisco.js       pembuat konfigurasi router, switch, DHCP, dan CSV
  lib/share.js       contoh rencana dan penyimpanan rencana di URL
  lib/vlsm.test.js   unit test (Vitest)
  App.jsx            tampilan
```

Setiap push ke `main` menjalankan test, build, lalu menerbitkan hasilnya ke
GitHub Pages lewat [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

## Teknologi

React 19, Vite, Tailwind CSS, Vitest. Tanpa font web: dialog memakai Segoe UI, console memakai Courier New seperti bawaan PuTTY.
