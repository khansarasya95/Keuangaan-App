/**
 * auth-bridge.js
 * Bridge UI login/logout Google OAuth, status spreadsheet, dan adapter callApi
 * untuk menghubungkan index.html dengan GoogleAuth, SheetsDB, dan FinanceEngine.
 */
(function (global) {
  'use strict';

  const DEFAULT_CLIENT_ID = 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com';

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

  function renderAuthBar(state) {
    const host = document.getElementById('googleAuthBar');
    if (!host) return;
    const user = state && state.user;
    const info = global.SheetsDB ? global.SheetsDB.getSpreadsheetInfo() : {};
    const sheetLink = info.spreadsheetUrl
      ? `<a href="${info.spreadsheetUrl}" target="_blank" rel="noopener" style="font-size:12px;color:#0284c7;text-decoration:underline;">Buka Sheet</a>`
      : '';

    if (user) {
      host.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
          ${user.photoLink ? `<img src="${user.photoLink}" alt="" style="width:24px;height:24px;border-radius:9999px;object-fit:cover;">` : ''}
          <span><strong>${user.displayName || 'Akun Google'}</strong> (${user.emailAddress || ''})</span>
          ${sheetLink}
          <button type="button" data-ck-auth="logout" style="padding:4px 10px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">Keluar</button>
        </div>
      `;
    } else {
      host.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
          <button type="button" data-ck-auth="login" style="padding:6px 12px;border-radius:8px;border:0;background:#0f172a;color:#fff;cursor:pointer;">Masuk dengan Google</button>
        </div>
      `;
    }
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
      try {
        btn.disabled = true;
        if (mode === 'login') {
          await signInAndSync();
        } else if (mode === 'logout') {
          signOutAndReset();
        }
      } catch (err) {
        alert(err.message || String(err));
      } finally {
        btn.disabled = false;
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
    renderAuthBar
  };
})(window);
