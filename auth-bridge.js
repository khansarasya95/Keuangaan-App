/**
 * auth-bridge.js
 * Bridge UI login/logout Google OAuth (Full-screen Login Gate + Dark Glass Auth Bar),
 * status spreadsheet, dan adapter callApi untuk menghubungkan index.html dengan
 * GoogleAuth, SheetsDB, dan FinanceEngine.
 */
(function (global) {
  'use strict';

  const DEFAULT_CLIENT_ID = '558338316693-mcepg85vgb72m8p1jn0dfba72ng4i6if.apps.googleusercontent.com';

  function getClientId() {
    if (global.CK_GOOGLE_CLIENT_ID && String(global.CK_GOOGLE_CLIENT_ID).trim()) {
      return String(global.CK_GOOGLE_CLIENT_ID).trim();
    }
    const meta = document.querySelector('meta[name="google-signin-client_id"]');
    if (meta && meta.content && meta.content.trim()) {
      return meta.content.trim();
    }
    return DEFAULT_CLIENT_ID;
  }

  function setLoginGateVisible(show) {
    const gate = document.getElementById('loginGate');
    if (!gate) return;
    gate.classList.toggle('hidden', !show);
    gate.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  function renderBrandTitle(user) {
    const labelEl = document.getElementById('brandAccountName');
    if (!labelEl) return;
    const name = user && (user.displayName || user.emailAddress);
    labelEl.textContent = name ? String(name).trim() : 'rsy';
    labelEl.title = name ? String(name).trim() : 'rsy';
  }

  function renderAuthBar(state) {
    const host = document.getElementById('googleAuthBar');
    const user = state && state.user;
    const isLoggedIn = Boolean(user);
    renderBrandTitle(user);

    // Tampilkan layar login penuh saat belum login, sembunyikan saat sudah login
    setLoginGateVisible(!isLoggedIn);

    if (!host) return;
    if (!isLoggedIn) {
      host.style.display = 'none';
      host.innerHTML = '';
      return;
    }

    host.style.display = 'block';
    const info = global.SheetsDB ? global.SheetsDB.getSpreadsheetInfo() : {};
    const sheetLink = info.spreadsheetUrl
      ? `<a href="${info.spreadsheetUrl}" target="_blank" rel="noopener" style="font-size:11px;font-weight:700;color:#38BDF8;text-decoration:none;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.3);">Buka Sheet</a>`
      : '';

    const avatarHtml = user.photoLink
      ? `<img src="${user.photoLink}" alt="" style="width:28px;height:28px;border-radius:999px;object-fit:cover;border:1px solid rgba(255,255,255,0.2);">`
      : `<div style="width:28px;height:28px;border-radius:999px;display:grid;place-items:center;background:rgba(16,185,129,0.2);color:#6EE7B7;font-size:12px;font-weight:800;">${String(user.displayName || 'U').slice(0, 1).toUpperCase()}</div>`;

    host.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:#E2E8F0;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          ${avatarHtml}
          <div style="min-width:0;line-height:1.25;">
            <div style="font-weight:700;color:#F8FAFC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px;">${user.displayName || 'Akun Google'}</div>
            <div style="font-size:11px;color:#94A3B8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">${user.emailAddress || ''}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          ${sheetLink}
          <button type="button" data-ck-auth="logout" style="padding:4px 10px;border-radius:999px;border:1px solid rgba(244,63,94,0.38);background:rgba(244,63,94,0.12);color:#FDA4AF;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer;">Keluar</button>
        </div>
      </div>
    `;
  }

  async function signInAndSync() {
    if (!global.GoogleAuth) throw new Error('google-auth.js belum dimuat.');
    const session = await global.GoogleAuth.signIn();
    renderAuthBar(session);
    if (global.SheetsDB) {
      await global.SheetsDB.ensureSpreadsheet({ force: true });
      renderAuthBar(session);
    }
    if (typeof global.muatUlangData === 'function') {
      await global.muatUlangData();
    }
    return session;
  }

  function signOutAndReset() {
    if (global.GoogleAuth) {
      global.GoogleAuth.signOut({ revoke: false });
    }
    renderAuthBar(null);
  }

  function bindAuthBarEvents() {
    document.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-ck-auth]');
      if (!btn) return;
      const mode = btn.getAttribute('data-ck-auth');
      const prevHtml = btn.innerHTML;
      try {
        btn.disabled = true;
        if (mode === 'login') {
          btn.innerHTML = '<span>Menghubungkan...</span>';
          await signInAndSync();
        } else if (mode === 'logout') {
          signOutAndReset();
        }
      } catch (err) {
        alert(err.message || String(err));
      } finally {
        btn.disabled = false;
        if (mode === 'login' && document.body.contains(btn)) {
          btn.innerHTML = prevHtml;
        }
      }
    });
  }

  async function invokeAction(action, args) {
    if (!global.FinanceEngine || typeof global.FinanceEngine.callApi !== 'function') {
      throw new Error('engine.js belum dimuat.');
    }
    const res = await global.FinanceEngine.callApi(action, args || []);
    if (!res.ok) {
      const err = new Error(res.error || `Gagal menjalankan ${action}`);
      err.code = res.code || '';
      throw err;
    }
    if (action === 'generateLaporanPdf' && res.data && res.data.mode === 'client-print' && res.data.html) {
      if (typeof global.FinanceEngine.openPrintablePdf === 'function') {
        global.FinanceEngine.openPrintablePdf(res.data.html);
      }
    }
    renderAuthBar({ user: global.GoogleAuth ? global.GoogleAuth.getUser() : null });
    return res.data;
  }

  function initBridge() {
    bindAuthBarEvents();
    if (!global.GoogleAuth) return;
    const state = global.GoogleAuth.init({
      clientId: getClientId(),
      onAuthChange: (session) => renderAuthBar(session),
      onAuthRequired: () => renderAuthBar(null)
    });
    renderAuthBar(state);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBridge);
  } else {
    initBridge();
  }

  global.AuthBridge = {
    signInAndSync,
    signOutAndReset,
    invokeAction,
    renderAuthBar,
    setLoginGateVisible
  };
})(window);
