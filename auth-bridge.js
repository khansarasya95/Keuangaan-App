/**
 * auth-bridge.js
 * Bridge UI login/logout Google OAuth (Full-screen Login Gate + Avatar Popover di Topbar),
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

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderAuthBar(state) {
    const host = document.getElementById('googleAuthBar');
    const user = state && state.user;
    const isLoggedIn = Boolean(user);

    renderBrandTitle(user);
    setLoginGateVisible(!isLoggedIn);

    // Sembunyikan bar akun panjang yang lama agar beranda tetap bersih
    if (host) {
      host.style.display = 'none';
      host.innerHTML = '';
    }

    let wrap = document.getElementById('ckAvatarMenuWrap');
    if (!isLoggedIn) {
      if (wrap) wrap.remove();
      return;
    }

    const actions = document.querySelector('.topbar-actions');
    if (!actions) return;

    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'ckAvatarMenuWrap';
      wrap.style.cssText = 'position:relative;flex-shrink:0;';
      actions.appendChild(wrap);
    }

    const info = global.SheetsDB ? global.SheetsDB.getSpreadsheetInfo() : {};
    const sheetLink = info.spreadsheetUrl
      ? `<a href="${escapeHtml(info.spreadsheetUrl)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;padding:8px 10px;border-radius:10px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.32);color:#7DD3FC;font-size:12px;font-weight:700;text-decoration:none;">Buka Google Sheet</a>`
      : '';

    const displayName = escapeHtml(user.displayName || 'Akun Google');
    const emailAddress = escapeHtml(user.emailAddress || '');
    const initial = escapeHtml(String(user.displayName || user.emailAddress || 'U').slice(0, 1).toUpperCase());

    const avatarImg = user.photoLink
      ? `<img src="${escapeHtml(user.photoLink)}" alt="Akun" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;">`
      : `<span style="font-size:13px;font-weight:800;color:#6EE7B7;">${initial}</span>`;

    wrap.innerHTML = `
      <button type="button" id="btnAvatarToggle" aria-label="Menu Akun" style="width:36px;height:36px;padding:0;border-radius:50%;border:1.5px solid rgba(16,185,129,0.55);background:rgba(15,23,42,0.85);cursor:pointer;display:grid;place-items:center;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.28);">
        ${avatarImg}
      </button>
      <div id="ckAvatarPopover" style="display:none;position:absolute;top:44px;right:0;width:230px;padding:12px;border-radius:16px;background:rgba(15,23,42,0.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,0.14);box-shadow:0 16px 36px rgba(2,6,23,0.75);z-index:80;">
        <div style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="font-size:13px;font-weight:800;color:#F8FAFC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${displayName}</div>
          <div style="font-size:11px;color:#94A3B8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${emailAddress}</div>
        </div>
        <div style="display:grid;gap:7px;">
          ${sheetLink}
          <button type="button" data-ck-auth="logout" style="padding:8px 10px;border-radius:10px;border:1px solid rgba(244,63,94,0.4);background:rgba(244,63,94,0.14);color:#FDA4AF;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;">Keluar</button>
        </div>
      </div>
    `;

    const toggleBtn = document.getElementById('btnAvatarToggle');
    const popover = document.getElementById('ckAvatarPopover');
    if (toggleBtn && popover) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        popover.style.display = popover.style.display === 'none' ? 'block' : 'none';
      });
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
      // Tutup popover avatar jika klik di luar area menu
      const wrap = document.getElementById('ckAvatarMenuWrap');
      const popover = document.getElementById('ckAvatarPopover');
      if (popover && wrap && !wrap.contains(ev.target)) {
        popover.style.display = 'none';
      }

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

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        const popover = document.getElementById('ckAvatarPopover');
        if (popover) popover.style.display = 'none';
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
