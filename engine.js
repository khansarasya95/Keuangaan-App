/**
 * engine.js
 * Pengganti backend Code_final-v8_4.js di sisi klien (Opsi 1 Multi-User).
 */
(function (global) {
  'use strict';

  const AUTO_ROLLOVER_CONFIG = {
    ENABLED: true,
    TARGET_REKENING_DEFAULT: 'BJB'
  };

  const PDF_TEMPLATE_CONFIG = {
    JUDUL: 'Laporan Catatan Keuangan',
    SUBJUDUL: 'Ringkasan Arus Kas, Posisi Saldo Kartu & Rincian Mutasi',
    ORIENTATION: 'portrait',
    HEADER_BG: '#0B1120',
    TABLE_HEADER_BG: '#0F172A',
    ACCENT_COLOR: '#0284C7',
    EMERALD_COLOR: '#047857',
    ROSE_COLOR: '#BE123C',
    INDIGO_COLOR: '#4F46E5',
    AMBER_COLOR: '#B45309',
    TAMPILKAN_SKOR: true,
    TAMPILKAN_ALOKASI: true,
    TAMPILKAN_SALDO_KARTU: true,
    TAMPILKAN_PERENCANAAN: true,
    TAMPILKAN_RENCANA_RINCI: false,
    FOOTER_TEXT: 'Dokumen dihasilkan otomatis oleh Aplikasi Catatan Keuangan'
  };

  const APP_TIMEZONE = 'Asia/Jakarta';
  const NAMA_BULAN_PENUH = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const NAMA_BULAN_SINGKAT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function db() {
    if (!global.SheetsDB) throw new Error('sheets-db.js belum dimuat.');
    return global.SheetsDB;
  }

  function names() {
    return db().SHEET_NAMES;
  }

  function qSheet(title) {
    return db().quoteSheet(title);
  }

  function getConfigNamespace() {
    const info = global.SheetsDB ? global.SheetsDB.getSpreadsheetInfo() : {};
    const user = global.GoogleAuth ? global.GoogleAuth.getUser() : null;
    return info.spreadsheetId || (user && user.emailAddress ? user.emailAddress.toLowerCase() : 'default');
  }

  function getConfigProp(key) {
    try {
      return localStorage.getItem(`ck_cfg_v1:${getConfigNamespace()}:${key}`) || '';
    } catch (e) {
      return '';
    }
  }

  function setConfigProp(key, val) {
    try {
      localStorage.setItem(`ck_cfg_v1:${getConfigNamespace()}:${key}`, String(val || ''));
    } catch (e) {}
  }

  function deleteConfigProp(key) {
    try {
      localStorage.removeItem(`ck_cfg_v1:${getConfigNamespace()}:${key}`);
    } catch (e) {}
  }

  function getNowJakarta() {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(new Date());
      const map = {};
      parts.forEach((p) => { map[p.type] = p.value; });
      const year = Number(map.year);
      const month = Number(map.month);
      const day = Number(map.day);
      const hour = map.hour === '24' ? '00' : map.hour;
      return {
        year,
        month,
        day,
        dateStr: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        periode: `${year}-${String(month).padStart(2, '0')}`,
        displayTimestamp: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year} ${hour}:${map.minute}`
      };
    } catch (e) {
      const d = new Date();
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const day = d.getDate();
      return {
        year: y,
        month: m,
        day,
        dateStr: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        periode: `${y}-${String(m).padStart(2, '0')}`,
        displayTimestamp: `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      };
    }
  }

  function serialToDateStr(serial) {
    const epochMs = Date.UTC(1899, 11, 30);
    const dt = new Date(epochMs + Math.round(serial) * 86400000);
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  function normalizeDateStr(val) {
    if (val === undefined || val === null || val === '') return '';
    if (typeof val === 'number' && isFinite(val) && val > 20000 && val < 80000) {
      return serialToDateStr(val);
    }
    if (val instanceof Date && !isNaN(val.getTime())) {
      return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (m) {
      return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
    }
    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      return `${m[3]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
    }
    return s;
  }

  function normalizePeriodeKey(val) {
    if (val === undefined || val === null || val === '') return '';
    if (typeof val === 'number' && isFinite(val) && val > 20000 && val < 80000) {
      return serialToDateStr(val).slice(0, 7);
    }
    const s = String(val).trim();
    const m = s.match(/^(\d{4})[-/](\d{1,2})/);
    if (m) {
      return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;
    }
    return s;
  }

  function parseRupiah(val) {
    if (typeof val === 'number') return isFinite(val) ? Math.round(val) : 0;
    if (!val) return 0;
    const cleaned = String(val).replace(/[^0-9-]/g, '');
    return parseInt(cleaned, 10) || 0;
  }

  function generateId(prefix) {
    const randomStr = Math.random().toString(36).substring(2, 7).toUpperCase();
    return `${prefix}-${Date.now()}-${randomStr}`;
  }

  function buatNamaBulanPenuh(bulanNum) {
    return NAMA_BULAN_PENUH[(Number(bulanNum) || 1) - 1] || 'Januari';
  }

  function getDaysInMonth(year, month1To12) {
    return new Date(Number(year), Number(month1To12), 0).getDate();
  }

  function hitungPeriodeSebelumnya(periodeStr) {
    const parts = String(periodeStr || '').split('-');
    const now = getNowJakarta();
    let y = Number(parts[0]) || now.year;
    let m = Number(parts[1]) || now.month;
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    return `${y}-${String(m).padStart(2, '0')}`;
  }

  function isRolloverId(idStr) {
    return String(idStr || '').trim().startsWith('ROLLOVER-');
  }

  function isRutinFlag(val) {
    if (val === true) return true;
    const upper = String(val || '').trim().toUpperCase();
    return upper === 'TRUE' || upper === 'RUTIN';
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[ch]);
  }

  function normalizeJenisKategori(jenisRaw, kategoriRaw) {
    const jenis = String(jenisRaw || '').trim();
    const kat = String(kategoriRaw || '').trim();
    if (jenis === 'Pengeluaran') {
      return { jenis: 'Pengeluaran', kategori: (kat === 'AUTO' || !kat) ? 'Kebutuhan' : kat };
    }
    if (jenis === 'Transfer') {
      return { jenis: 'Transfer', kategori: 'Transfer' };
    }
    return {
      jenis: jenis || 'Pemasukan',
      kategori: (jenis === 'Pemasukan' || !jenis) ? 'Pemasukan' : (kat || 'Pemasukan')
    };
  }

  function parseTransferRekening(rekStr) {
    const s = String(rekStr || '').trim();
    const parts = s.split(/\s*(?:->|→)\s*/);
    if (parts.length >= 2) {
      return { asal: parts[0].trim(), tujuan: parts[1].trim() };
    }
    return { asal: s, tujuan: '' };
  }

  function formatTanggalPdf(tglStr) {
    const s = normalizeDateStr(tglStr);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    return s || '-';
  }

  function parseRekeningList(rekValues) {
    const list = [];
    for (let i = 1; i < rekValues.length; i++) {
      const row = rekValues[i];
      if (!row || !row[1]) continue;
      list.push({
        rowIndex: i + 1,
        id: String(row[0] || `REK-${i + 1}`),
        nama: String(row[1]).trim(),
        tipe: String(row[2] || 'Platinum Debit').trim(),
        noHint: String(row[3] || '').trim(),
        saldoAwal: parseRupiah(row[4]),
        warna: String(row[5] || 'rose').trim(),
        status: String(row[6] || 'AKTIF').trim(),
        urutan: row[7] !== '' && row[7] !== undefined ? Number(row[7]) : i - 1,
        minSaldo: parseRupiah(row[8])
      });
    }
    list.sort((a, b) => a.urutan - b.urutan);
    return list;
  }

  function parseTxList(txValues) {
    const list = [];
    for (let i = 1; i < txValues.length; i++) {
      const row = txValues[i];
      if (!row || (!row[0] && !row[3])) continue;
      list.push({
        barisSheet: i + 1,
        tanggal: normalizeDateStr(row[0]),
        jenis: String(row[1] || '').trim(),
        kategori: String(row[2] || '').trim(),
        keterangan: String(row[3] || '').trim(),
        nominal: parseRupiah(row[4]),
        rekening: String(row[5] || '').trim(),
        id: String(row[6] || `ROW-${i + 1}`).trim()
      });
    }
    return list;
  }

  function computeSaldoRekening(rekRaw, allTx, blnStr, thnStr) {
    let totalSaldoRek = 0;
    const daftarRek = rekRaw.map((r, idx) => {
      let saldoAktual = r.saldoAwal;
      let masukPeriode = 0;
      let keluarPeriode = 0;

      allTx.forEach((tx) => {
        if (isRolloverId(tx.id)) return;
        const parts = tx.tanggal.split('-');
        const inPeriod = (thnStr === 'ALL' || parts[0] === thnStr) &&
          (blnStr === 'ALL' || String(Number(parts[1] || 0)) === blnStr);

        if (tx.jenis === 'Pemasukan' && tx.rekening === r.nama) {
          saldoAktual += tx.nominal;
          if (inPeriod) masukPeriode += tx.nominal;
        } else if (tx.jenis === 'Pengeluaran' && tx.rekening === r.nama) {
          saldoAktual -= tx.nominal;
          if (inPeriod) keluarPeriode += tx.nominal;
        } else if (tx.jenis === 'Transfer') {
          const p = parseTransferRekening(tx.rekening);
          if (p.asal === r.nama) {
            saldoAktual -= tx.nominal;
            if (inPeriod) keluarPeriode += tx.nominal;
          }
          if (p.tujuan === r.nama) {
            saldoAktual += tx.nominal;
            if (inPeriod) masukPeriode += tx.nominal;
          }
        }
      });

      totalSaldoRek += saldoAktual;
      return Object.assign({}, r, {
        urutan: idx,
        saldoAktual,
        masukPeriode,
        keluarPeriode,
        isLowBalance: r.minSaldo > 0 && saldoAktual < r.minSaldo
      });
    });

    return { daftarRek, totalSaldoRek };
  }

  function resolveRolloverTargetRek(rekValues, targetOpt) {
    const savedTarget = getConfigProp('ROLLOVER_TARGET_REK');
    const explicit = String(targetOpt || savedTarget || '').trim();
    if (explicit) return explicit;
    const daftarNama = [];
    for (let i = 1; i < rekValues.length; i++) {
      if (rekValues[i] && rekValues[i][1]) daftarNama.push(String(rekValues[i][1]).trim());
    }
    const bjbMatch = daftarNama.find((n) => n.toLowerCase().includes('bjb'));
    return bjbMatch || AUTO_ROLLOVER_CONFIG.TARGET_REKENING_DEFAULT || daftarNama[0] || '';
  }

  async function autoSweepInternal(targetRekeningOpt, ignoreDoneFlag, recalculateIfExists) {
    if (!AUTO_ROLLOVER_CONFIG.ENABLED) return { swept: false, reason: 'disabled' };

    const now = getNowJakarta();
    const periodeNow = now.periode;
    const rolloverDoneKey = `ROLLOVER_DONE_${periodeNow}`;
    if (!ignoreDoneFlag && getConfigProp(rolloverDoneKey) === '1') {
      return { swept: false, reason: 'already_checked_flag', id: `ROLLOVER-${periodeNow}` };
    }

    const periodePrev = hitungPeriodeSebelumnya(periodeNow);
    const rolloverId = `ROLLOVER-${periodeNow}`;
    const tglTanggal1 = `${periodeNow}-01`;
    const snap = await db().readAllSheets({ forceRefresh: true });
    const txValues = snap.txValues;
    const rekValues = snap.rekValues;

    let existingRowNum = -1;
    for (let i = 1; i < txValues.length; i++) {
      if (String((txValues[i] && txValues[i][6]) || '').trim() === rolloverId) {
        existingRowNum = i + 1;
        break;
      }
    }

    if (existingRowNum !== -1 && !recalculateIfExists) {
      setConfigProp(rolloverDoneKey, '1');
      return { swept: false, reason: 'already_exists', id: rolloverId };
    }

    const [prevY, prevM] = periodePrev.split('-').map(Number);
    let prevIn = 0;
    let prevOut = 0;
    for (let i = 1; i < txValues.length; i++) {
      const row = txValues[i];
      if (!row || !row[0]) continue;
      const tglStr = normalizeDateStr(row[0]);
      const parts = tglStr.split('-');
      if (Number(parts[0]) !== prevY || Number(parts[1]) !== prevM) continue;
      const jenis = String(row[1] || '').trim();
      const nom = parseRupiah(row[4]);
      if (jenis === 'Pemasukan') prevIn += nom;
      else if (jenis === 'Pengeluaran') prevOut += nom;
    }

    const sisaSaldo = prevIn - prevOut;
    const rekTujuan = resolveRolloverTargetRek(rekValues, targetRekeningOpt);
    const namaBlnPrev = buatNamaBulanPenuh(prevM);
    const ket = `Sisa Saldo ${namaBlnPrev} ${prevY} (Auto-Sweep)`;

    if (sisaSaldo <= 0) {
      if (existingRowNum !== -1 && recalculateIfExists) {
        await db().deleteRows(names().TRANSAKSI, [existingRowNum]);
      }
      setConfigProp(rolloverDoneKey, '1');
      return { swept: false, reason: 'no_surplus', sisaSaldo };
    }

    if (existingRowNum !== -1 && recalculateIfExists) {
      await db().batchUpdateValues([{
        range: `${qSheet(names().TRANSAKSI)}!A${existingRowNum}:G${existingRowNum}`,
        values: [[tglTanggal1, 'Pemasukan', 'Pemasukan', ket, sisaSaldo, rekTujuan, rolloverId]]
      }]);
      setConfigProp(rolloverDoneKey, '1');
      return { swept: true, updated: true, nominal: sisaSaldo, rekening: rekTujuan, tanggal: tglTanggal1, id: rolloverId };
    }

    await db().appendRows(names().TRANSAKSI, [
      [tglTanggal1, 'Pemasukan', 'Pemasukan', ket, sisaSaldo, rekTujuan, rolloverId]
    ]);
    setConfigProp(rolloverDoneKey, '1');
    return { swept: true, nominal: sisaSaldo, rekening: rekTujuan, tanggal: tglTanggal1, id: rolloverId };
  }

  async function triggerRolloverBulanan(targetRekeningOpt, recalculateIfExists) {
    return db().enqueueWrite(() =>
      autoSweepInternal(targetRekeningOpt, true, recalculateIfExists !== false)
    );
  }

  function getTargetRolloverRekening() {
    return {
      target: getConfigProp('ROLLOVER_TARGET_REK') || AUTO_ROLLOVER_CONFIG.TARGET_REKENING_DEFAULT
    };
  }

  function simpanTargetRolloverRekening(namaRekening) {
    const clean = String(namaRekening || '').trim();
    setConfigProp('ROLLOVER_TARGET_REK', clean);
    return { ok: true, target: clean };
  }

  async function buildRingkasanFromSnap(snap, bulanFilter, tahunFilter) {
    const now = getNowJakarta();
    const rawBln = (bulanFilter !== undefined && bulanFilter !== null && String(bulanFilter).trim() !== '')
      ? String(bulanFilter).trim().toUpperCase()
      : String(now.month);
    const blnStr = rawBln === 'ALL' ? 'ALL' : String(Number(rawBln) || now.month);

    const rawThn = (tahunFilter !== undefined && tahunFilter !== null && String(tahunFilter).trim() !== '')
      ? String(tahunFilter).trim().toUpperCase()
      : String(now.year);
    const thnStr = rawThn === 'ALL' ? 'ALL' : String(Number(rawThn) || now.year);
    const tahunTren = thnStr === 'ALL' ? now.year : Number(thnStr);

    const labelPeriode = blnStr === 'ALL'
      ? (thnStr === 'ALL' ? 'Semua Periode' : `Tahun ${thnStr}`)
      : `${buatNamaBulanPenuh(Number(blnStr))} ${thnStr === 'ALL' ? '' : thnStr}`.trim();

    const rekRaw = parseRekeningList(snap.rekValues);
    const allTx = parseTxList(snap.txValues);

    const txFiltered = allTx.filter((tx) => {
      const parts = tx.tanggal.split('-');
      const matchY = thnStr === 'ALL' || parts[0] === thnStr;
      const matchM = blnStr === 'ALL' || String(Number(parts[1] || 0)) === blnStr;
      return matchY && matchM;
    });

    let pemasukan = 0;
    let pengeluaran = 0;
    let savingPeriode = 0;
    const realisasiKat = { Kebutuhan: 0, Reward: 0, Saving: 0 };

    txFiltered.forEach((tx) => {
      const nom = Number(tx.nominal) || 0;
      const isRoll = isRolloverId(tx.id);
      if (tx.jenis === 'Pemasukan') {
        if (!(blnStr === 'ALL' && isRoll)) pemasukan += nom;
      } else if (tx.jenis === 'Pengeluaran') {
        pengeluaran += nom;
        if (realisasiKat[tx.kategori] !== undefined) realisasiKat[tx.kategori] += nom;
        if (tx.kategori === 'Saving') savingPeriode += nom;
      }
    });

    let totalSavingAll = 0;
    allTx.forEach((tx) => {
      if (tx.jenis === 'Pengeluaran' && tx.kategori === 'Saving') {
        totalSavingAll += tx.nominal;
      }
    });

    const { daftarRek, totalSaldoRek } = computeSaldoRekening(rekRaw, allTx, blnStr, thnStr);
    const jumlahTxTanpaRekening = allTx.filter((t) => !t.rekening).length;

    const trenBulanan = NAMA_BULAN_SINGKAT.map((namaBulan, idx) => {
      const mNum = idx + 1;
      let mIn = 0;
      let mOut = 0;
      let mSave = 0;
      allTx.forEach((tx) => {
        const parts = tx.tanggal.split('-');
        if (Number(parts[0]) === tahunTren && Number(parts[1]) === mNum) {
          if (tx.jenis === 'Pemasukan' && !isRolloverId(tx.id)) {
            mIn += tx.nominal;
          } else if (tx.jenis === 'Pengeluaran') {
            mOut += tx.nominal;
            if (tx.kategori === 'Saving') mSave += tx.nominal;
          }
        }
      });
      return { namaBulan, pemasukan: mIn, pengeluaran: mOut, tabungan: mSave };
    });

    const planBulan = blnStr === 'ALL' ? now.month : Number(blnStr);
    const planTahun = thnStr === 'ALL' ? now.year : Number(thnStr);
    const periodeKey = `${planTahun}-${String(planBulan).padStart(2, '0')}`;
    const prevPeriodeKey = hitungPeriodeSebelumnya(periodeKey);
    const maxDayTarget = getDaysInMonth(planTahun, planBulan);

    let planValues = snap.planValues;
    const hasCurrentPlans = planValues.slice(1).some((r) =>
      r && String(r[1]) === 'POS_RENCANA' && normalizePeriodeKey(r[2]) === periodeKey
    );

    if (!hasCurrentPlans) {
      const recurringFromPrev = planValues.slice(1).filter((r) =>
        r && String(r[1]) === 'POS_RENCANA' &&
        normalizePeriodeKey(r[2]) === prevPeriodeKey &&
        isRutinFlag(r[8])
      );
      if (recurringFromPrev.length > 0) {
        await db().enqueueWrite(async () => {
          const freshSnap = await db().readAllSheets({ forceRefresh: true });
          const stillEmpty = !freshSnap.planValues.slice(1).some((r) =>
            r && String(r[1]) === 'POS_RENCANA' && normalizePeriodeKey(r[2]) === periodeKey
          );
          if (stillEmpty) {
            const rowsToAdd = recurringFromPrev.map((r) => {
              const oldTgl = normalizeDateStr(r[6]);
              const rawDay = Number((oldTgl.split('-')[2] || '1').replace(/[^0-9]/g, '')) || 1;
              const safeDay = String(Math.min(Math.max(1, rawDay), maxDayTarget)).padStart(2, '0');
              return [
                generateId('PLAN'),
                'POS_RENCANA',
                periodeKey,
                String(r[3] || 'Kebutuhan'),
                String(r[4] || 'Pos Rutin'),
                parseRupiah(r[5]),
                `${periodeKey}-${safeDay}`,
                'RENCANA',
                'RUTIN',
                ''
              ];
            });
            await db().appendRows(names().PERENCANAAN, rowsToAdd);
          }
        });
        planValues = (await db().readAllSheets({ forceRefresh: true })).planValues;
      }
    }

    const allPlan = [];
    for (let i = 1; i < planValues.length; i++) {
      const row = planValues[i];
      if (!row || (!row[0] && !row[4])) continue;
      const tglVal = normalizeDateStr(row[6]);
      const status = String(row[7] || 'RENCANA').trim();
      const nominalRencana = parseRupiah(row[5]);
      const hasNomReal = row[9] !== undefined && row[9] !== null && String(row[9]).trim() !== '';
      const nominalRealisasi = status === 'TEREALISASI'
        ? (hasNomReal ? parseRupiah(row[9]) : nominalRencana)
        : null;
      allPlan.push({
        rowIndex: i + 1,
        id: String(row[0] || `PLAN-${i + 1}`),
        tipe: String(row[1] || 'POS_RENCANA').trim(),
        periode: normalizePeriodeKey(row[2]),
        kategori: String(row[3] || 'Kebutuhan').trim(),
        nama: String(row[4] || '').trim(),
        nominal: nominalRencana,
        nominalRealisasi,
        selisihRealisasi: nominalRealisasi !== null ? (nominalRealisasi - nominalRencana) : null,
        tanggal: tglVal,
        targetBulan: tglVal,
        status,
        rutin: isRutinFlag(row[8])
      });
    }

    const estRow = allPlan.find((p) => p.tipe === 'ESTIMASI' && p.periode === periodeKey);
    const estKeluarRow = allPlan.find((p) => p.tipe === 'ESTIMASI_PENGELUARAN' && p.periode === periodeKey);
    const daftarRencana = allPlan.filter((p) => p.tipe === 'POS_RENCANA' && p.periode === periodeKey);
    const daftarRencanaBulanLalu = allPlan.filter((p) => p.tipe === 'POS_RENCANA' && p.periode === prevPeriodeKey);
    const totalDirencanakan = daftarRencana.reduce((s, r) => s + r.nominal, 0);
    const totalRealisasiPerencanaan = daftarRencana
      .filter((r) => r.status === 'TEREALISASI')
      .reduce((s, r) => s + (r.nominalRealisasi !== null ? r.nominalRealisasi : r.nominal), 0);

    const alokasiRencana = ['Kebutuhan', 'Reward', 'Saving'].map((kat) => ({
      kategori: kat,
      totalDirencanakan: daftarRencana.filter((r) => r.kategori === kat).reduce((s, r) => s + r.nominal, 0)
    }));

    const alokasi = ['Kebutuhan', 'Reward', 'Saving'].map((kat) => ({
      kategori: kat,
      realisasi: realisasiKat[kat] || 0,
      persenDariPengeluaran: pengeluaran > 0 ? Math.round(((realisasiKat[kat] || 0) / pengeluaran) * 100) : 0
    }));

    const savingRatio = pemasukan > 0 ? (savingPeriode / pemasukan) : 0;
    const skor = (pemasukan === 0 && pengeluaran === 0)
      ? 50
      : Math.max(15, Math.min(98, Math.round(55 + savingRatio * 120 - (pengeluaran > pemasukan ? 25 : 0))));
    const predikat = skor >= 75 ? 'Sangat Sehat' : (skor >= 50 ? 'Cukup Terkendali' : 'Perlu Evaluasi');
    const warna = skor >= 75 ? 'green' : (skor >= 50 ? 'amber' : 'red');

    const yearsSet = new Set([now.year, now.year + 1, tahunTren, planTahun]);
    allTx.forEach((t) => {
      const yNum = Number(t.tanggal.split('-')[0]);
      if (yNum) yearsSet.add(yNum);
    });

    const riwayatSorted = txFiltered.slice().sort((a, b) => {
      const cmp = b.tanggal.localeCompare(a.tanggal);
      return cmp !== 0 ? cmp : (b.barisSheet - a.barisSheet);
    });

    return {
      bulanAktif: blnStr,
      tahunAktif: thnStr,
      tahunTren,
      daftarTahun: Array.from(yearsSet).sort((a, b) => b - a),
      labelPeriode,
      totalDatabaseKeseluruhan: allTx.length,
      pemasukan,
      pengeluaran,
      saldo: pemasukan - pengeluaran,
      rolloverTargetRekening: getConfigProp('ROLLOVER_TARGET_REK') || AUTO_ROLLOVER_CONFIG.TARGET_REKENING_DEFAULT,
      akumulasiTabungan: {
        totalSaving: totalSavingAll,
        totalGabungan: totalSavingAll,
        penambahanPeriode: savingPeriode
      },
      skorKesehatan: {
        skor,
        predikat,
        warna,
        ringkasan: `Rasio tabungan (Saving) periode ini ${Math.round(savingRatio * 100)}% dari pemasukan.`
      },
      rekening: {
        daftar: daftarRek,
        totalSaldo: totalSaldoRek,
        jumlahTxTanpaRekening
      },
      alokasi,
      riwayat: riwayatSorted,
      trenBulanan,
      perencanaan: {
        periode: periodeKey,
        labelPeriode: `${buatNamaBulanPenuh(planBulan)} ${planTahun}`,
        isFallbackPeriode: blnStr === 'ALL' || thnStr === 'ALL',
        estimasiPemasukan: estRow ? estRow.nominal : 0,
        estimasiPengeluaran: estKeluarRow ? estKeluarRow.nominal : 0,
        totalDirencanakan,
        totalRealisasiPerencanaan,
        alokasiRencana,
        daftarRencana,
        daftarRencanaBulanLalu
      }
    };
  }

  async function getRingkasan(bulanFilter, tahunFilter, options) {
    const opts = options || {};
    await db().ensureSpreadsheet();
    const now = getNowJakarta();
    const rolloverDoneKey = `ROLLOVER_DONE_${now.periode}`;
    if (AUTO_ROLLOVER_CONFIG.ENABLED && getConfigProp(rolloverDoneKey) !== '1') {
      await db().enqueueWrite(() => autoSweepInternal(null, false, false));
    }
    const snap = await db().readAllSheets({ forceRefresh: Boolean(opts.skipCache) });
    return buildRingkasanFromSnap(snap, bulanFilter, tahunFilter);
  }

  async function simpanTransaksi(payload) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const id = payload.id || generateId('TX');
      for (let i = 1; i < snap.txValues.length; i++) {
        if (String((snap.txValues[i] && snap.txValues[i][6]) || '') === String(id)) return;
      }
      const norm = normalizeJenisKategori(payload.jenis, payload.kategori);
      const nom = parseRupiah(payload.nominal);
      const tgl = normalizeDateStr(payload.tanggal || getNowJakarta().dateStr);
      await db().appendRows(names().TRANSAKSI, [[
        tgl, norm.jenis, norm.kategori, payload.keterangan || norm.kategori, nom, payload.rekening || '', id
      ]]);
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function transferAntarRekening(payload) {
    await db().enqueueWrite(async () => {
      const rekAsal = String(payload.rekAsal || '').trim();
      const rekTujuan = String(payload.rekTujuan || '').trim();
      if (!rekAsal || !rekTujuan) {
        throw new Error('Rekening asal dan rekening tujuan tidak boleh kosong.');
      }
      const snap = await db().readAllSheets({ forceRefresh: true });
      const mainId = payload.id || generateId('TX');
      for (let i = 1; i < snap.txValues.length; i++) {
        if (String((snap.txValues[i] && snap.txValues[i][6]) || '') === String(mainId)) return;
      }
      const nom = parseRupiah(payload.nominal);
      const admin = parseRupiah(payload.biayaAdmin);
      const tgl = normalizeDateStr(payload.tanggal || getNowJakarta().dateStr);
      const rows = [[
        tgl, 'Transfer', 'Transfer',
        payload.keterangan || `Transfer ${rekAsal} ke ${rekTujuan}`,
        nom, `${rekAsal} -> ${rekTujuan}`, mainId
      ]];
      if (admin > 0) {
        rows.push([
          tgl, 'Pengeluaran', 'Kebutuhan',
          `Biaya Admin Transfer (${rekAsal})`,
          admin, rekAsal, `FEE-LINK:${mainId}`
        ]);
      }
      await db().appendRows(names().TRANSAKSI, rows);
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function editTransaksi(payload) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.txValues;
      const requestedId = payload.id ? String(payload.id).trim() : '';
      let targetRow = -1;

      if (requestedId) {
        for (let i = 1; i < values.length; i++) {
          if (String((values[i] && values[i][6]) || '').trim() === requestedId) {
            targetRow = i + 1;
            break;
          }
        }
        if (targetRow === -1) {
          throw new Error(`Transaksi dengan ID "${requestedId}" tidak ditemukan. Muat ulang data lalu coba lagi.`);
        }
      } else if (payload.barisSheet) {
        const candidate = Number(payload.barisSheet);
        if (candidate > 1 && candidate <= values.length) targetRow = candidate;
      }

      if (targetRow <= 1 || targetRow > values.length) {
        throw new Error('Transaksi yang akan diedit tidak ditemukan.');
      }

      const oldRow = values[targetRow - 1] || [];
      const txId = String(oldRow[6] || '').trim();
      const prevJenis = String(oldRow[1] || '').trim();
      const tgl = normalizeDateStr(payload.tanggal);
      const norm = normalizeJenisKategori(payload.jenis, payload.kategori);
      const nom = parseRupiah(payload.nominal);
      const rekStr = String(payload.rekening || '').trim();

      const updates = [{
        range: `${qSheet(names().TRANSAKSI)}!A${targetRow}:F${targetRow}`,
        values: [[tgl, norm.jenis, norm.kategori, String(payload.keterangan || norm.kategori).trim(), nom, rekStr]]
      }];

      const rowsToDelete = [];
      if (txId) {
        const feeId = `FEE-LINK:${txId}`;
        if (norm.jenis === 'Transfer') {
          const parsed = parseTransferRekening(rekStr);
          for (let r = 1; r < values.length; r++) {
            if (String((values[r] && values[r][6]) || '').trim() === feeId) {
              const feeRow = r + 1;
              updates.push({ range: `${qSheet(names().TRANSAKSI)}!A${feeRow}`, values: [[tgl]] });
              if (parsed.asal) {
                updates.push({ range: `${qSheet(names().TRANSAKSI)}!D${feeRow}`, values: [[`Biaya Admin Transfer (${parsed.asal})`]] });
                updates.push({ range: `${qSheet(names().TRANSAKSI)}!F${feeRow}`, values: [[parsed.asal]] });
              }
              break;
            }
          }
        } else if (prevJenis === 'Transfer') {
          for (let r = 1; r < values.length; r++) {
            if (String((values[r] && values[r][6]) || '').trim() === feeId) {
              rowsToDelete.push(r + 1);
            }
          }
        }
      }

      await db().batchUpdateValues(updates);
      if (rowsToDelete.length > 0) {
        await db().deleteRows(names().TRANSAKSI, rowsToDelete);
      }
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function hapusTransaksi(arg0, bln, thn) {
    const isObj = typeof arg0 === 'object' && arg0 !== null;
    const txId = isObj ? arg0.id : null;
    const baris = isObj ? Number(arg0.barisSheet) : Number(arg0);
    const bulanFilter = isObj ? arg0.bulanFilter : bln;
    const tahunFilter = isObj ? arg0.tahunFilter : thn;

    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.txValues;
      let resolvedId = txId ? String(txId).trim() : '';
      if (!resolvedId && baris > 1 && baris <= values.length) {
        resolvedId = String((values[baris - 1] && values[baris - 1][6]) || '').trim();
      }
      const feeId = resolvedId ? `FEE-LINK:${resolvedId}` : '';
      const toDelete = [];
      for (let i = 1; i < values.length; i++) {
        const rowId = String((values[i] && values[i][6]) || '').trim();
        if ((resolvedId && rowId === resolvedId) || (feeId && rowId === feeId)) {
          toDelete.push(i + 1);
        }
      }
      if (toDelete.length === 0 && !resolvedId && baris > 1 && baris <= values.length) {
        toDelete.push(baris);
      }
      if (toDelete.length > 0) {
        await db().deleteRows(names().TRANSAKSI, toDelete);
      }
    });
    return getRingkasan(bulanFilter, tahunFilter, { skipCache: true });
  }

  async function simpanRekening(payload) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.rekValues;
      const namaBaru = String(payload.nama || '').trim();
      if (!namaBaru) throw new Error('Nama kartu ATM / dompet tidak boleh kosong.');

      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        if (!row) continue;
        if (String(row[0] || '') !== String(payload.id || '') &&
            String(row[1] || '').trim().toLowerCase() === namaBaru.toLowerCase()) {
          throw new Error(`Nama kartu/dompet "${namaBaru}" sudah terdaftar.`);
        }
      }

      const saldoAwalVal = parseRupiah(payload.saldoAwal);
      const minSaldoVal = Math.max(0, parseRupiah(payload.minSaldo));

      if (payload.id) {
        const updates = [];
        for (let i = 1; i < values.length; i++) {
          const row = values[i];
          if (row && String(row[0]) === String(payload.id)) {
            const oldNama = String(row[1] || '').trim();
            const rowNum = i + 1;
            updates.push({
              range: `${qSheet(names().REKENING)}!B${rowNum}:F${rowNum}`,
              values: [[namaBaru, payload.tipe || 'Platinum Debit', payload.noHint || '', saldoAwalVal, payload.warna || 'rose']]
            });
            updates.push({
              range: `${qSheet(names().REKENING)}!I${rowNum}`,
              values: [[minSaldoVal]]
            });

            if (oldNama && oldNama !== namaBaru) {
              const txVals = snap.txValues;
              for (let r = 1; r < txVals.length; r++) {
                const txRow = txVals[r];
                if (!txRow) continue;
                const rekCell = String(txRow[5] || '').trim();
                if (rekCell === oldNama) {
                  updates.push({ range: `${qSheet(names().TRANSAKSI)}!F${r + 1}`, values: [[namaBaru]] });
                } else if (String(txRow[1] || '') === 'Transfer') {
                  const p = parseTransferRekening(rekCell);
                  if (p.asal === oldNama || p.tujuan === oldNama) {
                    const a = p.asal === oldNama ? namaBaru : p.asal;
                    const t = p.tujuan === oldNama ? namaBaru : p.tujuan;
                    updates.push({ range: `${qSheet(names().TRANSAKSI)}!F${r + 1}`, values: [[`${a} -> ${t}`]] });
                  }
                }
              }
              if (getConfigProp('ROLLOVER_TARGET_REK') === oldNama) {
                setConfigProp('ROLLOVER_TARGET_REK', namaBaru);
              }
            }
            break;
          }
        }
        if (updates.length > 0) await db().batchUpdateValues(updates);
      } else {
        await db().appendRows(names().REKENING, [[
          generateId('REK'), namaBaru, payload.tipe || 'Platinum Debit', payload.noHint || '',
          saldoAwalVal, payload.warna || 'rose', 'AKTIF', values.length, minSaldoVal
        ]]);
      }
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function simpanUrutanRekening(orderedIds, bln, thn) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.rekValues;
      const orderMap = {};
      (orderedIds || []).forEach((id, idx) => { orderMap[String(id)] = idx; });
      const updates = [];
      for (let i = 1; i < values.length; i++) {
        const id = String((values[i] && values[i][0]) || '');
        if (orderMap[id] !== undefined) {
          updates.push({
            range: `${qSheet(names().REKENING)}!H${i + 1}`,
            values: [[orderMap[id]]]
          });
        }
      }
      if (updates.length > 0) await db().batchUpdateValues(updates);
    });
    return getRingkasan(bln, thn, { skipCache: true });
  }

  async function hapusRekening(id, bln, thn) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.rekValues;
      let deletedNama = '';
      let targetRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (values[i] && String(values[i][0]) === String(id)) {
          deletedNama = String(values[i][1] || '').trim();
          targetRow = i + 1;
          break;
        }
      }
      if (targetRow === -1) return;
      await db().deleteRows(names().REKENING, [targetRow]);

      if (deletedNama && getConfigProp('ROLLOVER_TARGET_REK') === deletedNama) {
        const remaining = values
          .slice(1)
          .filter((r) => r && String(r[0]) !== String(id))
          .map((r) => String(r[1] || '').trim())
          .filter(Boolean);
        const bjbMatch = remaining.find((n) => n.toLowerCase().includes('bjb'));
        const replacement = bjbMatch || remaining[0] || '';
        if (replacement) setConfigProp('ROLLOVER_TARGET_REK', replacement);
        else deleteConfigProp('ROLLOVER_TARGET_REK');
      }
    });
    return getRingkasan(bln, thn, { skipCache: true });
  }

  async function sesuaikanSaldoRekening(payload) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const adjId = payload.id || '';
      if (adjId) {
        for (let i = 1; i < snap.txValues.length; i++) {
          if (String((snap.txValues[i] && snap.txValues[i][6]) || '').trim() === String(adjId)) return;
        }
      }
      const rekRaw = parseRekeningList(snap.rekValues);
      const allTx = parseTxList(snap.txValues);
      const { daftarRek } = computeSaldoRekening(rekRaw, allTx, 'ALL', 'ALL');
      const rek = daftarRek.find((r) => r.nama === payload.namaRekening);
      if (!rek) return;
      const selisih = parseRupiah(payload.saldoAktual) - rek.saldoAktual;
      if (selisih === 0) return;

      await db().appendRows(names().TRANSAKSI, [[
        getNowJakarta().dateStr,
        selisih > 0 ? 'Pemasukan' : 'Pengeluaran',
        selisih > 0 ? 'Pemasukan' : 'Kebutuhan',
        `Penyesuaian Saldo (${payload.namaRekening})`,
        Math.abs(selisih),
        payload.namaRekening,
        adjId || generateId('ADJ')
      ]]);
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function upsertEstimasi(tipe, prefix, label, periode, nominal, bln, thn) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.planValues;
      const periodeNorm = normalizePeriodeKey(periode);
      const nom = parseRupiah(nominal);
      let foundRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (values[i] && String(values[i][1]) === tipe && normalizePeriodeKey(values[i][2]) === periodeNorm) {
          foundRow = i + 1;
          break;
        }
      }
      if (foundRow !== -1) {
        await db().batchUpdateValues([{
          range: `${qSheet(names().PERENCANAAN)}!F${foundRow}`,
          values: [[nom]]
        }]);
      } else {
        await db().appendRows(names().PERENCANAAN, [[
          generateId(prefix), tipe, periodeNorm, label === 'Estimasi Pemasukan' ? 'Pemasukan' : 'Pengeluaran',
          label, nom, periodeNorm, 'AKTIF', '', ''
        ]]);
      }
    });
    return getRingkasan(bln, thn, { skipCache: true });
  }

  function simpanEstimasiPemasukan(periode, nominal, bln, thn) {
    return upsertEstimasi('ESTIMASI', 'EST', 'Estimasi Pemasukan', periode, nominal, bln, thn);
  }

  function simpanEstimasiPengeluaran(periode, nominal, bln, thn) {
    return upsertEstimasi('ESTIMASI_PENGELUARAN', 'ESTK', 'Estimasi Pengeluaran', periode, nominal, bln, thn);
  }

  async function simpanItemPerencanaan(payload) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const planId = payload.id || generateId('PLAN');
      for (let i = 1; i < snap.planValues.length; i++) {
        if (snap.planValues[i] && String(snap.planValues[i][0]) === String(planId)) return;
      }
      const periodeNorm = normalizePeriodeKey(payload.periode);
      const targetTgl = normalizeDateStr(payload.targetTanggal || periodeNorm);
      await db().appendRows(names().PERENCANAAN, [[
        planId, payload.tipe || 'POS_RENCANA', periodeNorm,
        payload.kategori || 'Kebutuhan', payload.nama || 'Pos Rencana',
        parseRupiah(payload.nominal), targetTgl,
        payload.status || 'RENCANA', payload.rutin ? 'RUTIN' : '', ''
      ]]);
    });
    return getRingkasan(payload.bulanFilter, payload.tahunFilter, { skipCache: true });
  }

  async function realisasikanRencana(arg0, bln, thn) {
    const isObj = typeof arg0 === 'object' && arg0 !== null;
    const planId = isObj ? arg0.id : arg0;
    const rekening = isObj ? (arg0.rekening || '') : '';
    const tanggal = (isObj && arg0.tanggal) ? normalizeDateStr(arg0.tanggal) : getNowJakarta().dateStr;
    const hasCustomNom = isObj && arg0.nominalAktual !== undefined && arg0.nominalAktual !== null && String(arg0.nominalAktual).trim() !== '';
    const bulanFilter = isObj ? arg0.bulanFilter : bln;
    const tahunFilter = isObj ? arg0.tahunFilter : thn;

    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.planValues;
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        if (row && String(row[0]) === String(planId) && String(row[7]) !== 'TEREALISASI') {
          const nomRencana = parseRupiah(row[5]);
          const nomAktual = hasCustomNom ? Math.max(0, parseRupiah(arg0.nominalAktual)) : nomRencana;
          const rowNum = i + 1;
          await db().batchUpdateValues([
            { range: `${qSheet(names().PERENCANAAN)}!H${rowNum}`, values: [['TEREALISASI']] },
            { range: `${qSheet(names().PERENCANAAN)}!J${rowNum}`, values: [[nomAktual]] }
          ]);
          await db().appendRows(names().TRANSAKSI, [[
            tanggal, 'Pengeluaran', String(row[3] || 'Kebutuhan'),
            String(row[4] || 'Pos Rencana'), nomAktual, rekening,
            (isObj && arg0.txId) ? arg0.txId : generateId('TX')
          ]]);
          break;
        }
      }
    });
    return getRingkasan(bulanFilter, tahunFilter, { skipCache: true });
  }

  async function hapusItemPerencanaan(id, bln, thn) {
    await db().enqueueWrite(async () => {
      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.planValues;
      for (let i = 1; i < values.length; i++) {
        if (values[i] && String(values[i][0]) === String(id)) {
          await db().deleteRows(names().PERENCANAAN, [i + 1]);
          break;
        }
      }
    });
    return getRingkasan(bln, thn, { skipCache: true });
  }

  async function salinRencanaBulk(dariPeriode, kePeriode, bln, thn) {
    let copiedCount = 0;
    await db().enqueueWrite(async () => {
      const srcKey = normalizePeriodeKey(dariPeriode);
      const dstKey = normalizePeriodeKey(kePeriode);
      if (!srcKey || !dstKey || srcKey === dstKey) return;

      const snap = await db().readAllSheets({ forceRefresh: true });
      const values = snap.planValues;
      const dstParts = dstKey.split('-');
      const maxDayDst = getDaysInMonth(Number(dstParts[0]), Number(dstParts[1]));

      const existingSet = new Set();
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        if (row && String(row[1]) === 'POS_RENCANA' && normalizePeriodeKey(row[2]) === dstKey) {
          existingSet.add(`${String(row[3] || 'Kebutuhan').trim().toLowerCase()}|${String(row[4] || '').trim().toLowerCase()}|${parseRupiah(row[5])}`);
        }
      }

      const rowsToAppend = [];
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        if (row && String(row[1]) === 'POS_RENCANA' && normalizePeriodeKey(row[2]) === srcKey) {
          const kat = String(row[3] || 'Kebutuhan').trim();
          const nama = String(row[4] || 'Pos Rencana').trim();
          const nom = parseRupiah(row[5]);
          const sig = `${kat.toLowerCase()}|${nama.toLowerCase()}|${nom}`;
          if (existingSet.has(sig)) continue;

          const oldTgl = normalizeDateStr(row[6]);
          const rawDay = Number((oldTgl.split('-')[2] || '1').replace(/[^0-9]/g, '')) || 1;
          const safeDay = String(Math.min(Math.max(1, rawDay), maxDayDst)).padStart(2, '0');
          rowsToAppend.push([
            generateId('PLAN'), 'POS_RENCANA', dstKey, kat, nama, nom,
            `${dstKey}-${safeDay}`, 'RENCANA', isRutinFlag(row[8]) ? 'RUTIN' : '', ''
          ]);
          existingSet.add(sig);
        }
      }

      if (rowsToAppend.length > 0) {
        await db().appendRows(names().PERENCANAAN, rowsToAppend);
        copiedCount = rowsToAppend.length;
      }
    });
    const res = await getRingkasan(bln, thn, { skipCache: true });
    res._copiedCount = copiedCount;
    return res;
  }

  function cekStatusGeminiKey() {
    const key = getConfigProp('GEMINI_API_KEY');
    return {
      hasKey: key.length > 0,
      masked: key ? `••••••••${key.slice(-4)}` : ''
    };
  }

  function simpanGeminiApiKey(apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) throw new Error('API Key tidak boleh kosong.');
    setConfigProp('GEMINI_API_KEY', cleanKey);
    return { hasKey: true, masked: `••••••••${cleanKey.slice(-4)}` };
  }

  function hapusGeminiApiKey() {
    deleteConfigProp('GEMINI_API_KEY');
    return { ok: true };
  }

  async function tanyaAiKeuangan(bulanFilter, tahunFilter, pertanyaanUser) {
    const ringkasan = await getRingkasan(bulanFilter, tahunFilter);
    const apiKey = getConfigProp('GEMINI_API_KEY');
    const fokus = String(pertanyaanUser || '').trim() || 'Audit kesehatan keuangan periode aktif dan berikan 3 rekomendasi praktis.';
    const fmt = (n) => 'Rp' + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const daftarKartuStr = ringkasan.rekening.daftar.map((r) => `${r.nama} (${r.tipe}): ${fmt(r.saldoAktual)}`).join(', ') || 'Belum ada kartu';
    const alokasiRealStr = ringkasan.alokasi.map((a) => `${a.kategori}: ${fmt(a.realisasi)} (${a.persenDariPengeluaran}%)`).join(', ');
    const alokasiRencanaStr = ringkasan.perencanaan.alokasiRencana.map((a) => `${a.kategori}: ${fmt(a.totalDirencanakan)}`).join(', ');

    if (!apiKey) {
      return {
        mode: 'Advisor Lokal',
        skorInfo: ringkasan.skorKesehatan,
        jawaban:
          `### Ringkasan Periode ${ringkasan.labelPeriode}\n` +
          `> Fokus: **${fokus}** (Pasang API Key Gemini di ikon ⚙ untuk analisis AI mendalam)\n` +
          `- Total Pemasukan: **${fmt(ringkasan.pemasukan)}**\n` +
          `- Total Pengeluaran: **${fmt(ringkasan.pengeluaran)}** (${alokasiRealStr})\n` +
          `- Sisa Saldo Periode: **${fmt(ringkasan.saldo)}**\n` +
          `- Total Saldo ATM & Tunai: **${fmt(ringkasan.rekening.totalSaldo)}** (${daftarKartuStr})\n` +
          `- Total Pos Rencana Aktif: **${fmt(ringkasan.perencanaan.totalDirencanakan)}** (Terealisasi: **${fmt(ringkasan.perencanaan.totalRealisasiPerencanaan)}**)\n\n` +
          `### Rekomendasi Tindakan\n` +
          `1. Pastikan rasio **Saving** berada di kisaran 20% dari pemasukan bulanan.\n` +
          `2. Evaluasi selisih antara sisa saldo periode dengan pos rencana yang belum direalisasikan.`
      };
    }

    const barisEstimasi = [];
    if (ringkasan.perencanaan.estimasiPemasukan > 0) barisEstimasi.push(`- Estimasi Pemasukan Rencana: ${fmt(ringkasan.perencanaan.estimasiPemasukan)}`);
    if (ringkasan.perencanaan.estimasiPengeluaran > 0) barisEstimasi.push(`- Estimasi Pengeluaran Rencana: ${fmt(ringkasan.perencanaan.estimasiPengeluaran)}`);

    const promptSystem =
      `Anda adalah AI Financial Advisor pribadi yang tajam, praktis, dan terstruktur dalam Bahasa Indonesia. ` +
      `Gunakan format Markdown ringkas (### Subjudul, > kutipan singkat, poin daftar, dan **tebal** untuk angka penting). ` +
      `Data keuangan pengguna pada periode ${ringkasan.labelPeriode}:\n` +
      `- Pemasukan: ${fmt(ringkasan.pemasukan)}\n` +
      `- Pengeluaran: ${fmt(ringkasan.pengeluaran)} (${alokasiRealStr})\n` +
      `- Sisa Saldo Periode: ${fmt(ringkasan.saldo)}\n` +
      `- Akumulasi Tabungan (Saving): ${fmt(ringkasan.akumulasiTabungan.totalGabungan)}\n` +
      `- Total Saldo Rekening ATM & Tunai: ${fmt(ringkasan.rekening.totalSaldo)} (${daftarKartuStr})\n` +
      `- Total Pos Rencana (${ringkasan.perencanaan.labelPeriode}): ${fmt(ringkasan.perencanaan.totalDirencanakan)} (${alokasiRencanaStr})\n` +
      `- Total Realisasi dari Perencanaan: ${fmt(ringkasan.perencanaan.totalRealisasiPerencanaan)}\n` +
      (barisEstimasi.length ? barisEstimasi.join('\n') + '\n' : '') +
      `Pertanyaan Pengguna: ${fokus}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: promptSystem }] }] })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      throw new Error((json.error && json.error.message) || `Gagal menghubungi Gemini API (HTTP ${res.status}).`);
    }
    const textOut = (json.candidates && json.candidates[0] && json.candidates[0].content &&
      json.candidates[0].content.parts && json.candidates[0].content.parts[0] &&
      json.candidates[0].content.parts[0].text) || 'Tidak ada respons dari AI.';

    return {
      mode: 'Gemini 3.5 Flash-Lite',
      skorInfo: ringkasan.skorKesehatan,
      jawaban: textOut
    };
  }

  async function generateLaporanPdf(bulanFilter, tahunFilter, rekeningFilter) {
    const cfg = PDF_TEMPLATE_CONFIG;
    const ringkasan = await getRingkasan(bulanFilter, tahunFilter);
    const rekTarget = String(rekeningFilter || 'ALL').trim() || 'ALL';
    const fmt = (n) => {
      const val = Math.round(Number(n) || 0);
      const abs = Math.abs(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      return (val < 0 ? '-Rp' : 'Rp') + abs;
    };
    const fmtAbs = (n) => 'Rp' + Math.abs(Math.round(Number(n) || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const tglCetak = getNowJakarta().displayTimestamp;
    const orient = cfg.ORIENTATION === 'landscape' ? 'landscape' : 'portrait';
    const isAllMonths = String(ringkasan.bulanAktif) === 'ALL';

    const labelFilter = rekTarget === 'ALL'
      ? 'Semua Rekening'
      : (rekTarget === 'UNASSIGNED' ? 'Tanpa Rekening' : rekTarget);

    const txList = ringkasan.riwayat.filter((tx) => {
      if (rekTarget === 'ALL') return true;
      if (rekTarget === 'UNASSIGNED') return !tx.rekening;
      if (tx.jenis === 'Transfer') {
        const p = parseTransferRekening(tx.rekening);
        return p.asal === rekTarget || p.tujuan === rekTarget;
      }
      return tx.rekening === rekTarget;
    });

    let sumIn = 0; let sumOut = 0; let sumTrf = 0;
    let sumInCard = 0; let sumOutCard = 0; let rolloverCount = 0;
    txList.forEach((tx) => {
      const nom = Number(tx.nominal) || 0;
      const isRoll = isRolloverId(tx.id);
      if (isRoll) rolloverCount++;
      if (tx.jenis === 'Pemasukan') {
        if (!(isAllMonths && isRoll)) sumIn += nom;
        if (!isRoll) sumInCard += nom;
      } else if (tx.jenis === 'Pengeluaran') {
        sumOut += nom;
        sumOutCard += nom;
      } else if (tx.jenis === 'Transfer') {
        sumTrf += nom;
        if (rekTarget !== 'ALL' && rekTarget !== 'UNASSIGNED') {
          const p = parseTransferRekening(tx.rekening);
          if (p.asal === rekTarget) sumOutCard += nom;
          if (p.tujuan === rekTarget) sumInCard += nom;
        }
      }
    });

    const isFilteredByCard = rekTarget !== 'ALL';
    const netFiltered = isFilteredByCard ? (sumInCard - sumOutCard) : (sumIn - sumOut);
    const skorObj = ringkasan.skorKesehatan || { skor: 0, predikat: '-', warna: 'amber' };
    const skorPalette = skorObj.warna === 'green'
      ? { bg: '#ECFDF5', border: '#6EE7B7', text: cfg.EMERALD_COLOR }
      : (skorObj.warna === 'red'
        ? { bg: '#FFF1F2', border: '#FDA4AF', text: cfg.ROSE_COLOR }
        : { bg: '#FFFBEB', border: '#FCD34D', text: cfg.AMBER_COLOR });

    const skorBadgeHtml = cfg.TAMPILKAN_SKOR ? `
      <table align="right" style="border-collapse:collapse;">
        <tr>
          <td style="background:${skorPalette.bg};border:1px solid ${skorPalette.border};padding:5px 10px;text-align:right;">
            <div style="font-size:7px;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">Skor Kesehatan</div>
            <div style="font-size:11px;font-weight:bold;color:${skorPalette.text};margin-top:1px;">${skorObj.skor}/100 &bull; ${escapeHtml(skorObj.predikat)}</div>
          </td>
        </tr>
      </table>` : '';

    const kpiCardsHtml = `
      <table class="kpi-wrap">
        <tr>
          <td class="kpi-card" style="border-top:3px solid ${cfg.EMERALD_COLOR};"><div class="kpi-label">Pemasukan Periode</div><div class="kpi-val" style="color:${cfg.EMERALD_COLOR};">${fmt(ringkasan.pemasukan)}</div><div class="kpi-sub">${escapeHtml(ringkasan.labelPeriode)}</div></td>
          <td class="kpi-spacer"></td>
          <td class="kpi-card" style="border-top:3px solid ${cfg.ROSE_COLOR};"><div class="kpi-label">Pengeluaran Periode</div><div class="kpi-val" style="color:${cfg.ROSE_COLOR};">${fmt(ringkasan.pengeluaran)}</div><div class="kpi-sub">Kebutuhan, Reward &amp; Saving</div></td>
          <td class="kpi-spacer"></td>
          <td class="kpi-card" style="border-top:3px solid ${ringkasan.saldo < 0 ? cfg.ROSE_COLOR : cfg.ACCENT_COLOR};"><div class="kpi-label">Sisa Saldo Periode</div><div class="kpi-val" style="color:${ringkasan.saldo < 0 ? cfg.ROSE_COLOR : '#0F172A'};">${fmt(ringkasan.saldo)}</div><div class="kpi-sub">Arus kas bersih periode</div></td>
          <td class="kpi-spacer"></td>
          <td class="kpi-card" style="border-top:3px solid ${cfg.INDIGO_COLOR};"><div class="kpi-label">Total Saldo Kartu &amp; Tunai</div><div class="kpi-val" style="color:${cfg.INDIGO_COLOR};">${fmt(ringkasan.rekening.totalSaldo)}</div><div class="kpi-sub">Saving terkumpul: ${fmt(ringkasan.akumulasiTabungan.totalGabungan)}</div></td>
        </tr>
      </table>`;

    const filterSummaryHtml = isFilteredByCard ? `
      <table style="width:100%;border-collapse:collapse;background:#F0F9FF;border:1px solid #BAE6FD;margin-bottom:12px;">
        <tr><td style="padding:7px 10px;font-size:8.5px;color:#0C4A6E;">
          <strong>Ringkasan Mutasi Filter (${escapeHtml(labelFilter)}):</strong>
          &nbsp;&nbsp;Masuk: <strong style="color:${cfg.EMERALD_COLOR};">${fmtAbs(sumInCard)}</strong>
          &nbsp;&bull;&nbsp;Keluar: <strong style="color:${cfg.ROSE_COLOR};">${fmtAbs(sumOutCard)}</strong>
          &nbsp;&bull;&nbsp;Selisih Bersih: <strong style="color:${netFiltered < 0 ? cfg.ROSE_COLOR : '#0F172A'};">${fmt(netFiltered)}</strong>
          ${rolloverCount > 0 ? '<br><span style="font-size:7.5px;color:#475569;">Catatan: Baris Auto-Sweep (ROLLOVER) tetap ditampilkan, namun tidak dihitung ganda dalam total mutasi kartu.</span>' : ''}
        </td></tr>
      </table>` : '';

    const colorMap = { Kebutuhan: cfg.ACCENT_COLOR, Reward: cfg.AMBER_COLOR, Saving: cfg.INDIGO_COLOR };
    const alokasiBlockHtml = cfg.TAMPILKAN_ALOKASI ? `
      <div class="section-title">Alokasi Pengeluaran Periode</div>
      <table class="data"><thead><tr><th style="width:32%;">Kategori</th><th style="width:30%;text-align:right;">Realisasi</th><th style="width:16%;text-align:right;">Porsi</th><th style="width:22%;">Grafik</th></tr></thead>
      <tbody>${(ringkasan.alokasi || []).map((a) => {
        const pct = Math.max(0, Math.min(100, Number(a.persenDariPengeluaran) || 0));
        return `<tr><td style="font-weight:bold;">${escapeHtml(a.kategori)}</td><td style="text-align:right;white-space:nowrap;">${fmt(a.realisasi)}</td><td style="text-align:right;color:#475569;">${pct}%</td>
        <td><div style="background:#E2E8F0;height:6px;width:100%;"><div style="background:${colorMap[a.kategori] || cfg.ACCENT_COLOR};height:6px;width:${pct}%;"></div></div></td></tr>`;
      }).join('')}</tbody></table>` : '';

    const rekList = ringkasan.rekening.daftar || [];
    const rekBlockHtml = cfg.TAMPILKAN_SALDO_KARTU ? `
      <div class="section-title">Posisi Saldo Rekening / ATM</div>
      <table class="data"><thead><tr><th style="width:42%;">Rekening / Dompet</th><th style="width:26%;">Tipe</th><th style="width:32%;text-align:right;">Saldo Aktual</th></tr></thead>
      <tbody>${rekList.map((r, idx) => {
        const isSel = rekTarget === r.nama;
        const bg = isSel ? '#F0F9FF' : (idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF');
        const minFlag = r.isLowBalance ? ` <span style="color:${cfg.AMBER_COLOR};font-size:7px;font-weight:bold;">[LOW]</span>` : '';
        return `<tr style="background:${bg};"><td style="font-weight:${isSel ? 'bold' : 'normal'};">${escapeHtml(r.nama)}${minFlag}</td><td style="color:#64748B;font-size:7.5px;">${escapeHtml(r.tipe)}</td><td style="text-align:right;font-weight:bold;white-space:nowrap;color:${r.saldoAktual < 0 ? cfg.ROSE_COLOR : '#0F172A'};">${fmt(r.saldoAktual)}</td></tr>`;
      }).join('') || '<tr><td colspan="3" style="text-align:center;color:#64748B;">Belum ada rekening terdaftar.</td></tr>'}
      <tr style="background:#F1F5F9;font-weight:bold;"><td colspan="2">Total Saldo Aktif</td><td style="text-align:right;color:${cfg.INDIGO_COLOR};white-space:nowrap;">${fmt(ringkasan.rekening.totalSaldo)}</td></tr></tbody></table>
      ${ringkasan.rekening.jumlahTxTanpaRekening > 0 ? `<div style="font-size:7.5px;color:${cfg.AMBER_COLOR};margin-top:3px;">Terdapat ${ringkasan.rekening.jumlahTxTanpaRekening} transaksi tanpa label rekening di database.</div>` : ''}` : '';

    let midSectionHtml = '';
    if (cfg.TAMPILKAN_ALOKASI && cfg.TAMPILKAN_SALDO_KARTU) {
      midSectionHtml = `<table class="two-col"><tr><td style="width:47%;vertical-align:top;padding-right:8px;">${alokasiBlockHtml}</td><td style="width:53%;vertical-align:top;padding-left:8px;">${rekBlockHtml}</td></tr></table>`;
    } else if (cfg.TAMPILKAN_ALOKASI) {
      midSectionHtml = alokasiBlockHtml;
    } else if (cfg.TAMPILKAN_SALDO_KARTU) {
      midSectionHtml = rekBlockHtml;
    }

    const plan = ringkasan.perencanaan || { daftarRencana: [] };
    const hasPlanData = plan.daftarRencana.length > 0 || plan.estimasiPemasukan > 0 || plan.estimasiPengeluaran > 0;
    let planSectionHtml = '';
    if (cfg.TAMPILKAN_PERENCANAAN && hasPlanData) {
      const pctReal = plan.totalDirencanakan > 0 ? Math.round((plan.totalRealisasiPerencanaan / plan.totalDirencanakan) * 100) : 0;
      const planDetail = (cfg.TAMPILKAN_RENCANA_RINCI && plan.daftarRencana.length > 0) ? `
        <table class="data" style="margin-top:6px;"><thead><tr><th style="width:12%;">Target</th><th style="width:14%;">Kategori</th><th>Pos Rencana</th><th style="width:13%;text-align:center;">Status</th><th style="width:15%;text-align:right;">Rencana</th><th style="width:15%;text-align:right;">Realisasi</th></tr></thead>
        <tbody>${plan.daftarRencana.map((p, idx) => `
          <tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">
            <td>${escapeHtml(formatTanggalPdf(p.tanggal))}</td><td>${escapeHtml(p.kategori)}</td>
            <td>${escapeHtml(p.nama)}${p.rutin ? ' <span style="font-size:7px;color:#4F46E5;">[Rutin]</span>' : ''}</td>
            <td style="text-align:center;color:${p.status === 'TEREALISASI' ? cfg.EMERALD_COLOR : cfg.AMBER_COLOR};font-weight:bold;font-size:7.5px;">${p.status === 'TEREALISASI' ? 'Terealisasi' : 'Rencana'}</td>
            <td style="text-align:right;white-space:nowrap;">${fmt(p.nominal)}</td>
            <td style="text-align:right;font-weight:bold;white-space:nowrap;">${p.nominalRealisasi !== null ? fmt(p.nominalRealisasi) : '-'}</td>
          </tr>`).join('')}</tbody></table>` : '';

      planSectionHtml = `
        <div class="section-title">Ringkasan Perencanaan (${escapeHtml(plan.labelPeriode || ringkasan.labelPeriode)})</div>
        <table class="plan-strip"><tr>
          <td style="width:25%;"><div class="mini-label">Estimasi Pemasukan</div><div class="mini-val" style="color:${cfg.EMERALD_COLOR};">${fmt(plan.estimasiPemasukan)}</div></td>
          <td style="width:25%;"><div class="mini-label">Estimasi Pengeluaran</div><div class="mini-val" style="color:${cfg.ROSE_COLOR};">${fmt(plan.estimasiPengeluaran)}</div></td>
          <td style="width:25%;"><div class="mini-label">Total Pos Rencana</div><div class="mini-val">${fmt(plan.totalDirencanakan)}</div></td>
          <td style="width:25%;"><div class="mini-label">Realisasi Pos (${pctReal}%)</div><div class="mini-val" style="color:${cfg.INDIGO_COLOR};">${fmt(plan.totalRealisasiPerencanaan)}</div></td>
        </tr></table>${planDetail}`;
    }

    const rowsHtml = txList.map((tx, idx) => {
      const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const isRoll = isRolloverId(tx.id);
      let badgeBg = '#F1F5F9'; let badgeColor = '#334155'; let nomColor = '#0F172A'; let prefix = '';
      if (tx.jenis === 'Pemasukan') { badgeBg = '#ECFDF5'; badgeColor = cfg.EMERALD_COLOR; nomColor = cfg.EMERALD_COLOR; prefix = '+'; }
      else if (tx.jenis === 'Pengeluaran') { badgeBg = '#FFF1F2'; badgeColor = cfg.ROSE_COLOR; nomColor = cfg.ROSE_COLOR; prefix = '-'; }
      else if (tx.jenis === 'Transfer') { badgeBg = '#F0F9FF'; badgeColor = cfg.ACCENT_COLOR; nomColor = cfg.ACCENT_COLOR; }
      const rollTag = isRoll ? ` <span style="font-size:6.5px;background:#EEF2FF;color:${cfg.INDIGO_COLOR};padding:1px 4px;border:1px solid #C7D2FE;">Rollover</span>` : '';
      return `<tr style="background:${bg};">
        <td style="text-align:center;color:#64748B;">${idx + 1}</td>
        <td style="white-space:nowrap;">${escapeHtml(formatTanggalPdf(tx.tanggal))}</td>
        <td style="text-align:center;"><span style="display:inline-block;padding:1px 5px;font-size:7px;font-weight:bold;background:${badgeBg};color:${badgeColor};">${escapeHtml(tx.jenis)}</span></td>
        <td>${escapeHtml(tx.kategori)}</td>
        <td style="font-size:7.5px;color:#334155;">${escapeHtml(tx.rekening || '-')}</td>
        <td style="word-wrap:break-word;">${escapeHtml(tx.keterangan)}${rollTag}</td>
        <td style="text-align:right;font-weight:bold;color:${nomColor};white-space:nowrap;">${prefix}${fmtAbs(tx.nominal)}</td>
      </tr>`;
    }).join('');

    const subtotalRowHtml = txList.length > 0 ? `
      <tr style="background:#F1F5F9;font-weight:bold;">
        <td colspan="5" style="font-size:8px;color:#334155;">
          Ringkasan Tabel (${txList.length} transaksi) &nbsp;&bull;&nbsp;
          Masuk: <span style="color:${cfg.EMERALD_COLOR};">${fmtAbs(isFilteredByCard ? sumInCard : sumIn)}</span> &nbsp;&bull;&nbsp;
          Keluar: <span style="color:${cfg.ROSE_COLOR};">${fmtAbs(isFilteredByCard ? sumOutCard : sumOut)}</span>
          ${sumTrf > 0 ? ` &nbsp;&bull;&nbsp; Transfer: <span style="color:${cfg.ACCENT_COLOR};">${fmtAbs(sumTrf)}</span>` : ''}
        </td>
        <td style="text-align:right;font-size:8px;color:#334155;">Selisih:</td>
        <td style="text-align:right;font-size:8.5px;color:${netFiltered < 0 ? cfg.ROSE_COLOR : '#0F172A'};white-space:nowrap;">${fmt(netFiltered)}</td>
      </tr>` : '';

    const safeBln = String(ringkasan.bulanAktif || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeThn = String(ringkasan.tahunAktif || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '');
    const rekTag = rekTarget !== 'ALL' ? '_' + rekTarget.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') : '';
    const filename = `Laporan_Keuangan_${safeBln}_${safeThn}${rekTag}.pdf`;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(filename.replace(/\.pdf$/i, ''))}</title>
<style>
  @page { size: A4 ${orient}; margin: 12mm; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
  body { font-family: Helvetica, Arial, sans-serif; font-size: 8.5px; color: #0F172A; margin: 0; padding: 0; line-height: 1.35; }
  .banner { width: 100%; border-collapse: collapse; background: ${cfg.HEADER_BG}; border-bottom: 3px solid ${cfg.ACCENT_COLOR}; margin-bottom: 12px; }
  .banner td { border: none; padding: 13px 16px; vertical-align: middle; }
  .title { font-size: 16px; font-weight: bold; color: #FFFFFF; margin: 0; }
  .subtitle { font-size: 8.5px; color: #CBD5E1; margin-top: 2px; }
  .meta-line { font-size: 8px; color: #94A3B8; margin-top: 6px; }
  .meta-line strong { color: #F8FAFC; }
  .kpi-wrap { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  .kpi-card { width: 23.8%; border: 1px solid #CBD5E1; background: #F8FAFC; padding: 8px 10px; vertical-align: top; }
  .kpi-spacer { width: 1.6%; border: none; }
  .kpi-label { font-size: 7px; font-weight: bold; color: #64748B; text-transform: uppercase; letter-spacing: 0.4px; }
  .kpi-val { font-size: 11.5px; font-weight: bold; margin-top: 3px; white-space: nowrap; }
  .kpi-sub { font-size: 7px; color: #64748B; margin-top: 2px; }
  .two-col { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  .section-title { font-size: 9.5px; font-weight: bold; color: #0F172A; margin: 10px 0 5px 0; padding-bottom: 3px; border-bottom: 1.5px solid #CBD5E1; }
  table.plan-strip { width: 100%; border-collapse: collapse; background: #F8FAFC; border: 1px solid #CBD5E1; margin-bottom: 8px; }
  table.plan-strip td { border-right: 1px solid #E2E8F0; padding: 6px 9px; vertical-align: top; }
  table.plan-strip td:last-child { border-right: none; }
  .mini-label { font-size: 6.8px; color: #64748B; text-transform: uppercase; }
  .mini-val { font-size: 9.5px; font-weight: bold; margin-top: 2px; white-space: nowrap; }
  table.data { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.data thead { display: table-header-group; }
  table.data tr { page-break-inside: avoid; }
  table.data th { background: ${cfg.TABLE_HEADER_BG}; color: #FFFFFF; font-size: 7.3px; font-weight: bold; text-transform: uppercase; padding: 5px 6px; border: 1px solid ${cfg.TABLE_HEADER_BG}; text-align: left; }
  table.data td { border: 1px solid #E2E8F0; padding: 4.5px 6px; font-size: 8px; vertical-align: top; word-wrap: break-word; }
  .footer { margin-top: 14px; padding-top: 6px; border-top: 1px solid #E2E8F0; width: 100%; border-collapse: collapse; }
  .footer td { border: none; font-size: 7.3px; color: #64748B; }
</style></head><body>
  <table class="banner"><tr>
    <td style="width:68%;"><div class="title">${escapeHtml(cfg.JUDUL)}</div><div class="subtitle">${escapeHtml(cfg.SUBJUDUL)}</div>
      <div class="meta-line">Periode: <strong>${escapeHtml(ringkasan.labelPeriode)}</strong> &nbsp;&bull;&nbsp;Filter: <strong>${escapeHtml(labelFilter)}</strong> &nbsp;&bull;&nbsp;Total Data: <strong>${txList.length} transaksi</strong></div>
    </td>
    <td style="width:32%;text-align:right;">${skorBadgeHtml}<div style="clear:both;font-size:7px;color:#94A3B8;margin-top:6px;">Dicetak: ${escapeHtml(tglCetak)}</div></td>
  </tr></table>
  ${kpiCardsHtml}${filterSummaryHtml}${midSectionHtml}${planSectionHtml}
  <div class="section-title">Rincian Mutasi Transaksi (${txList.length} item)</div>
  <table class="data"><thead><tr>
    <th style="width:5%;text-align:center;">No</th><th style="width:12%;">Tanggal</th><th style="width:12%;text-align:center;">Jenis</th>
    <th style="width:12%;">Kategori</th><th style="width:16%;">Rekening</th><th style="width:27%;">Keterangan</th><th style="width:16%;text-align:right;">Nominal</th>
  </tr></thead><tbody>
    ${rowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748B;padding:14px;">Tidak ada transaksi pada periode dan filter ini.</td></tr>'}
    ${subtotalRowHtml}
  </tbody></table>
  <table class="footer"><tr><td>${escapeHtml(cfg.FOOTER_TEXT)}</td><td style="text-align:right;">Periode: ${escapeHtml(ringkasan.labelPeriode)} &bull; Dicetak: ${escapeHtml(tglCetak)}</td></tr></table>
</body></html>`;

    return { filename, html, mode: 'client-print' };
  }

  function openPrintablePdf(html) {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 250);
  }

  const ALLOWED_ACTIONS = {
    getRingkasan,
    triggerRolloverBulanan,
    getTargetRolloverRekening,
    simpanTargetRolloverRekening,
    simpanTransaksi,
    transferAntarRekening,
    editTransaksi,
    hapusTransaksi,
    simpanRekening,
    simpanUrutanRekening,
    hapusRekening,
    sesuaikanSaldoRekening,
    simpanEstimasiPemasukan,
    simpanEstimasiPengeluaran,
    simpanItemPerencanaan,
    realisasikanRencana,
    hapusItemPerencanaan,
    salinRencanaBulk,
    cekStatusGeminiKey,
    simpanGeminiApiKey,
    hapusGeminiApiKey,
    tanyaAiKeuangan,
    generateLaporanPdf
  };

  async function callApi(action, args) {
    const fn = ALLOWED_ACTIONS[action];
    if (!fn) {
      return { ok: false, error: `Action tidak dikenali: ${action}` };
    }
    try {
      const data = await fn.apply(null, Array.isArray(args) ? args : []);
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        code: err.code || '',
        error: err.message || String(err)
      };
    }
  }

  global.FinanceEngine = Object.assign({
    PDF_TEMPLATE_CONFIG,
    AUTO_ROLLOVER_CONFIG,
    callApi,
    openPrintablePdf
  }, ALLOWED_ACTIONS);
})(window);
