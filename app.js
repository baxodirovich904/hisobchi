/* Hisobçi: ma'lumotlar ombori, bo'limlar, soat/mavzu va ikki Qöşiş oynasi */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var CURS = ['UZS', 'USD', 'RUB'];
  var UNIT = { UZS: 'söm', USD: '$', RUB: '₽' };
  var MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun', 'İyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
  var DOW = ['Yak', 'Du', 'Se', 'Çor', 'Pay', 'Ju', 'Şan'];
  var VIEW_KEY = { 'view-asosiy': 'asosiy', 'view-kirimchiqim': 'kirimchiqim', 'view-hamyon': 'hamyon', 'view-statistika': 'statistika', 'view-monitoring': 'monitoring', 'view-sozlamalar': 'sozlamalar' };
  var USER = null, STORE = null, clockTimer = 0, themeMQ = null, secAnim = null;
  var SB = null, cloudReady = false, cloudSaveT = 0, cloudSyncing = false;

  function blank() {
    return { cards: [], cash: { UZS: 0, USD: 0, RUB: 0 }, savings: [], plans: [], log: [], settings: { timeFormat: '24', theme: 'd' } };
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function shortDate(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : iso || '--'; }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function som(n, cur) { cur = cur || 'UZS'; return fmt(n) + ' ' + UNIT[cur]; }
  function num(v) { return +String(v || '').replace(/\D/g, '') || 0; }
  function pctOf(v) { var n = parseFloat(String(v || '').replace(',', '.')); return isNaN(n) ? 0 : Math.min(100, Math.max(0, n)); }
  function maskDate(inp) {
    inp.addEventListener('input', function () {
      var v = inp.value.replace(/\D/g, '').slice(0, 8), out = v;
      if (v.length > 2) out = v.slice(0, 2) + '.' + v.slice(2);
      if (v.length > 4) out = v.slice(0, 2) + '.' + v.slice(2, 4) + '.' + v.slice(4);
      inp.value = out;
    });
  }
  function dateISO(v) {
    var m = String(v || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return null;
    var d = +m[1], mo = +m[2], y = +m[3], dt = new Date(y, mo - 1, d);
    if (mo < 1 || mo > 12 || d < 1 || dt.getDate() !== d || dt.getMonth() !== mo - 1) return null;
    return y + '-' + pad(mo) + '-' + pad(d);
  }
  function formatAmount(inp) {
    var caret = inp.selectionStart || 0, before = inp.value.slice(0, caret).replace(/\D/g, '').length;
    var digits = inp.value.replace(/\D/g, ''), formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    inp.value = formatted;
    var count = 0, pos = 0;
    if (before > 0) for (var i = 0; i < formatted.length; i++) { if (/\d/.test(formatted[i])) count++; if (count === before) { pos = i + 1; break; } }
    try { inp.setSelectionRange(pos, pos); } catch (e) {}
  }
  function storeKey() { return 'hisobchi.data.' + (USER && USER.id ? USER.id : 'guest'); }
  function applyStore(d) {
    STORE = blank();
    if (d && typeof d === 'object') {
      STORE.cards = Array.isArray(d.cards) ? d.cards : [];
      STORE.savings = Array.isArray(d.savings) ? d.savings : [];
      STORE.plans = Array.isArray(d.plans) ? d.plans : [];
      STORE.log = Array.isArray(d.log) ? d.log : [];
      if (d.cash && typeof d.cash === 'object') CURS.forEach(function (c) { STORE.cash[c] = +d.cash[c] || 0; });
      else STORE.cash.UZS = +d.cash || 0;
      if (d.settings) {
        STORE.settings.timeFormat = d.settings.timeFormat === '12' ? '12' : '24';
        STORE.settings.theme = /^(d|l|system)$/.test(d.settings.theme) ? d.settings.theme : 'd';
      }
      STORE.updatedAt = +d.updatedAt || 0;
    }
    /* eski yozuvlar: kartalar = credit/UZS, jamg'armalar = cash/UZS */
    STORE.cards.forEach(function (c) { c.currency = c.currency || 'UZS'; if (c.type !== 'plastic' && c.type !== 'credit') c.type = 'credit'; if (c.balance == null) c.balance = c.bal || 0; delete c.bal; });
    STORE.savings.forEach(function (s) { s.currency = s.currency || 'UZS'; if (s.type !== 'cash' && s.type !== 'deposit') s.type = 'cash'; if (s.balance == null) s.balance = s.bal || 0; delete s.bal; if (s.acceptsCash == null) s.acceptsCash = true; });
  }
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(storeKey()) || localStorage.getItem('hisobchi.data'); } catch (e) {}
    applyStore(raw ? JSON.parse(raw) : null);
    ensureApp();
  }
  function persistLocal() {
    if (!STORE) return;
    STORE.updatedAt = Date.now();
    try { localStorage.setItem(storeKey(), JSON.stringify(STORE)); } catch (e) {}
  }
  function pushCloud() {
    clearTimeout(cloudSaveT);
    cloudSaveT = setTimeout(function () {
      if (!SB || !USER || !cloudReady || cloudSyncing || !STORE) return;
      cloudSyncing = true;
      var snapshot = JSON.stringify(STORE);
      SB.auth.updateUser({ data: { hisobchiStore: JSON.parse(snapshot) } }).then(function () {
        cloudSyncing = false;
      }, function () {
        cloudSyncing = false;
        if (window.hisobchiNotify) window.hisobchiNotify('Bulutga saqlashda xatolik. Ma\'lumot qurilmada saqlandi.');
      });
    }, 700);
  }
  function persist() {
    persistLocal();
    pushCloud();
  }
  function cloudSync(user) {
    clearTimeout(cloudSaveT);
    USER = user || null;
    cloudReady = false;
    if (!USER) { STORE = null; renderAll(); return; }
    var localTs = 0;
    try { var raw = localStorage.getItem(storeKey()); if (raw) localTs = +JSON.parse(raw).updatedAt || 0; } catch (e) {}
    load();
    var cloud = USER.user_metadata && USER.user_metadata.hisobchiStore;
    if (cloud && typeof cloud === 'object') {
      if ((+cloud.updatedAt || 0) > localTs) {
        applyStore(cloud);
        try { localStorage.setItem(storeKey(), JSON.stringify(STORE)); } catch (e) {}
        ensureApp();
      } else if (localTs > (+cloud.updatedAt || 0)) pushCloud();
    } else if (localTs > 0) pushCloud();
    cloudReady = true;
  }
  function refreshCloud() {
    if (!SB || !USER || !cloudReady || cloudSyncing) return;
    SB.auth.getUser().then(function (res) {
      var u = res && res.data && res.data.user, cloud = u && u.user_metadata && u.user_metadata.hisobchiStore;
      if (cloud && (+cloud.updatedAt || 0) > ((STORE && STORE.updatedAt) || 0)) {
        applyStore(cloud); persistLocal(); ensureApp();
      }
    }, function () {});
  }
  function findCard(id) { for (var i = 0; i < STORE.cards.length; i++) if (STORE.cards[i].id === id) return STORE.cards[i]; return null; }
  function findSav(id) { for (var i = 0; i < STORE.savings.length; i++) if (STORE.savings[i].id === id) return STORE.savings[i]; return null; }
  function cardName(c) { return (c.bank ? c.bank + ' ' : '') + (c.system || '') + (c.last4 ? ' ··' + c.last4 : ''); }
  function srcName(r) { return r.id === 'cash' ? 'Naqd pul' : r.id ? (findSav(r.id) || findCard(r.id) || {}).name || '' : ''; }
  function toName(r) { return r.to ? (findSav(r.to) || {}).name || '' : ''; }
  function isOp(r) { return !!OPS[r.kind]; }
  var OPS = { naqd: 'Naqd qiliş', jam: 'Jamğarmaga', omonat: 'Omonatga' };

  /* ---------- soat va mavzu ---------- */
  function tickClock() {
    var el = $('clock'); if (!el) return;
    var d = new Date(), h = d.getHours(), ap = h >= 12 ? 'PM' : 'AM';
    if (STORE && STORE.settings.timeFormat === '12') h = h % 12 || 12;
    el.textContent = pad(h) + ' : ' + pad(d.getMinutes()) + ' : ' + pad(d.getSeconds()) + (STORE && STORE.settings.timeFormat === '12' ? ' ' + ap : '');
  }
  function effectiveDark(mode) {
    if (mode === 'system') return !window.matchMedia('(prefers-color-scheme: light)').matches;
    return mode !== 'l';
  }
  function setThemeMode(mode, skipPersist) {
    mode = /^(d|l|system)$/.test(mode) ? mode : 'd';
    if (themeMQ) { themeMQ.removeEventListener('change', onSysTheme); themeMQ = null; }
    if (mode === 'system') {
      themeMQ = window.matchMedia('(prefers-color-scheme: dark)');
      themeMQ.addEventListener('change', onSysTheme);
    }
    var dark = effectiveDark(mode), body = document.body;
    body.classList.toggle('d', dark); body.classList.toggle('l', !dark);
    try { localStorage.setItem('hisobchi.theme', mode); } catch (e) {}
    if (STORE) { STORE.settings.theme = mode; if (!skipPersist) persist(); }
    var fav = $('favicon'); if (fav) fav.href = dark ? 'hisobchi.svg' : 'hisobchi-kunduz.svg';
    var tc = $('themeColor'); if (tc) tc.setAttribute('content', dark ? '#000000' : '#ffffff');
    var sbStyle = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (sbStyle) sbStyle.setAttribute('content', dark ? 'black-translucent' : 'default');
    document.querySelectorAll('[data-theme-choice]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-theme-choice') === mode); });
    if (cardArt) { cardArt.stop(); if (cardModal && cardModal.open) cardArt.start(); }
    if (planArt) { planArt.stop(); if (planModal && planModal.open) planArt.start(); }
  }
  function onSysTheme() { if (STORE && STORE.settings.theme === 'system') setThemeMode('system', true); }
  function setTimeFormat(f, skipPersist) {
    if (!STORE) return;
    STORE.settings.timeFormat = f === '12' ? '12' : '24';
    if (!skipPersist) persist();
    tickClock();
    document.querySelectorAll('[data-time-format]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-time-format') === STORE.settings.timeFormat); });
  }

  /* ---------- bo'sh holat animatsiyalari ---------- */
  function secApi() { return window.__hisobchiSec || { arts: {}, canvas: {} }; }
  function viewEmpty(key) {
    if (!STORE) return true;
    var hasCards = STORE.cards.length > 0, hasSav = STORE.savings.length > 0, hasCash = CURS.some(function (c) { return STORE.cash[c] > 0; });
    if (key === 'asosiy') return !hasCards && !hasSav && !hasCash && !STORE.log.length && !debts().length;
    if (key === 'kirimchiqim') return !STORE.plans.length;
    if (key === 'hamyon') return !hasCards && !hasSav && !hasCash;
    if (key === 'statistika') return !STORE.log.length && !debts().length;
    if (key === 'monitoring') return !STORE.log.length && !debts().length;
    return true; /* sozlamalar: sayt to'liq shakllantirilguncha animatsiya qoladi */
  }
  function showEmpty(key, show) {
    var view = $('view-' + key), es = view && view.querySelector('.empty-state');
    if (!es) return;
    if (show) {
      es.hidden = false; es.classList.remove('fading');
      var api = secApi(), a = api.arts[key], cv = $(api.canvas[key]);
      if (a && cv && view.classList.contains('active') && cv.offsetParent !== null) a.start();
    } else {
      es.classList.add('fading');
      var api2 = secApi(), a2 = api2.arts[key];
      if (a2) a2.scatter();
      setTimeout(function () { es.hidden = true; es.classList.remove('fading'); }, 750);
    }
  }
  function scatterActive(key) { showEmpty(key, false); }
  function syncEmpty() {
    if (!STORE) return;
    var api = secApi(), active = document.querySelector('.view.active');
    var activeKey = active ? VIEW_KEY[active.id] : 'asosiy';
    Object.keys(api.arts).forEach(function (k) {
      var a = api.arts[k], cv = $(api.canvas[k]);
      if (!a || !cv) return;
      if (k === activeKey && viewEmpty(k) && cv.offsetParent !== null) a.start(); else a.stop();
    });
    Object.keys(VIEW_KEY).forEach(function (id) {
      var k = VIEW_KEY[id], empty = viewEmpty(k);
      var v = $(id), es = v && v.querySelector('.empty-state'), content = v && v.querySelector('.view-content');
      if (es) es.hidden = !empty;
      if (content) content.hidden = empty;
    });
    document.body.classList.toggle('is-empty', viewEmpty(activeKey));
  }

  /* ---------- hisob-kitob ---------- */
  function fee(r) { return isOp(r) && r.id && r.id !== 'cash' ? Math.round(r.amt * pctOf(r.pct) / 100) : 0; }
  function totals(rows) {
    var sum = 0, op = 0, byCur = {};
    rows.forEach(function (r) {
      var c = r.cur || 'UZS';
      if (isOp(r)) { op += r.amt; sum += fee(r); }
      else sum += r.amt;
      byCur[c] = (byCur[c] || 0) + (isOp(r) ? fee(r) : r.amt);
    });
    return { sum: sum, op: op, byCur: byCur };
  }
  function getBal(r, from) {
    var id = from || r.id, cur = r.cur || 'UZS';
    if (id === 'cash') return STORE.cash[cur] || 0;
    var s = findSav(id); if (s && s.currency === cur) return s.balance;
    var c = findCard(id); if (c && c.currency === cur) return c.balance;
    return 0;
  }
  function enough(rows, i) {
    var r = rows[i]; if (tabP !== 'chiqim' || !r.id) return true;
    var used = 0;
    rows.forEach(function (x, j) { if (j < i && x.id === r.id && (x.cur || 'UZS') === (r.cur || 'UZS')) used += x.amt; });
    var left = getBal(r) - used;
    return left > 0 && left >= r.amt;
  }
  function shortMsg(r) {
    return r.id === 'cash' ? 'Naqd pulingiz miqdorida yetarli mablağ mavjud emas'
      : r.kind === 'sav' ? 'Uşbu tanlagan Naqd jamğarmangizda yetarli mablağ mavjud emas'
      : 'Uşbu tanlagan kartangizda yetarli mablağ mavjud emas';
  }
  function addLog(dir, text, amt, cur, date) { STORE.log.unshift({ dir: dir, text: text, amt: amt, cur: cur || 'UZS', date: date || shortDate(todayISO()) }); }
  function applyIncome(r) {
    var cur = r.cur || 'UZS';
    if (r.id === 'cash') STORE.cash[cur] = (STORE.cash[cur] || 0) + r.amt;
    else { var c = findCard(r.id); if (c) c.balance += r.amt; }
    addLog('in', srcName(r) + ': ' + (r.salary ? 'oylik iş haqi' : 'tuşum') + (r.name ? ' (' + r.name + ')' : ''), r.amt, cur, r.date);
  }
  function applyExpense(r) {
    var cur = r.cur || 'UZS';
    if (r.id === 'cash') STORE.cash[cur] = (STORE.cash[cur] || 0) - r.amt;
    else if (r.kind === 'sav') { var s = findSav(r.id); if (s) s.balance -= r.amt; }
    else { var c = findCard(r.id); if (c) { c.balance -= r.amt; if (c.type === 'credit') { c.used = r.date; c.due = r.due; } } }
    addLog('out', srcName(r) + (r.name ? ': ' + r.name : ''), r.amt, cur, r.date);
  }
  function execute(r, payFrom) {
    if (r.done) return true;
    var src = payFrom || r.id, cur = r.cur || 'UZS', f = isOp(r) ? fee(r) : 0;
    var have = getBal(r, src);
    if (have < r.amt + f || have <= 0) { ptoast(src === 'cash' ? shortMsg({ id: 'cash' }) : shortMsg({ id: src })); return false; }
    if (src === 'cash') STORE.cash[cur] -= r.amt + f;
    else { var c = findCard(src); if (c) c.balance -= r.amt + f; }
    var from = src === 'cash' ? 'Naqd pul' : (findCard(src) || {}).name || '';
    if (isOp(r)) {
      var dest = findSav(r.to);
      if (r.kind === 'naqd') STORE.cash[cur] = (STORE.cash[cur] || 0) + r.amt;
      else if (dest) dest.balance += r.amt;
      addLog('op', from + ' → ' + (r.kind === 'naqd' ? 'naqd qilindi' : toName(r) + (r.kind === 'jam' ? ' jamğarmasiga qöşildi' : ' omonatiga qöyildi')), r.amt, cur, shortDate(todayISO()));
      if (f) addLog('out', from + ': xizmat haqi ' + String(pctOf(r.pct)).replace('.', ',') + '%', f, cur, shortDate(todayISO()));
    } else if (r.debt) {
      var k = findCard(r.id);
      if (k) { k.balance = Math.min(k.limit || k.balance, k.balance + r.amt); addLog('out', k.name + ' qarzi tölandi (' + from + ')', r.amt, cur, shortDate(todayISO())); }
    } else addLog('out', from + (r.name ? ': ' + r.name : ''), r.amt, cur, shortDate(todayISO()));
    r.done = true; return true;
  }
  function debts() { return STORE ? STORE.cards.filter(function (c) { return c.type === 'credit' && c.limit && c.balance < c.limit; }) : []; }

  /* ---------- 1-VAZIFA: yagona "Qöşiş" oynasi (Hamyon) ---------- */
  var cardModal, cardArt, cTab = 'plastic', cVal = {}, cToastT;
  var SYSTEMS = ['UZCARD', 'HUMO', 'Visa', 'Mastercard', 'UnionPay', 'HUMO-Visa', 'UZCARD-UnionPay'];
  var CUR_OPTS = [['UZS', 'UZS (söm)'], ['USD', 'USD ($)'], ['RUB', 'RUB (₽)']];
  var CTITLES = { plastic: 'Yangi plastik karta qöşiş', credit: 'Yangi kredit karta qöşiş', savings: 'Yangi jamğarma qöşiş', deposit: 'Yangi omonat qöşiş' };
  var DOWN = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
  function cinput(id, label, ph, extra) { return '<label class="field"><span>' + label + '</span><input id="' + id + '" placeholder="' + ph + '" autocomplete="off" ' + (extra || 'maxlength="30"') + '></label>'; }
  function cpick(key, label, ph) { return '<div class="field hq-pick"><span>' + label + '</span><button type="button" class="hq-btn ph" data-pick="' + key + '" aria-haspopup="listbox" aria-expanded="false"><b style="font-weight:inherit">' + ph + '</b>' + DOWN + '</button></div>'; }
  var C_LAST4 = cinput('hqLast4', 'Kartaning oxirgi 4 raqami', '****1234', 'inputmode="numeric" maxlength="4"');
  var C_BANKROW = '<div class="hq-row">' + cinput('hqBank', 'Bank nomi', 'Masalan: Kapitalbank') + cpick('system', 'Karta turi', 'Tanlang') + '</div>';
  var C_CUR = '<div class="hq-row money">' + cinput('hqLimit', 'Kredit summasi', '5 000 000', 'inputmode="numeric" maxlength="15" data-amount') + cpick('currency', 'Pul birligi', 'UZS (söm)') + '</div>';
  var C_DATE = '<div class="hq-datecard"><span>Oçiliş sanasini kiriting</span><button type="button" class="hq-btn ph" id="hqDateBtn" aria-expanded="false"><b style="font-weight:inherit">KK.OO.YYYY</b><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="4"/><path d="M4 10h16M9 3v4M15 3v4"/></svg></button></div><div class="hq-cal" id="hqCal" hidden></div>';
  var C_PANELS = {
    plastic: C_BANKROW + C_LAST4,
    credit: C_BANKROW + C_LAST4 + C_CUR,
    savings: '<div class="hq-row">' + cinput('hqName', 'Jamğarma nomi', 'Masalan: Zaxira') + cpick('currency', 'Pul birligi', 'UZS (söm)') + '</div>' + C_DATE,
    deposit: cinput('hqBank', 'Bank nomi', 'Masalan: Kapitalbank') + '<div class="hq-row">' + cinput('hqName', 'Omonat nomi', 'Masalan: Orzu') + cpick('currency', 'Pul birligi', 'UZS (söm)') + '</div>' + C_DATE
  };
  function ctoast(text) {
    var old = cardModal.querySelector('.hq-toast'); if (old) old.remove(); clearTimeout(cToastT);
    var d = document.createElement('div'); d.className = 'hq-toast'; d.setAttribute('role', 'alert'); d.textContent = text;
    cardModal.appendChild(d); cToastT = setTimeout(function () { d.remove(); }, 2600);
  }
  function cCloseMenus() {
    var panel = $('hqPanel'); if (!panel) return;
    panel.querySelectorAll('.hq-menu').forEach(function (m) { m.remove(); });
    panel.querySelectorAll('[data-pick]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function cMoveInd() {
    var b = $('hqTabs').querySelector('[data-tab="' + cTab + '"]');
    $('hqInd').style.left = b.offsetLeft + 'px'; $('hqInd').style.width = b.offsetWidth + 'px';
    $('hqTabs').scrollTo({ left: b.offsetLeft - ($('hqTabs').clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  }
  function cSetTab(t) {
    cTab = t; cVal = { currency: 'UZS' };
    $('hqTabs').querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === t)); });
    var h = $('cardModalTitle'); h.textContent = CTITLES[t] || '';
    $('hqPanel').innerHTML = C_PANELS[t] || ''; $('cardMsg').textContent = ''; $('hqScroll').scrollTop = 0;
    var curBtn = $('hqPanel').querySelector('[data-pick="currency"]'); if (curBtn) curBtn.classList.remove('ph');
    [h, $('hqPanel')].forEach(function (e) { e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); });
    cMoveInd();
  }
  function cDrawCal() {
    var y = cView.getFullYear(), m = cView.getMonth(), now = new Date(), h = '';
    h += '<div class="hq-calhead"><button type="button" class="hq-month" data-cal="mode">' + y + '-yil ' + (cMode ? '' : MONTHS[m]) + DOWN + '</button><div class="hq-nav"><button type="button" data-cal="-1" aria-label="Oldingi"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button><i></i><button type="button" data-cal="1" aria-label="Keyingi"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div></div>';
    if (cMode) h += '<div class="hq-months">' + MONTHS.map(function (n, i) { return '<button type="button" data-month="' + i + '" class="' + (i === m ? 'sel' : '') + '">' + n + '</button>'; }).join('') + '</div>';
    else {
      h += '<div class="hq-grid">' + DOW.map(function (d) { return '<span>' + d + '</span>'; }).join('');
      for (var i = 0; i < new Date(y, m, 1).getDay(); i++) h += '<span></span>';
      for (var d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
        var iso = y + '-' + pad(m + 1) + '-' + pad(d), today = new Date(y, m, d).toDateString() === now.toDateString();
        h += '<button type="button" data-day="' + iso + '" class="' + (cVal.opened === iso ? 'sel ' : '') + (today ? 'today' : '') + '">' + d + '</button>';
      }
      h += '</div>';
    }
    $('hqCal').innerHTML = h;
  }
  var cView, cMode;
  function openCard(start) {
    if (!STORE) return;
    cTab = (start === 'cash' || !CTITLES[start]) ? 'plastic' : start;
    cardModal.showModal(); cSetTab(cTab); cMoveInd();
    if (cardArt) setTimeout(function () { cardArt.start(); }, 80);
  }
  function initCardModal() {
    cardModal = $('cardModal'); if (!cardModal) return;
    var ART = { hBox: 150, wordFill: true, wordFit: true, font: "'Batica Sans'", density: 90, maxParts: 1050, hMaxParts: 680 };
    cardArt = initArt('cardModalArt', false, false, true, ART);
    $('hqTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]'); if (!b) return;
      if (b.dataset.tab === 'cash') return ctoast('Naqd pulni xozirça faqat Kirim-Çiqim bölimida qöşiş mumkin');
      if (b.dataset.tab !== cTab) cSetTab(b.dataset.tab);
    });
    var panel = $('hqPanel');
    panel.addEventListener('click', function (e) {
      e.stopPropagation();
      var t = e.target.closest('button'); if (!t) return cCloseMenus();
      if (t.dataset.pick) {
        var key = t.dataset.pick, was = t.getAttribute('aria-expanded') === 'true'; cCloseMenus(); if (was) return;
        t.setAttribute('aria-expanded', 'true');
        var menu = document.createElement('div'); menu.className = 'hq-menu'; menu.setAttribute('role', 'listbox');
        (key === 'system' ? SYSTEMS.map(function (s) { return [s, s]; }) : CUR_OPTS).forEach(function (o) {
          var b = document.createElement('button'); b.type = 'button'; b.textContent = o[1]; b.dataset.opt = o[0]; b.dataset.key = key;
          if (cVal[key] === o[0]) b.className = 'on'; menu.appendChild(b);
        });
        t.parentNode.appendChild(menu); menu.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (t.dataset.opt) {
        cVal[t.dataset.key] = t.dataset.opt;
        var btn = panel.querySelector('[data-pick="' + t.dataset.key + '"]');
        btn.querySelector('b').textContent = t.textContent; btn.classList.remove('ph'); cCloseMenus();
      } else if (t.id === 'hqDateBtn') {
        cCloseMenus(); var cal = $('hqCal'); cal.hidden = !cal.hidden; t.setAttribute('aria-expanded', String(!cal.hidden));
        if (!cal.hidden) { cView = cVal.opened ? new Date(cVal.opened + 'T00:00') : new Date(); cView.setDate(1); cMode = false; cDrawCal(); cal.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      } else if (t.dataset.cal === 'mode') { cMode = !cMode; cDrawCal(); }
      else if (t.dataset.cal) { if (cMode) cView.setFullYear(cView.getFullYear() + +t.dataset.cal); else cView.setMonth(cView.getMonth() + +t.dataset.cal); cDrawCal(); }
      else if (t.dataset.month) { cView.setMonth(+t.dataset.month); cMode = false; cDrawCal(); }
      else if (t.dataset.day) {
        cVal.opened = t.dataset.day; var p = cVal.opened.split('-'), b = $('hqDateBtn');
        b.querySelector('b').textContent = p[2] + '.' + p[1] + '.' + p[0]; b.classList.remove('ph'); b.setAttribute('aria-expanded', 'false'); $('hqCal').hidden = true;
      }
    });
    cardModal.addEventListener('click', function (e) { if (!e.target.closest('.hq-pick')) cCloseMenus(); });
    panel.addEventListener('input', function (e) {
      if (e.target.id === 'hqLast4') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
      else if (e.target.hasAttribute('data-amount')) formatAmount(e.target);
    });
    cardModal.querySelector('[data-card-close]').addEventListener('click', function () { cardModal.close(); });
    cardModal.addEventListener('close', function () { if (cardArt) cardArt.stop(); cCloseMenus(); });
    $('cardForm').addEventListener('submit', function (e) {
      e.preventDefault(); cCloseMenus();
      function get(id) { return $(id) ? $(id).value.trim() : ''; }
      var err = '';
      if ((cTab === 'plastic' || cTab === 'credit' || cTab === 'deposit') && !get('hqBank')) err = 'Bank nomini kiriting.';
      else if ((cTab === 'plastic' || cTab === 'credit') && !cVal.system) err = 'Karta turini tanlang.';
      else if ((cTab === 'plastic' || cTab === 'credit') && get('hqLast4').length !== 4) err = 'Kartaning oxirgi 4 raqamini kiriting.';
      else if (cTab === 'credit' && !num(get('hqLimit'))) err = 'Kredit summasini kiriting.';
      else if ((cTab === 'savings' || cTab === 'deposit') && !get('hqName')) err = (cTab === 'savings' ? 'Jamğarma' : 'Omonat') + ' nomini kiriting.';
      else if ((cTab === 'savings' || cTab === 'deposit') && !cVal.opened) err = 'Oçiliş sanasini tanlang.';
      $('cardMsg').textContent = err;
      if (err) return;
      var cur = cVal.currency || 'UZS';
      if (cTab === 'plastic' || cTab === 'credit') {
        STORE.cards.push({ id: uid(), type: cTab, name: cardName({ bank: get('hqBank'), system: cVal.system, last4: get('hqLast4') }),
          bank: get('hqBank'), system: cVal.system, last4: get('hqLast4'), currency: cur, limit: cTab === 'credit' ? num(get('hqLimit')) : 0,
          balance: 0 });
      } else {
        STORE.savings.push({ id: uid(), type: cTab === 'savings' ? 'cash' : 'deposit', name: get('hqName'), bank: get('hqBank') || '',
          currency: cur, balance: 0, openedAt: cVal.opened, acceptsCash: cTab === 'deposit' });
      }
      persist(); cardModal.close(); renderAll(); scatterActive('hamyon');
      ptoast(cTab === 'deposit' ? 'Omonat qöşildi' : cTab === 'savings' ? 'Jamğarma qöşildi' : 'Karta qöşildi');
    });
  }

  /* ---------- 2-VAZIFA: "Kirim / Çiqim / Reja" oynasi ---------- */
  var planModal, planArt, tabP = 'kirim', pRows = [], pName = '', pEdit = null, pPop = null, pToastT;
  var PTXT = {
    kirim:  { title: 'Yangi kirim qöşiş', name: 'Kirimning nomi', ph: 'Masalan: Yanvar oyi kirimi', head: 'Umumiy kirim summasi', row: 'Kirim nomi' },
    chiqim: { title: 'Yangi çiqim qöşiş', name: 'Çiqimning nomi', ph: 'Masalan: Yanvar oyi çiqimi', head: 'Umumiy çiqim summasi', row: 'Çiqim nomi' },
    reja:   { title: 'Yangi reja qöşiş', name: 'Rejangiz nomi', ph: 'Masalan: Dekabr rejasi', head: 'Xarajatlar', row: 'Xarajat nomi' }
  };
  function blankRow() { return { name: '', amt: 0, date: '', cur: 'UZS' }; }
  function ptoast(t) {
    var old = document.querySelector('.hq-toast'); if (old) old.remove(); clearTimeout(pToastT);
    var d = document.createElement('div'); d.className = 'hq-toast'; d.setAttribute('role', 'alert'); d.textContent = t;
    (planModal && planModal.open ? planModal : document.body).appendChild(d); pToastT = setTimeout(function () { d.remove(); }, 2600);
  }
  function pClosePop() { if (pPop) pPop.remove(); pPop = null; }
  function pOpenPop(anchor, items, title, back) {
    pClosePop(); pPop = document.createElement('div'); pPop.className = 'hq-menu kq-pop';
    if (back) { var b = document.createElement('button'); b.type = 'button'; b.className = 'kq-back'; b.textContent = '← ' + title; b.onclick = function (e) { e.stopPropagation(); back(); }; pPop.appendChild(b); }
    items.forEach(function (it) {
      var b = document.createElement('button'); b.type = 'button';
      b.innerHTML = '<span>' + esc(it[0]) + (it[3] ? ' <b class="debt">Qarz</b>' : '') + '</span><small>' + (it[1] || '') + '</small>';
      b.onclick = function (e) { e.stopPropagation(); it[2](); }; pPop.appendChild(b);
    });
    if (!items.length) pPop.insertAdjacentHTML('beforeend', '<small style="padding:10px">Hozirça yöq</small>');
    anchor.appendChild(pPop); pPop.scrollIntoView({ block: 'nearest' });
  }
  function pSetTab(t, keep) {
    tabP = t; if (!keep) { pRows = [blankRow()]; pName = ''; pEdit = null; }
    var x = PTXT[t];
    $('hqTitle').textContent = x.title; $('nameLbl').textContent = x.name; $('planName').placeholder = x.ph; $('planName').value = pName; $('headLbl').textContent = x.head;
    $('pqTabs').querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === t)); });
    var b = $('pqTabs').querySelector('[data-tab="' + t + '"]'); $('pqInd').style.left = b.offsetLeft + 'px'; $('pqInd').style.width = b.offsetWidth + 'px';
    [$('hqTitle'), $('pqRows')].forEach(function (e) { e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); });
    pClosePop(); pDraw(); $('pqScroll').scrollTop = 0;
  }
  function pSumLine() {
    var t = totals(pRows);
    $('planTotal').textContent = CURS.filter(function (c) { return t.byCur[c]; }).map(function (c) { return som(t.byCur[c], c); }).join(' · ') || som(0);
    $('opTotal').textContent = t.op ? 'Amaliyot (xarajat emas): ' + CURS.filter(function (c) { return pRows.some(function (r) { return isOp(r) && (r.cur || 'UZS') === c; }); }).map(function (c) { return som(pRows.reduce(function (a, r) { return a + (isOp(r) && (r.cur || 'UZS') === c ? r.amt : 0); }, 0), c); }).join(' · ') : '';
  }
  function pChip(r) {
    if (!r.id) return '';
    var h = '<div class="kq-chip"><span>' + esc(srcName(r)) + (r.debt ? ' <b class="debt">Qarz</b>' : '') + (isOp(r) ? ' · ' + OPS[r.kind] : '') + (r.salary ? ' · Oylik iş haqi' : '') + '</span></div>';
    if (r.kind === 'jam' && tabP === 'reja' || r.kind === 'omonat') h += '<button type="button" class="hq-btn kq-to" data-to>' + esc(toName(r) || (r.kind === 'jam' ? 'Qaysi jamğarmaga?' : 'Qaysi omonatga?')) + '</button>';
    if (isOp(r) && tabP === 'reja' && r.id !== 'cash') h += '<div class="kq-pct"><input data-f="pct" inputmode="decimal" maxlength="5" placeholder="Foiz, 0–100" value="' + esc(r.pct || '') + '"><span data-fee>% = ' + som(fee(r), r.cur) + '</span></div>';
    return h;
  }
  function pDraw() {
    $('pqRows').innerHTML = pRows.map(function (r, i) {
      return '<div class="kq-row" data-i="' + i + '"><span class="kq-n">' + (i + 1) + '.</span><div class="kq-fields">' +
        '<input class="kq-in kq-name" data-f="name" placeholder="' + PTXT[tabP].row + '" value="' + esc(r.name) + '">' + pChip(r) +
        '<input class="kq-in" data-f="amt" inputmode="numeric" placeholder="Summa" value="' + (r.amt ? fmt(r.amt) : '') + '">' +
        '<input class="kq-in" data-f="date" inputmode="numeric" maxlength="10" placeholder="KK.OO.YYYY" value="' + r.date + '">' +
        (tabP === 'chiqim' && r.kind === 'kredit' ? '<input class="kq-in kq-name" data-f="due" inputmode="numeric" maxlength="10" placeholder="Tölaş sanasi: KK.OO.YYYY" value="' + (r.due || '') + '">' : '') +
        '</div><div class="kq-pm"><button type="button" data-del aria-label="Öçiriş">−</button><button type="button" data-add aria-label="Qöşiş">+</button></div></div>';
    }).join('');
    pSumLine();
  }
  function pChoose(i, o) {
    var r = pRows[i], n = Object.assign({ name: r.name, amt: r.amt, date: r.date, cur: r.cur || 'UZS' }, o);
    if (tabP === 'reja' && o.kind === 'kredit') { var c = findCard(o.id), owe = (c.limit || 0) - c.balance; if (owe > 0) { n.debt = true; n.amt = owe; } }
    var copy = pRows.slice(); copy[i] = n; pClosePop();
    if (!enough(copy, i)) return ptoast(shortMsg(n));
    pRows[i] = n; pDraw();
  }
  function pSourceMenu(i, anchor) {
    var root = function () { pSourceMenu(i, anchor); };
    var cur = pRows[i].cur || 'UZS';
    var cards = function (type, extra, back, title, withCash) {
      var l = STORE.cards.filter(function (c) { return c.type === type && c.currency === cur; }).map(function (c) {
        var owe = type === 'credit' ? (c.limit || 0) - c.balance : 0;
        return [c.name, som(c.balance, cur), function () { pChoose(i, Object.assign({ id: c.id, cur: cur }, extra)); }, tabP === 'reja' && owe > 0];
      });
      if (withCash) l.push(['Naqd pul', som(STORE.cash[cur] || 0, cur), function () { pChoose(i, Object.assign({ id: 'cash', cur: cur }, extra)); }]);
      pOpenPop(anchor, l, title, back);
    };
    var cash = ['Naqd pul', som(STORE.cash[cur] || 0, cur), function () { pChoose(i, { id: 'cash', kind: 'cash', cur: cur }); }];
    if (tabP === 'kirim') return pOpenPop(anchor, [
      ['Oylik iş haqi', '›', function () { cards('plastic', { kind: 'plastic', salary: true }, root, 'Oylik iş haqi'); }],
      ['Boşqa tuşumlar', '›', function other() {
        pOpenPop(anchor, [['Plastik kartalar', '›', function () { cards('plastic', { kind: 'plastic' }, other, 'Plastik kartalar'); }], cash], 'Boşqa tuşumlar', root);
      }]]);
    var list = [
      ['Plastik kartalar', '›', function () { cards('plastic', { kind: 'plastic' }, root, 'Plastik kartalar'); }],
      ['Kredit kartalar', '›', function () { cards('credit', { kind: 'kredit' }, root, 'Kredit kartalar'); }]];
    if (tabP === 'chiqim') list.push(
      ['Naqd pul', '›', function () { pOpenPop(anchor, [cash], 'Naqd pul', root); }],
      ['Naqd Jamğarma', '›', function () { pOpenPop(anchor, STORE.savings.filter(function (s) { return s.type === 'cash' && s.currency === cur; }).map(function (s) { return [s.name, som(s.balance, cur), function () { pChoose(i, { id: s.id, kind: 'sav', cur: cur }); }]; }), 'Naqd Jamğarma', root); }]);
    else list.push(
      ['Naqd pul', '›', function () { cards('plastic', { kind: 'naqd' }, root, 'Qaysi kartadan?'); }],
      ['Naqd Jamğarma', '›', function () { cards('plastic', { kind: 'jam' }, root, 'Qayerdan?', true); }],
      ['Bank omonatlari', '›', function () { cards('plastic', { kind: 'omonat' }, root, 'Qayerdan?', true); }]);
    pOpenPop(anchor, list);
  }
  function openPlan(t, pre) {
    if (!STORE) return;
    planModal.showModal(); pRows = pre ? JSON.parse(JSON.stringify(pre)) : [blankRow()]; pName = pre ? 'Qarz tölovi' : ''; pEdit = null;
    pSetTab(t || 'kirim', true);
    setTimeout(function () { if (planArt) planArt.start(); }, 80);
  }
  function initPlanModal() {
    planModal = $('planModal'); if (!planModal) return;
    var ART = { hBox: 150, wordFill: true, wordFit: true, font: "'Batica Sans'", density: 90, maxParts: 1050, hMaxParts: 680 };
    planArt = initArt('planModalArt', false, false, true, ART);
    $('pqTabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) pSetTab(b.dataset.tab); });
    var box = $('pqRows');
    box.addEventListener('click', function (e) {
      var row = e.target.closest('.kq-row'); if (!row) return; var i = +row.dataset.i; e.stopPropagation();
      if (e.target.matches('[data-add]')) { pRows.splice(i + 1, 0, blankRow()); pDraw(); box.children[i + 1].scrollIntoView({ block: 'nearest' }); }
      else if (e.target.matches('[data-del]')) { pRows.splice(i, 1); if (!pRows.length) pRows = [blankRow()]; pDraw(); }
      else if (e.target.matches('[data-f="name"]')) { if (!pPop || !row.contains(pPop)) pSourceMenu(i, row.querySelector('.kq-fields')); }
      else if (e.target.closest('[data-to]')) {
        var r = pRows[i], cur = r.cur || 'UZS';
        var list = r.kind === 'jam' ? STORE.savings.filter(function (s) { return s.type === 'cash' && s.currency === cur; })
          : STORE.savings.filter(function (d) { return d.type === 'deposit' && d.currency === cur && (r.id !== 'cash' || d.acceptsCash); });
        pOpenPop(row.querySelector('.kq-fields'), list.map(function (s) { return [s.name, som(s.balance, cur), function () { r.to = s.id; pClosePop(); pDraw(); }]; }));
      }
    });
    box.addEventListener('input', function (e) {
      var row = e.target.closest('.kq-row'), r = pRows[+row.dataset.i], f = e.target.dataset.f, v = e.target.value;
      if (f === 'amt') { r.amt = num(v); e.target.value = r.amt ? fmt(r.amt) : ''; }
      else if (f === 'date' || f === 'due') { var d = v.replace(/\D/g, '').slice(0, 8); r[f] = e.target.value = [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.'); }
      else if (f === 'pct') { v = v.replace('.', ',').replace(/[^\d,]/g, ''); if (pctOf(v) >= 100) v = '100'; r.pct = e.target.value = v; row.querySelector('[data-fee]').textContent = '% = ' + som(fee(r), r.cur); }
      else { r.name = v; pClosePop(); }
      pSumLine();
    });
    box.addEventListener('change', function (e) {
      if (e.target.dataset.f !== 'amt') return; var i = +e.target.closest('.kq-row').dataset.i;
      if (!enough(pRows, i)) { var r = pRows[i]; ptoast(shortMsg(r)); delete r.id; delete r.kind; pDraw(); }
    });
    $('planName').addEventListener('input', function (e) { pName = e.target.value; pClosePop(); });
    $('planName').addEventListener('click', function (e) {
      e.stopPropagation(); if (tabP !== 'reja' || !STORE.plans.length) return;
      pOpenPop($('nameWrap'), STORE.plans.map(function (pl) {
        return [pl.name, '', function () { pName = pl.name; pRows = JSON.parse(JSON.stringify(pl.rows)); pEdit = pl; pSetTab('reja', true); $('hqTitle').textContent = 'Rejani tahrirlaş'; }];
      }));
    });
    planModal.addEventListener('click', function (e) { if (!e.target.closest('.hq-menu')) pClosePop(); });
    $('pqClose').onclick = function () { planModal.close(); };
    planModal.addEventListener('close', function () { if (planArt) planArt.stop(); pClosePop(); });
    $('planForm').addEventListener('submit', function (e) {
      e.preventDefault(); pClosePop();
      var used = pRows.filter(function (r) { return r.name || r.amt || r.id; });
      if (!pName.trim()) return ptoast(PTXT[tabP].name + ' kiritilmagan');
      if (!used.length) return ptoast('Kamida bitta qator kiriting');
      for (var i = 0; i < used.length; i++) {
        var r = used[i];
        if (!r.amt || r.date.length !== 10) return ptoast((i + 1) + '-qatorda summa va sanani kiriting');
        if (tabP !== 'reja' && !r.id) return ptoast((i + 1) + '-qatorda hisobni tanlang');
        if ((r.kind === 'omonat' || tabP === 'reja' && r.kind === 'jam') && !r.to) return ptoast((i + 1) + '-qatorda qayerga qöşilişini tanlang');
        if (tabP === 'chiqim' && r.kind === 'kredit' && (r.due || '').length !== 10) return ptoast('Tölaş sanasini kiriting');
        if (!enough(used, i)) return ptoast(shortMsg(r));
      }
      /* turli birliklarni aralashtirmaslik */
      var cur0 = used[0].cur || 'UZS';
      if (used.some(function (r) { return (r.cur || 'UZS') !== cur0; })) return ptoast('Har xil pul birliklarini birga qöşib bo‘lmaydi');
      if (tabP === 'reja') {
        if (pEdit) { pEdit.name = pName; pEdit.rows = used; }
        else STORE.plans.push({ id: uid(), name: pName, rows: used });
      } else used.forEach(tabP === 'kirim' ? applyIncome : applyExpense);
      var key = tabP === 'reja' ? 'kirimchiqim' : (tabP === 'kirim' ? 'asosiy' : 'hamyon');
      persist(); planModal.close(); renderAll(); scatterActive(key);
    });
  }

  /* ---------- bo'limlarni chizish ---------- */
  function moneyTotals() {
    var out = {};
    CURS.forEach(function (c) { out[c] = STORE.cash[c] || 0; });
    STORE.cards.forEach(function (c) { out[c.currency] = (out[c.currency] || 0) + c.balance; });
    STORE.savings.forEach(function (s) { out[s.currency] = (out[s.currency] || 0) + s.balance; });
    return out;
  }
  function moneyLine(map, prefix) {
    return '<div class="money-tot">' + CURS.filter(function (c) { return map[c] || prefix; }).map(function (c) { return '<b>' + (prefix || '') + som(map[c] || 0, c) + '</b>'; }).join('') + '</div>';
  }
  function debtCards(withBtn) {
    return debts().map(function (c) {
      return '<div class="glass debt-card"><h2 class="card-head"> ' + esc(c.name) + ' Kredit kartasi qarzi</h2>' +
        '<div class="debt-amt">' + som((c.limit || 0) - c.balance, c.currency) + '</div>' +
        '<p class="sub">Yeçilgan sana: ' + esc(c.used || '--') + '<br>Tölaş sanasi: ' + esc(c.due || '--') + '</p>' +
        (withBtn ? '<button class="btn-soft" type="button" data-debt="' + c.id + '">Tölovni rejaga qöşiş</button>' : '') + '</div>';
    }).join('');
  }
  function renderAsosiy() {
    var el = $('dashContent'); if (!el) return;
    var t = moneyTotals(), d = debts();
    var h = '<div class="dash"><div class="col"><div class="glass balance-card"><div class="balance-head"><span class="label">Umumiy balans</span></div>' +
      '<div class="big">' + (t.UZS ? fmt(t.UZS) : '0') + ' <span style="font-size:16px">söm</span></div>' + moneyLine(t) + '</div>' +
      (d.length ? debtCards(true) : '') + '</div><div class="col">' +
      '<div class="glass"><div class="card-head"><h2>So‘nggi harakatlar</h2></div>' +
      (STORE.log.length ? STORE.log.slice(0, 8).map(function (x) {
        return '<div class="tx"><div class="tx-name">' + esc(x.text) + '</div><div class="tx-amt ' + (x.dir === 'in' ? 'in' : 'out') + '">' + (x.dir === 'in' ? '+' : x.dir === 'op' ? '⇄' : '−') + som(x.amt, x.cur) + '</div></div>';
      }).join('') : '<p class="muted-note">Hali harakat yo‘q</p>') + '</div></div></div>';
    el.innerHTML = h;
  }
  function renderWallet() {
    var el = $('walletContent'); if (!el) return;
    var plastic = STORE.cards.filter(function (c) { return c.type === 'plastic'; });
    var credit = STORE.cards.filter(function (c) { return c.type === 'credit'; });
    var sav = STORE.savings.filter(function (s) { return s.type === 'cash'; });
    var dep = STORE.savings.filter(function (s) { return s.type === 'deposit'; });
    function list(title, tab, rows, ico, empty) {
      return '<div class="glass"><div class="sec-title"><h2>' + title + '</h2><button class="wallet-add" style="width:auto;margin:0" type="button" data-add-card="' + tab + '">+ Qöşiş</button></div>' +
        (rows.length ? rows : '<p class="sec-sub">' + empty + '</p>') + '</div>';
    }
    function row(nm, mt, val, tab) {
      return '<div class="wallet-row"><div class="w-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg></div>' +
        '<div><div class="w-nm">' + esc(nm) + '</div>' + (mt ? '<div class="w-mt">' + esc(mt) + '</div>' : '') + '</div><div class="w-val">' + val + '</div>' +
        (tab ? '<button class="w-add" type="button" data-add-card="' + tab + '" aria-label="Qöşiş">+</button>' : '') + '</div>';
    }
    var h = '<div class="col">';
    h += list('Plastik kartalar', 'plastic', plastic.map(function (c) { return row(c.name, c.system + ' · ' + c.currency, som(c.balance, c.currency)); }), '', 'Karta yo‘q');
    h += list('Kredit kartalar', 'credit', credit.map(function (c) { return row(c.name, (c.due ? 'Tölaş: ' + c.due + ' · ' : '') + c.currency, som(c.balance, c.currency) + ' / ' + som(c.limit, c.currency)); }), '', 'Karta yo‘q');
    h += list('Naqd pul', 'cash', CURS.map(function (c) { return row('Naqd pul (' + c + ')', '', som(STORE.cash[c] || 0, c)); }), '', '');
    h += list('Naqd Jamğarma', 'savings', sav.map(function (s) { return row(s.name, 'Oçilgan: ' + shortDate(s.openedAt) + ' · ' + s.currency, som(s.balance, s.currency)); }), '', 'Jamğarma yo‘q');
    h += list('Bank omonatlari', 'deposit', dep.map(function (s) { return row(s.name, (s.bank ? s.bank + ' · ' : '') + 'Oçilgan: ' + shortDate(s.openedAt) + (s.acceptsCash ? ' · naqd qabul qiladi' : '') + ' · ' + s.currency, som(s.balance, s.currency)); }), '', 'Omonat yo‘q');
    h += '<button class="add-btn" type="button" data-add-card="plastic" style="justify-content:center"><svg viewBox="0 0 24 24"><use href="#ic-plus"/></svg> Ma\'lumot qöşiş</button></div>';
    el.innerHTML = h;
  }
  function renderPlans() {
    var el = $('planContent'); if (!el) return;
    var h = '<div class="col"><div class="sec-title"><h2>Rejalar</h2><button class="wallet-add" style="width:auto;margin:0" type="button" id="planAddBtn">+ Amal qöşiş</button></div>';
    h += STORE.plans.map(function (pl, pi) {
      var t = totals(pl.rows);
      return '<div class="glass"><div class="sec-title"><h2>' + esc(pl.name) + '</h2></div><table class="plan-table"><tr><th>№</th><th>Nomi / hisob</th><th>Sana</th><th>Summa</th></tr>' +
        pl.rows.map(function (r, i) {
          var what = isOp(r) ? srcName(r) + ' → ' + (r.kind === 'naqd' ? 'naqd qilindi' : toName(r)) + (fee(r) ? ' (xizmat haqi ' + fmt(fee(r)) + ')' : '')
            : (r.name || srcName(r)) + (r.debt ? ' (qarz)' : '');
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(what) + (isOp(r) ? '<small>amaliyot</small>' : '') +
            (r.done ? '<small class="kq-done">✓ bajarildi</small>' : '<button class="kq-do" type="button" data-do="' + pi + ':' + i + '">Bajarildi</button>') +
            '</td><td>' + esc((r.date || '').slice(0, 5)) + '</td><td>' + som(r.amt, r.cur) + '</td></tr>';
        }).join('') + '</table>' + moneyLine(t.byCur, 'Umumiy xarajat: ') +
        (t.op ? '<p class="sec-sub">Amaliyotlar xarajatga kirmaydi</p>' : '') + '</div>';
    }).join('') + '</div>';
    el.innerHTML = h;
  }
  function renderStat() {
    var el = $('repContent'); if (!el) return;
    var inc = {}, out = {}, op = {};
    STORE.log.forEach(function (x) {
      var m = (x.dir === 'op' ? op : x.dir === 'in' ? inc : out), c = x.cur || 'UZS';
      m[c] = (m[c] || 0) + x.amt;
    });
    var h = '<div class="col"><div class="glass"><div class="card-head"><h2>Statistika</h2></div>' +
      '<div class="cat-line"><span class="name">Kirim</span><b>' + CURS.filter(function (c) { return inc[c]; }).map(function (c) { return som(inc[c], c); }).join(' · ') + '</b></div>' +
      '<div class="cat-line"><span class="name">Çiqim</span><b>' + CURS.filter(function (c) { return out[c]; }).map(function (c) { return som(out[c], c); }).join(' · ') + '</b></div>' +
      '<div class="cat-line"><span class="name">Amaliyotlar</span><b>' + CURS.filter(function (c) { return op[c]; }).map(function (c) { return som(op[c], c); }).join(' · ') + '</b></div></div>' + debtCards(false) + '</div>';
    el.innerHTML = h;
  }
  function renderMon() {
    var el = $('monContent'); if (!el) return;
    var h = '<div class="col">' + debtCards(false) + [['in', 'Kirim'], ['out', 'Çiqim']].map(function (d) {
      var rows = STORE.log.filter(function (x) { return x.dir === d[0] || x.dir === 'op'; });
      var sum = {};
      rows.forEach(function (x) { if (x.dir === d[0]) sum[x.cur] = (sum[x.cur] || 0) + x.amt; });
      return '<div class="glass"><div class="sec-title"><h2>' + d[1] + '</h2><span class="sec-sub" style="margin:0">' + CURS.filter(function (c) { return sum[c]; }).map(function (c) { return som(sum[c], c); }).join(' · ') + '</span></div>' +
        (rows.length ? rows.map(function (x) { return '<div class="tx"><div><div class="tx-name">' + esc(x.text) + '</div><div class="tx-meta">' + esc(x.date) + (x.dir === 'op' ? ' · amaliyot, jamiga kirmaydi' : '') + '</div></div><div class="tx-amt ' + (x.dir === 'in' ? 'in' : 'out') + '">' + (x.dir === 'op' ? '⇄ ' : d[0] === 'in' ? '+' : '−') + som(x.amt, x.cur) + '</div></div>'; }).join('')
          : '<p class="sec-sub">Yozuv yo‘q</p>') + '</div>';
    }).join('') + '</div>';
    el.innerHTML = h;
  }
  function renderAll() {
    if (!STORE) return;
    renderAsosiy(); renderWallet(); renderPlans(); renderStat(); renderMon();
    syncEmpty();
  }

  /* ---------- umumiy hodisalar ---------- */
  function initEvents() {
    document.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('#addWalletBtn'))) return openCard('plastic');
      if ((b = e.target.closest('[data-add-card]'))) return openCard(b.getAttribute('data-add-card'));
      if ((b = e.target.closest('#addTxBtn, #planAddBtn'))) return openPlan('reja');
      if ((b = e.target.closest('[data-theme-choice]'))) return setThemeMode(b.getAttribute('data-theme-choice'));
      if ((b = e.target.closest('[data-time-format]'))) return setTimeFormat(b.getAttribute('data-time-format'));
      if ((b = e.target.closest('[data-debt]'))) {
        var c = findCard(b.getAttribute('data-debt'));
        if (c) return openPlan('reja', [{ name: 'Kredit karta qarzi', id: c.id, kind: 'kredit', debt: true, amt: (c.limit || 0) - c.balance, date: c.due || shortDate(todayISO()), cur: c.currency || 'UZS' }]);
      }
      if ((b = e.target.closest('[data-do]'))) {
        var k = b.getAttribute('data-do').split(':'), pl = STORE.plans[+k[0]], r = pl && pl.rows[+k[1]];
        if (!r || r.done) return;
        var run = function (from) {
          if (execute(r, from)) { pClosePop(); persist(); renderAll(); ptoast('Amaliyot bajarildi'); }
        };
        if (r.id && !r.debt) return run();
        pOpenPop(b.parentNode, STORE.cards.filter(function (c) { return c.type === 'plastic' && c.currency === (r.cur || 'UZS'); }).map(function (c) { return [c.name, som(c.balance, r.cur), function () { run(c.id); }]; })
          .concat([['Naqd pul', som(STORE.cash[r.cur || 'UZS'] || 0, r.cur), function () { run('cash'); }]]));
      }
    });
  }
  function cycleTheme() {
    var cur = STORE ? STORE.settings.theme : (document.body.classList.contains('l') ? 'l' : 'd');
    var next = cur === 'd' ? 'l' : cur === 'l' ? 'system' : 'd';
    setThemeMode(next);
  }

  function ensureApp() {
    if (!STORE) load(); else { syncEmpty(); renderAll(); }
    setThemeMode(STORE.settings.theme, true);
    setTimeFormat(STORE.settings.timeFormat, true);
  }

  window.HApp = {
    cycleTheme: cycleTheme,
    ensure: ensureApp,
    setThemeMode: setThemeMode,
    scatterActive: scatterActive,
    syncEmpty: syncEmpty,
    renderAll: renderAll,
    openCard: openCard,
    openPlan: openPlan,
    load: load
  };

  document.addEventListener('DOMContentLoaded', function () {
    SB = window.__hisobchiSb || null;
    initCardModal(); initPlanModal(); initEvents();
    tickClock(); clockTimer = setInterval(tickClock, 1000);
    if (document.hidden) clearInterval(clockTimer);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) clearInterval(clockTimer);
      else { tickClock(); clockTimer = setInterval(tickClock, 1000); refreshCloud(); }
    });
    window.addEventListener('focus', refreshCloud);
    /* sessiya allaqachon ochilgan bo'lsa */
    if (window.__hisobchiUser) cloudSync(window.__hisobchiUser);
    else if (!document.body.classList.contains('locked')) load();
    document.addEventListener('hisobchi:auth', function (e) { cloudSync(e.detail && e.detail.user || null); });
  });
})();
