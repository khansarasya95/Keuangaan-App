/**
 * sheets-db.js
 * Lapisan akses Google Drive API v3 & Google Sheets API v4 + Write Queue.
 */
(function (global) {
  'use strict';

  const SHEET_NAMES = {
    TRANSAKSI: 'Database Keuangan',
    REKENING: 'Daftar Rekening',
    PERENCANAAN: 'Perencanaan'
  };

  const SHEET_HEADERS = {
    TRANSAKSI: ['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal', 'Rekening', 'ID'],
    REKENING: ['ID', 'Nama', 'Tipe', 'NoHint', 'SaldoAwal', 'Warna', 'Status', 'Urutan', 'MinSaldo'],
    PERENCANAAN: ['ID', 'Tipe', 'Periode', 'Kategori', 'Nama', 'Nominal', 'TargetTanggal', 'Status', 'Rutin', 'NominalRealisasi']
  };

  const FIXED_SHEET_IDS = {
    [SHEET_NAMES.TRANSAKSI]: 101,
    [SHEET_NAMES.REKENING]: 102,
    [SHEET_NAMES.PERENCANAAN]: 103
  };

  const DEFAULT_SPREADSHEET_NAME = 'Catatan Keuangan - Database';
  const SNAPSHOT_TTL_MS = 15000;
  const STORAGE_PREFIX = 'ck_sheet_id_v1:';

  let _spreadsheetId = '';
  let _spreadsheetUrl = '';
  let _sheetIds = {};
  let _snapshot = null;
  let _snapshotAt = 0;
  let _writeQueue = Promise.resolve();
  let _ensurePromise = null;

  function getAuth() {
    if (!global.GoogleAuth) throw new Error('google-auth.js belum dimuat.');
    return global.GoogleAuth;
  }

  function getStorageKey() {
    const user = getAuth().getUser();
    const id = (user && user.emailAddress) ? user.emailAddress.toLowerCase() : 'default';
    return `${STORAGE_PREFIX}${id}`;
  }

  function loadSavedSpreadsheetId() {
    try {
      return localStorage.getItem(getStorageKey()) || '';
    } catch (e) {
      return '';
    }
  }

  function saveSpreadsheetId(id) {
    try {
      if (id) localStorage.setItem(getStorageKey(), id);
      else localStorage.removeItem(getStorageKey());
    } catch (e) {}
  }

  function quoteSheet(title) {
    return `'${String(title).replace(/'/g, "''")}'`;
  }

  function clearCache() {
    _snapshot = null;
    _snapshotAt = 0;
  }

  function reset() {
    _spreadsheetId = '';
    _spreadsheetUrl = '';
    _sheetIds = {};
    _ensurePromise = null;
    clearCache();
  }

  function enqueueWrite(taskFn) {
    const run = _writeQueue.then(() => taskFn());
    _writeQueue = run.catch(() => {});
    return run;
  }

  function makeCurrencyFormatRequest(sheetId, colIndex0Based) {
    return {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 1,
          startColumnIndex: colIndex0Based,
          endColumnIndex: colIndex0Based + 1
        },
        cell: {
          userEnteredFormat: {
            numberFormat: {
              type: 'CURRENCY',
              pattern: '"Rp"#,##0'
            }
          }
        },
        fields: 'userEnteredFormat.numberFormat'
      }
    };
  }

  function makeHeaderFormatRequest(sheetId, colCount) {
    return {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
            textFormat: {
              bold: true,
              foregroundColor: { red: 1, green: 1, blue: 1 }
            }
          }
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)'
      }
    };
  }

  async function verifyExistingFile(fileId) {
    if (!fileId) return false;
    try {
      const meta = await getAuth().apiFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,trashed,mimeType`
      );
      return Boolean(meta && meta.id && !meta.trashed && meta.mimeType === 'application/vnd.google-apps.spreadsheet');
    } catch (err) {
      if (err.code === 'AUTH_REQUIRED') throw err;
      if (err.status === 404 || err.status === 403) return false;
      throw err;
    }
  }

  async function findSpreadsheetInDrive(name) {
    const safeName = String(name).replace(/'/g, "\\'");
    const q = `mimeType = 'application/vnd.google-apps.spreadsheet' and name = '${safeName}' and trashed = false`;
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&orderBy=${encodeURIComponent('modifiedTime desc')}&pageSize=10`;
    const res = await getAuth().apiFetch(url);
    return (res.files && res.files.length > 0) ? res.files[0].id : '';
  }

  async function loadSpreadsheetMetadata(spreadsheetId) {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,sheets.properties(sheetId,title)`;
    const meta = await getAuth().apiFetch(url);
    const map = {};
    (meta.sheets || []).forEach((s) => {
      if (s.properties && s.properties.title) {
        map[s.properties.title] = s.properties.sheetId;
      }
    });
    _spreadsheetId = meta.spreadsheetId;
    _spreadsheetUrl = meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`;
    _sheetIds = map;
    return meta;
  }

  async function ensureSchema(spreadsheetId) {
    await loadSpreadsheetMetadata(spreadsheetId);

    const requiredTabs = [
      { name: SHEET_NAMES.TRANSAKSI, headers: SHEET_HEADERS.TRANSAKSI, currencyCols: [4] },
      { name: SHEET_NAMES.REKENING, headers: SHEET_HEADERS.REKENING, currencyCols: [4, 8] },
      { name: SHEET_NAMES.PERENCANAAN, headers: SHEET_HEADERS.PERENCANAAN, currencyCols: [5, 9] }
    ];

    const addSheetRequests = [];
    requiredTabs.forEach((tab) => {
      if (_sheetIds[tab.name] === undefined) {
        addSheetRequests.push({
          addSheet: {
            properties: {
              title: tab.name,
              gridProperties: { frozenRowCount: 1, rowCount: 200, columnCount: Math.max(10, tab.headers.length) }
            }
          }
        });
      }
    });

    if (addSheetRequests.length > 0) {
      await getAuth().apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        { method: 'POST', body: { requests: addSheetRequests } }
      );
      await loadSpreadsheetMetadata(spreadsheetId);
    }

    const headerRanges = [
      `${quoteSheet(SHEET_NAMES.TRANSAKSI)}!A1:G1`,
      `${quoteSheet(SHEET_NAMES.REKENING)}!A1:I1`,
      `${quoteSheet(SHEET_NAMES.PERENCANAAN)}!A1:J1`
    ];
    const query = headerRanges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const headerRes = await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}`
    );

    const valueUpdates = [];
    const formatRequests = [];

    requiredTabs.forEach((tab, idx) => {
      const existingRow = ((headerRes.valueRanges || [])[idx] && headerRes.valueRanges[idx].values && headerRes.valueRanges[idx].values[0]) || [];
      let needsUpdate = existingRow.length < tab.headers.length;
      const merged = tab.headers.map((h, colIdx) => {
        const cur = existingRow[colIdx];
        if (cur !== undefined && cur !== null && String(cur).trim() !== '') {
          return cur;
        }
        needsUpdate = true;
        return h;
      });

      if (needsUpdate) {
        const lastCol = String.fromCharCode(64 + tab.headers.length);
        valueUpdates.push({
          range: `${quoteSheet(tab.name)}!A1:${lastCol}1`,
          values: [merged]
        });
      }
      if (existingRow.length === 0) {
        const sid = _sheetIds[tab.name];
        formatRequests.push(makeHeaderFormatRequest(sid, tab.headers.length));
        tab.currencyCols.forEach((c) => formatRequests.push(makeCurrencyFormatRequest(sid, c)));
      }
    });

    if (valueUpdates.length > 0) {
      await getAuth().apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        { method: 'POST', body: { valueInputOption: 'RAW', data: valueUpdates } }
      );
    }
    if (formatRequests.length > 0) {
      await getAuth().apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        { method: 'POST', body: { requests: formatRequests } }
      );
    }
  }

  async function createNewSpreadsheet(title) {
    const body = {
      properties: {
        title: title || DEFAULT_SPREADSHEET_NAME,
        locale: 'id_ID',
        timeZone: 'Asia/Jakarta'
      },
      sheets: [
        {
          properties: {
            sheetId: FIXED_SHEET_IDS[SHEET_NAMES.TRANSAKSI],
            title: SHEET_NAMES.TRANSAKSI,
            gridProperties: { frozenRowCount: 1, rowCount: 500, columnCount: 7 }
          }
        },
        {
          properties: {
            sheetId: FIXED_SHEET_IDS[SHEET_NAMES.REKENING],
            title: SHEET_NAMES.REKENING,
            gridProperties: { frozenRowCount: 1, rowCount: 100, columnCount: 9 }
          }
        },
        {
          properties: {
            sheetId: FIXED_SHEET_IDS[SHEET_NAMES.PERENCANAAN],
            title: SHEET_NAMES.PERENCANAAN,
            gridProperties: { frozenRowCount: 1, rowCount: 300, columnCount: 10 }
          }
        }
      ]
    };

    const created = await getAuth().apiFetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      body
    });

    const sid = created.spreadsheetId;
    await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sid)}/values:batchUpdate`,
      {
        method: 'POST',
        body: {
          valueInputOption: 'RAW',
          data: [
            { range: `${quoteSheet(SHEET_NAMES.TRANSAKSI)}!A1:G1`, values: [SHEET_HEADERS.TRANSAKSI] },
            { range: `${quoteSheet(SHEET_NAMES.REKENING)}!A1:I1`, values: [SHEET_HEADERS.REKENING] },
            { range: `${quoteSheet(SHEET_NAMES.PERENCANAAN)}!A1:J1`, values: [SHEET_HEADERS.PERENCANAAN] }
          ]
        }
      }
    );

    const formatRequests = [
      makeHeaderFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.TRANSAKSI], SHEET_HEADERS.TRANSAKSI.length),
      makeCurrencyFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.TRANSAKSI], 4),
      makeHeaderFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.REKENING], SHEET_HEADERS.REKENING.length),
      makeCurrencyFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.REKENING], 4),
      makeCurrencyFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.REKENING], 8),
      makeHeaderFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.PERENCANAAN], SHEET_HEADERS.PERENCANAAN.length),
      makeCurrencyFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.PERENCANAAN], 5),
      makeCurrencyFormatRequest(FIXED_SHEET_IDS[SHEET_NAMES.PERENCANAAN], 9)
    ];

    await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sid)}:batchUpdate`,
      { method: 'POST', body: { requests: formatRequests } }
    );

    _spreadsheetId = sid;
    _spreadsheetUrl = created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${sid}/edit`;
    _sheetIds = Object.assign({}, FIXED_SHEET_IDS);
    return { spreadsheetId: sid, spreadsheetUrl: _spreadsheetUrl, isNew: true };
  }

  async function ensureSpreadsheet(options) {
    const opts = options || {};
    if (!opts.force && _spreadsheetId && Object.keys(_sheetIds).length >= 3) {
      return { spreadsheetId: _spreadsheetId, spreadsheetUrl: _spreadsheetUrl, sheetIds: _sheetIds, isNew: false };
    }
    if (_ensurePromise) return _ensurePromise;

    _ensurePromise = enqueueWrite(async () => {
      getAuth().ensureToken();
      let candidateId = _spreadsheetId || loadSavedSpreadsheetId();
      let isNew = false;

      if (candidateId && !(await verifyExistingFile(candidateId))) {
        candidateId = '';
        saveSpreadsheetId('');
      }
      if (!candidateId) {
        candidateId = await findSpreadsheetInDrive(DEFAULT_SPREADSHEET_NAME);
      }

      if (candidateId) {
        await ensureSchema(candidateId);
      } else {
        await createNewSpreadsheet(DEFAULT_SPREADSHEET_NAME);
        isNew = true;
      }

      saveSpreadsheetId(_spreadsheetId);
      clearCache();
      return { spreadsheetId: _spreadsheetId, spreadsheetUrl: _spreadsheetUrl, sheetIds: _sheetIds, isNew };
    }).finally(() => {
      _ensurePromise = null;
    });

    return _ensurePromise;
  }

  async function connectSpreadsheetById(fileId) {
    const cleanId = String(fileId || '').trim();
    if (!cleanId) throw new Error('ID Spreadsheet tidak valid.');
    return enqueueWrite(async () => {
      const ok = await verifyExistingFile(cleanId);
      if (!ok) {
        throw new Error('Spreadsheet tidak ditemukan atau belum diizinkan untuk aplikasi ini (drive.file).');
      }
      await ensureSchema(cleanId);
      saveSpreadsheetId(_spreadsheetId);
      clearCache();
      return { spreadsheetId: _spreadsheetId, spreadsheetUrl: _spreadsheetUrl, sheetIds: _sheetIds, isNew: false };
    });
  }

  async function readAllSheets(options) {
    const opts = options || {};
    await ensureSpreadsheet();

    if (!opts.forceRefresh && _snapshot && (Date.now() - _snapshotAt) < SNAPSHOT_TTL_MS) {
      return _snapshot;
    }

    const ranges = [
      `${quoteSheet(SHEET_NAMES.TRANSAKSI)}!A:G`,
      `${quoteSheet(SHEET_NAMES.REKENING)}!A:I`,
      `${quoteSheet(SHEET_NAMES.PERENCANAAN)}!A:J`
    ];
    const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&') +
      '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING';

    const res = await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(_spreadsheetId)}/values:batchGet?${query}`
    );

    const vr = res.valueRanges || [];
    _snapshot = {
      txValues: (vr[0] && vr[0].values) || [SHEET_HEADERS.TRANSAKSI],
      rekValues: (vr[1] && vr[1].values) || [SHEET_HEADERS.REKENING],
      planValues: (vr[2] && vr[2].values) || [SHEET_HEADERS.PERENCANAAN]
    };
    _snapshotAt = Date.now();
    return _snapshot;
  }

  async function appendRows(sheetTitle, rows) {
    if (!rows || rows.length === 0) return null;
    await ensureSpreadsheet();
    const lastCol = sheetTitle === SHEET_NAMES.TRANSAKSI ? 'G' : (sheetTitle === SHEET_NAMES.REKENING ? 'I' : 'J');
    const range = `${quoteSheet(sheetTitle)}!A1:${lastCol}1`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(_spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    const res = await getAuth().apiFetch(url, {
      method: 'POST',
      body: { values: rows }
    });
    clearCache();
    return res;
  }

  async function batchUpdateValues(dataRanges) {
    if (!dataRanges || dataRanges.length === 0) return null;
    await ensureSpreadsheet();
    const res = await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(_spreadsheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        body: {
          valueInputOption: 'RAW',
          data: dataRanges
        }
      }
    );
    clearCache();
    return res;
  }

  async function deleteRows(sheetTitle, rowNumbers1Based) {
    if (!rowNumbers1Based || rowNumbers1Based.length === 0) return null;
    await ensureSpreadsheet();
    const sheetId = _sheetIds[sheetTitle];
    if (sheetId === undefined) {
      await loadSpreadsheetMetadata(_spreadsheetId);
    }
    const targetSheetId = _sheetIds[sheetTitle];
    if (targetSheetId === undefined) throw new Error(`Sheet "${sheetTitle}" tidak ditemukan.`);

    const uniqueSorted = Array.from(new Set(rowNumbers1Based.map(Number).filter((n) => n > 1)))
      .sort((a, b) => b - a);
    if (uniqueSorted.length === 0) return null;

    const requests = uniqueSorted.map((rowNum) => ({
      deleteDimension: {
        range: {
          sheetId: targetSheetId,
          dimension: 'ROWS',
          startIndex: rowNum - 1,
          endIndex: rowNum
        }
      }
    }));

    const res = await getAuth().apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(_spreadsheetId)}:batchUpdate`,
      { method: 'POST', body: { requests } }
    );
    clearCache();
    return res;
  }

  global.SheetsDB = {
    SHEET_NAMES,
    SHEET_HEADERS,
    DEFAULT_SPREADSHEET_NAME,
    quoteSheet,
    ensureSpreadsheet,
    connectSpreadsheetById,
    getSpreadsheetInfo: () => ({
      spreadsheetId: _spreadsheetId,
      spreadsheetUrl: _spreadsheetUrl,
      sheetIds: Object.assign({}, _sheetIds)
    }),
    readAllSheets,
    appendRows,
    batchUpdateValues,
    deleteRows,
    enqueueWrite,
    clearCache,
    reset
  };
})(window);
