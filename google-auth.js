/**
 * google-auth.js
 * Autentikasi Google Identity Services (OAuth 2.0 Token Flow) untuk Catatan Keuangan.
 * Menggunakan localStorage agar profil akun tetap tersimpan saat web dibuka ulang,
 * serta menangani token expired dengan status needsReauth + login_hint.
 */
(function (global) {
  'use strict';

  const DEFAULT_CONFIG = {
    CLIENT_ID: '558338316693-mcepg85vgb72m8p1jn0dfba72ng4i6if.apps.googleusercontent.com',
    SCOPE: 'https://www.googleapis.com/auth/drive.file',
    STORAGE_KEY: 'ck_google_auth_session_v2',
    LEGACY_SESSION_KEY: 'ck_google_auth_session_v1',
    RETRY_DELAYS_MS: [1000, 2000, 4000, 8000]
  };

  let _clientId = DEFAULT_CONFIG.CLIENT_ID;
  let _scope = DEFAULT_CONFIG.SCOPE;
  let _tokenClient = null;
  let _accessToken = '';
  let _expiresAt = 0;
  let _user = null;
  let _pendingAuth = null;
  let _callbacks = { onAuthChange: null, onAuthRequired: null };

  function loadSession() {
    try {
      let raw = localStorage.getItem(DEFAULT_CONFIG.STORAGE_KEY);
      if (!raw) {
        // Migrasi dari sessionStorage versi lama bila ada
        const legacy = sessionStorage.getItem(DEFAULT_CONFIG.LEGACY_SESSION_KEY);
        if (legacy) {
          raw = legacy;
          localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEY, legacy);
          sessionStorage.removeItem(DEFAULT_CONFIG.LEGACY_SESSION_KEY);
        }
      }
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        _user = parsed.user || null;
        const exp = Number(parsed.expiresAt) || 0;
        if (parsed.accessToken && exp > Date.now()) {
          _accessToken = parsed.accessToken;
          _expiresAt = exp;
        } else {
          // Token expired: kosongkan token, TETAP simpan _user agar akun sama dikenali
          _accessToken = '';
          _expiresAt = 0;
          saveSession();
        }
      }
    } catch (e) {}
  }

  function saveSession() {
    try {
      if (_user || (_accessToken && _expiresAt > Date.now())) {
        localStorage.setItem(DEFAULT_CONFIG.STORAGE_KEY, JSON.stringify({
          accessToken: _accessToken,
          expiresAt: _expiresAt,
          user: _user
        }));
      } else {
        localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEY);
      }
    } catch (e) {}
  }

  function expireTokenKeepUser() {
    _accessToken = '';
    _expiresAt = 0;
    saveSession();
  }

  function clearSession() {
    _accessToken = '';
    _expiresAt = 0;
    _user = null;
    try {
      localStorage.removeItem(DEFAULT_CONFIG.STORAGE_KEY);
      sessionStorage.removeItem(DEFAULT_CONFIG.LEGACY_SESSION_KEY);
    } catch (e) {}
    if (typeof _callbacks.onAuthChange === 'function') {
      _callbacks.onAuthChange(getSessionSnapshot());
    }
  }

  function createAuthError(message) {
    const err = new Error(message || 'Sesi Google berakhir. Silakan masuk kembali.');
    err.code = 'AUTH_REQUIRED';
    return err;
  }

  function isTokenValid() {
    return Boolean(_accessToken) && Date.now() < _expiresAt;
  }

  function getSessionSnapshot() {
    const valid = isTokenValid();
    return {
      isSignedIn: valid,
      needsReauth: Boolean(_user && !valid),
      accessToken: valid ? _accessToken : '',
      expiresAt: valid ? _expiresAt : 0,
      user: _user
    };
  }

  function waitForGis(timeoutMs) {
    const limit = timeoutMs || 10000;
    const start = Date.now();
    return new Promise((resolve, reject) => {
      function check() {
        if (global.google && global.google.accounts && global.google.accounts.oauth2) {
          resolve();
          return;
        }
        if (Date.now() - start >= limit) {
          reject(new Error('Library Google Identity Services gagal dimuat. Periksa koneksi internet Anda.'));
          return;
        }
        setTimeout(check, 100);
      }
      check();
    });
  }

  async function initTokenClientIfNeeded() {
    if (_tokenClient) return _tokenClient;
    if (!_clientId || _clientId.includes('YOUR_GOOGLE_CLIENT_ID')) {
      throw new Error('CLIENT_ID Google OAuth belum dikonfigurasi di google-auth.js.');
    }
    await waitForGis();
    _tokenClient = global.google.accounts.oauth2.initTokenClient({
      client_id: _clientId,
      scope: _scope,
      callback: async (tokenResponse) => {
        const pending = _pendingAuth;
        _pendingAuth = null;
        if (!tokenResponse || tokenResponse.error) {
          const msg = (tokenResponse && (tokenResponse.error_description || tokenResponse.error)) || 'Otorisasi Google dibatalkan.';
          if (pending) pending.reject(new Error(msg));
          return;
        }
        if (!global.google.accounts.oauth2.hasGrantedAllScopes(tokenResponse, _scope)) {
          const err = new Error('Izin akses file aplikasi Google Drive (drive.file) diperlukan agar data tersimpan ke Spreadsheet Anda.');
          if (pending) pending.reject(err);
          return;
        }
        _accessToken = tokenResponse.access_token;
        const ttlSec = Math.max(60, Number(tokenResponse.expires_in) || 3600);
        _expiresAt = Date.now() + (ttlSec - 60) * 1000;
        try {
          _user = await fetchDriveUserProfile(_accessToken);
        } catch (e) {
          _user = _user || { displayName: 'Pengguna Google', emailAddress: '', photoLink: '' };
        }
        saveSession();
        const snap = getSessionSnapshot();
        if (typeof _callbacks.onAuthChange === 'function') {
          _callbacks.onAuthChange(snap);
        }
        if (pending) pending.resolve(snap);
      },
      error_callback: (errObj) => {
        const pending = _pendingAuth;
        _pendingAuth = null;
        const msg = (errObj && errObj.message) || 'Popup login Google ditutup atau diblokir browser.';
        if (pending) pending.reject(new Error(msg));
      }
    });
    return _tokenClient;
  }

  async function fetchDriveUserProfile(token) {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error('Gagal memuat profil akun Google.');
    const json = await res.json();
    const u = json.user || {};
    return {
      displayName: u.displayName || 'Pengguna Google',
      emailAddress: u.emailAddress || '',
      photoLink: u.photoLink || ''
    };
  }

  function init(options) {
    const opts = options || {};
    if (opts.clientId) _clientId = String(opts.clientId).trim();
    if (opts.scope) _scope = String(opts.scope).trim();
    if (typeof opts.onAuthChange === 'function') _callbacks.onAuthChange = opts.onAuthChange;
    if (typeof opts.onAuthRequired === 'function') _callbacks.onAuthRequired = opts.onAuthRequired;
    loadSession();
    const snap = getSessionSnapshot();
    if (snap.needsReauth && typeof _callbacks.onAuthRequired === 'function') {
      _callbacks.onAuthRequired(snap);
    }
    return snap;
  }

  async function signIn(options) {
    const opts = options || {};
    await initTokenClientIfNeeded();
    return new Promise((resolve, reject) => {
      _pendingAuth = { resolve, reject };
      const reqOpts = {
        prompt: opts.prompt !== undefined ? opts.prompt : (_user ? '' : 'select_account')
      };
      if (_user && _user.emailAddress) {
        reqOpts.hint = _user.emailAddress;
      }
      _tokenClient.requestAccessToken(reqOpts);
    });
  }

  function ensureToken() {
    if (isTokenValid()) return _accessToken;
    expireTokenKeepUser();
    const err = createAuthError();
    if (typeof _callbacks.onAuthRequired === 'function') {
      _callbacks.onAuthRequired(getSessionSnapshot());
    }
    throw err;
  }

  function signOut(options) {
    const opts = options || {};
    const tokenToRevoke = _accessToken;
    if (global.SheetsDB && typeof global.SheetsDB.reset === 'function') {
      global.SheetsDB.reset();
    }
    clearSession();
    if (opts.revoke && tokenToRevoke && global.google && global.google.accounts && global.google.accounts.oauth2) {
      global.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function apiFetch(url, options) {
    const opts = options || {};
    const headers = Object.assign({}, opts.headers || {});
    let bodyStr = opts.body;
    if (bodyStr && typeof bodyStr === 'object' && !(bodyStr instanceof FormData)) {
      bodyStr = JSON.stringify(bodyStr);
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
    }

    const token = ensureToken();
    headers.Authorization = `Bearer ${token}`;

    const delays = DEFAULT_CONFIG.RETRY_DELAYS_MS;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      const res = await fetch(url, {
        method: opts.method || 'GET',
        headers,
        body: bodyStr
      });

      if (res.status === 401) {
        expireTokenKeepUser();
        const err = createAuthError('Token akses Google kedaluwarsa. Klik Sambungkan Ulang untuk melanjutkan di akun yang sama.');
        if (typeof _callbacks.onAuthRequired === 'function') {
          _callbacks.onAuthRequired(getSessionSnapshot());
        }
        throw err;
      }

      if ((res.status === 429 || res.status === 503) && attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }

      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch (e) {
        data = { rawText };
      }

      if (!res.ok) {
        const msg = (data && data.error && (data.error.message || data.error)) ||
          `Permintaan Google API gagal (HTTP ${res.status}).`;
        const err = new Error(msg);
        err.status = res.status;
        err.details = data;
        throw err;
      }
      return data;
    }
    throw new Error('Melebihi batas percobaan ulang Google API.');
  }

  loadSession();

  global.GoogleAuth = {
    init,
    signIn,
    signOut,
    ensureToken,
    getSessionSnapshot,
    getAccessToken: () => (isTokenValid() ? _accessToken : ''),
    getUser: () => _user,
    isSignedIn: isTokenValid,
    apiFetch
  };
})(window);
