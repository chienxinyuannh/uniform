(function () {
  'use strict';

  // ===== 儲存 =====
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var K_TOKEN = 'uf_token', K_DATA = 'uf_data';

  var S = {
    token: store.get(K_TOKEN) || '',
    data: parseJSON(store.get(K_DATA)),
    tab: null,
    pq: '', pf: '在職',          // 人員搜尋、篩選
    rq: '',                       // 紀錄搜尋
    ledgerN: 30,
    order: {},                    // 訂購量（行政可改）
    signCache: {}
  };

  var $app = document.getElementById('app');
  var $who = document.getElementById('who');
  var $modal = document.getElementById('modal');
  var $mbody = document.getElementById('modalBody');
  var $viewer = document.getElementById('viewer');

  var ITEM = { PINK: '粉T', TOP: '刷手服上衣', PANTS: '刷手服長褲' };

  // ===== 共用 =====
  function parseJSON(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, err) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast' + (err ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast hidden'; }, err ? 4500 : 2200);
  }
  function busy(on, text) {
    if (on) { clearTimeout(toast._t); document.getElementById('toast').className = 'toast hidden'; }
    document.getElementById('busy').className = on ? 'busy' : 'busy hidden';
    document.getElementById('busyText').textContent = on && text ? text : '';
  }

  function api(action, payload, quiet, text) {
    if (!window.CONFIG || !window.CONFIG.API_URL) { toast('尚未設定系統網址（config.js）', true); return Promise.reject({}); }
    var body = Object.assign({ action: action, token: S.token }, payload || {});
    if (!quiet) busy(true, text);
    return fetch(window.CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: '連線失敗，請確認網路後再試', net: true }; })
      .then(function (res) {
        if (!quiet) busy(false);
        if (!res.ok) {
          if (res.code === 'AUTH') { resetLocal(); toast(res.error, true); return Promise.reject(res); }
          if (!quiet) toast(res.error, true);
          return Promise.reject(res);
        }
        return res.data;
      });
  }

  function setData(d) { S.data = d; store.set(K_DATA, JSON.stringify(d)); }
  function safeRender() {
    var a = document.activeElement;
    if (a && $app.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
    if (!$modal.classList.contains('hidden')) return;
    render();
  }
  function refresh() {
    if (!S.token) return Promise.resolve();
    return api('bootstrap', null, true).then(function (d) { setData(d); safeRender(); }, function () {});
  }

  function ymd(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  var WK = ['日', '一', '二', '三', '四', '五', '六'];
  function md(s) { if (!s) return ''; var d = new Date(ymd(s.slice(0, 10))); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '（' + WK[d.getUTCDay()] + '）'; }
  function fullDate(s) { return s ? s.slice(0, 10).replace(/-/g, '/') : ''; }
  function ym(s) { return s ? s.slice(0, 7).replace('-', '/') : ''; }
  function today() { return S.data ? S.data.today : ''; }

  function openModal(html) { $mbody.innerHTML = html; $modal.className = 'modal'; $mbody.scrollTop = 0; }
  function closeModal() { $modal.className = 'modal hidden'; $mbody.innerHTML = ''; }
  $modal.addEventListener('click', function (e) { if (e.target === $modal) closeModal(); });
  $viewer.addEventListener('click', function () { $viewer.className = 'viewer hidden'; });
  function q(id) { return document.getElementById(id); }
  function all(sel, root) { return Array.prototype.slice.call((root || $app).querySelectorAll(sel)); }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('已複製'); } catch (e) { toast('無法複製，請手動選取', true); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast('已複製'); }, fallback);
    else fallback();
  }

  function role() { return S.data ? S.data.user.role : ''; }
  function staffList() { return S.data ? S.data.staff : []; }
  function staffById(id) { return staffList().filter(function (s) { return s.id === id; })[0]; }
  function owesOf(id) { return S.data.owes.filter(function (o) { return o.staffId === id; }); }
  function dueOf(id) {
    var d = S.data.due.filter(function (x) { return x.staffId === id && x.state !== '下月'; });   // 週年當月才能發
    return d.filter(function (x) { return x.type === '到職'; })[0] || d[0] || null;
  }
  function itemsOf(s) {
    if (s.kind === '刷手服') return s.pantsNone === 'Y' ? [ITEM.TOP] : [ITEM.TOP, ITEM.PANTS];
    return [ITEM.PINK];
  }
  function sizesFor(item) { return S.data.options[item === ITEM.PINK ? '粉T尺寸' : '刷手服尺寸']; }
  function sizeText(s) {
    if (s.kind === '刷手服') return '上衣 ' + (s.topSize || '?') + '／長褲 ' + (s.pantsNone === 'Y' ? '不發' : (s.pantsSize || '?'));
    return '粉T ' + (s.topSize || '?');
  }
  function sizeOf(s, item) { return item === ITEM.PANTS ? s.pantsSize : s.topSize; }
  function stockOf(size) { return Number(S.data.stock[size] || 0); }
  function short(item) { return item === ITEM.TOP ? '上衣' : item === ITEM.PANTS ? '長褲' : '粉T'; }

  // ===== 驗證 =====
  function resetLocal() {
    store.del(K_TOKEN); store.del(K_DATA);
    S.token = ''; S.data = null;
    closeModal();
    renderVerify();
  }

  function renderVerify() {
    $who.innerHTML = '';
    $app.innerHTML =
      '<form class="verify" id="vf">' +
      '<img class="vlogo" src="logo-large.png" alt="芊馨園護理之家">' +
      '<h1>第一次使用，請確認身分</h1>' +
      '<p class="muted small">驗證一次，這支手機或電腦就會記住你，之後打開直接使用。</p>' +
      '<label for="vn">姓名</label><input type="text" id="vn" autocomplete="name" required>' +
      '<label for="vp">手機號碼</label><input type="tel" id="vp" inputmode="numeric" autocomplete="tel" placeholder="09xxxxxxxx" required>' +
      '<button class="btn primary block" type="submit">確認</button>' +
      '<p class="muted small" style="margin-top:14px">只有主任設定的行政人員能使用。輸入正確仍無法通過，請洽主任。</p>' +
      '</form>';
    q('vf').onsubmit = function (e) {
      e.preventDefault();
      api('login', { name: q('vn').value, phone: q('vp').value }, false, '確認中…').then(function (r) {
        S.token = r.token;
        store.set(K_TOKEN, r.token);
        setData(r.data);
        S.tab = null;
        render();
        toast('驗證完成，歡迎 ' + r.data.user.name);
      }, function () {});
    };
  }

  function switchUser() {
    openModal('<h2>換人使用</h2><p>這台裝置會忘記「' + esc(S.data.user.name) + '」，下次要重新驗證身分。</p>' +
      '<div class="foot"><button class="btn" id="cx">取消</button><button class="btn danger" id="ok">確定</button></div>');
    q('cx').onclick = closeModal;
    q('ok').onclick = function () { api('logout', null, true).then(resetLocal, resetLocal); };
  }

  // ===== 主畫面 =====
  function tabsFor() {
    var nDue = S.data.due.length + S.data.owes.length;
    var t = [
      { k: 'home', label: '待辦', n: nDue, alert: S.data.due.some(function (d) { return d.state === '逾期'; }) },
      { k: 'people', label: '人員' },
      { k: 'stock', label: '粉T庫存', n: S.data.forecast.low ? '!' : 0, alert: S.data.forecast.low },
      { k: 'records', label: '紀錄' }
    ];
    if (role() === '主任') t.push({ k: 'settings', label: '設定' });
    return t;
  }

  function render() {
    if (!S.token || !S.data) { renderVerify(); return; }
    var u = S.data.user;
    $who.innerHTML = esc(u.name) + '<span class="role">' + esc(u.role) + '</span>';
    var tabs = tabsFor();
    if (!S.tab || !tabs.some(function (t) { return t.k === S.tab; })) S.tab = 'home';
    var html = '<div class="nav">' + tabs.map(function (t) {
      return '<button data-tab="' + t.k + '" class="' + (S.tab === t.k ? 'on' : '') + '">' + t.label +
        (t.n ? '<span class="n' + (t.alert ? ' alert' : '') + '">' + t.n + '</span>' : '') + '</button>';
    }).join('') + '</div>';
    if (S.tab === 'home') html += viewHome();
    else if (S.tab === 'people') html += viewPeople();
    else if (S.tab === 'stock') html += viewStock();
    else if (S.tab === 'records') html += viewRecords();
    else if (S.tab === 'settings') html += viewSettings();
    html += '<div class="foot-note">' + esc(u.name) + ' 使用中　<button class="link" id="switchUser">換人使用</button></div>';
    $app.innerHTML = html;
    bind();
  }

  function bind() {
    all('[data-tab]').forEach(function (b) {
      b.onclick = function () { S.tab = b.getAttribute('data-tab'); render(); window.scrollTo(0, 0); };
    });
    all('[data-issue]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); openIssue(b.getAttribute('data-issue'), b.getAttribute('data-owe')); };
    });
    all('[data-staff]').forEach(function (c) {
      c.onclick = function () { openPerson(c.getAttribute('data-staff')); };
    });
    all('[data-slip]').forEach(function (c) {
      c.onclick = function (e) { e.stopPropagation(); openSlip(c.getAttribute('data-slip')); };
    });
    all('[data-goto]').forEach(function (b) {
      b.onclick = function () { S.tab = b.getAttribute('data-goto'); render(); window.scrollTo(0, 0); };
    });
    q('switchUser').onclick = switchUser;
    if (S.tab === 'people') bindPeople();
    if (S.tab === 'stock') bindStock();
    if (S.tab === 'records') bindRecords();
    if (S.tab === 'settings') bindSettings();
    if (S.tab === 'home') bindHome();
  }

  // ===== 待辦 =====
  function lowText() {
    return S.data.forecast.sizes.filter(function (r) { return r.low; }).map(function (r) {
      return r.size + ' 現有 ' + r.stock + '，' + S.data.alertMonths + ' 個月內要發 ' + r.needAlert + (r.owe ? '＋欠發 ' + r.owe : '');
    }).join('；');
  }

  function viewHome() {
    var d = S.data, html = '';
    if (d.forecast.low) {
      html += '<div class="alertbox bad"><b>粉T 庫存不夠發 ' + d.alertMonths + ' 個月</b><br>' + esc(lowText()) +
        '<div style="margin-top:8px"><button class="btn sm" data-goto="stock">看建議訂購量</button></div></div>';
    }
    html += '<div class="group">待發（' + d.due.length + '）　<span class="small">到職、逾期、本月與下月到期</span></div>';
    if (!d.due.length) html += '<div class="empty">目前沒有待發的人</div>';
    d.due.forEach(function (x) {
      var s = staffById(x.staffId) || {};
      var what = x.type === '到職' ? '到職 2 套' : x.cycle + ' 年度週年（' + ym(x.due) + '）';
      html += '<div class="card' + (x.state === '逾期' ? ' late' : '') + '" data-staff="' + esc(x.staffId) + '">' +
        '<h3>' + esc(x.name) + ' <span class="tag k-' + esc(x.kind) + '">' + esc(x.kind) + '</span>' +
        '<span class="tag st-' + esc(x.state) + '">' + esc(x.state) + '</span></h3>' +
        '<div class="meta">' + esc(what) + '　' + esc(sizeText(s)) + '</div>' +
        (x.state === '下月' ? '<div class="meta">' + esc(ym(x.due)) + ' 起可以發' + (x.kind === '刷手服' ? '，請先訂貨' : '') + '</div>'
          : '<div class="acts"><button class="btn primary sm" data-issue="' + esc(x.staffId) + '">發放</button></div>') + '</div>';
    });

    var byP = {}, order = [];
    d.owes.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (o) {
      if (!byP[o.staffId]) { byP[o.staffId] = []; order.push(o.staffId); }
      byP[o.staffId].push(o);
    });
    html += '<div class="group">欠發未補（' + order.length + ' 人）</div>';
    if (!order.length) html += '<div class="empty">沒有欠發</div>';
    order.forEach(function (sid) {
      var list = byP[sid];
      var pinkSizes = {};
      list.forEach(function (o) { if (o.item === ITEM.PINK) pinkSizes[o.size] = 1; });
      var stockTxt = Object.keys(pinkSizes).map(function (z) { return '庫存 ' + z + '：' + stockOf(z); }).join('　');
      html += '<div class="card" data-staff="' + esc(sid) + '">' +
        '<h3>' + esc(list[0].name) + ' ' + list.map(function (o) { return '<span class="tag owe">欠 ' + esc(short(o.item)) + ' ' + esc(o.size) + '×' + esc(o.qty) + '</span>'; }).join('') + '</h3>' +
        '<div class="meta">' + esc(list[0].type) + '（' + fullDate(list[0].date) + '）' + (stockTxt ? '　' + esc(stockTxt) : '') + '</div>' +
        '<div class="acts"><button class="btn sm" data-issue="' + esc(sid) + '" data-owe="all">補發</button></div></div>';
    });

    var so = d.scrubOrder;
    html += '<div class="sechead"><div class="group">刷手服訂購清單</div>' +
      (so.people.length ? '<button class="btn sm" id="copyScrub">複製清單</button>' : '') + '</div>';
    if (!so.people.length) html += '<div class="empty">下月前沒有到期的護理人員，也沒有刷手服欠發</div>';
    else {
      html += '<div class="panel"><div class="ptitle">要訂的數量</div><table class="tbl"><tr><th>品項</th><th>尺寸</th><th>件數</th></tr>' +
        so.totals.map(function (t) { return '<tr><td>' + esc(t.item) + '</td><td>' + esc(t.size) + '</td><td>' + t.qty + '</td></tr>'; }).join('') +
        '</table><div class="ptitle" style="margin-top:12px">名單</div><ul class="plain">' +
        so.people.map(function (p) {
          return '<li>' + esc(p.name) + '　<span class="muted">' + esc(p.reason === '欠發' ? '欠發' : ym(p.due) + ' 到期') + '</span>　' +
            p.lines.map(function (l) { return short(l.item) + ' ' + esc(l.size) + '×' + l.qty; }).join('、') + '</li>';
        }).join('') + '</ul></div>';
    }
    return html;
  }

  function bindHome() {
    var c = q('copyScrub');
    if (c) c.onclick = function () {
      var so = S.data.scrubOrder;
      copyText('刷手服訂購（' + fullDate(today()) + '）\n' +
        so.totals.map(function (t) { return t.item + ' ' + t.size + ' × ' + t.qty; }).join('\n') + '\n\n名單：\n' +
        so.people.map(function (p) { return p.name + '：' + p.lines.map(function (l) { return short(l.item) + ' ' + l.size + '×' + l.qty; }).join('、'); }).join('\n'));
    };
  }

  // ===== 人員 =====
  function viewPeople() {
    var kw = S.pq.trim();
    var list = staffList().filter(function (s) {
      if (S.pf === '離職') { if (s.status !== '離職') return false; }
      else {
        if (s.status !== '在職') return false;
        if (S.pf === '粉T' || S.pf === '刷手服') { if (s.kind !== S.pf) return false; }
      }
      return !kw || (s.name + s.id + s.title).indexOf(kw) >= 0;
    }).sort(function (a, b) { return (a.nextDue || '') < (b.nextDue || '') ? -1 : (a.nextDue || '') > (b.nextDue || '') ? 1 : a.name < b.name ? -1 : 1; });
    var html = '<div class="toolbar"><input type="search" id="pq" placeholder="搜尋姓名、工號、職稱" value="' + esc(S.pq) + '">' +
      '<select id="pf">' + ['在職', '粉T', '刷手服', '離職'].map(function (f) {
        return '<option' + (S.pf === f ? ' selected' : '') + ' value="' + f + '">' + (f === '在職' ? '全部在職' : f) + '</option>';
      }).join('') + '</select><button class="btn primary" id="addStaff">＋新增</button></div>';
    html += '<div class="muted small" style="margin:0 2px 8px">' + list.length + ' 人</div>';
    if (!list.length) html += '<div class="empty">沒有符合的人員</div>';
    list.forEach(function (s) {
      var ow = owesOf(s.id).reduce(function (n, o) { return n + Number(o.qty); }, 0);
      html += '<div class="card' + (s.status !== '在職' ? ' off' : '') + '" data-staff="' + esc(s.id) + '">' +
        '<h3>' + esc(s.name) + ' <span class="no">' + esc(s.id) + '</span><span class="tag k-' + esc(s.kind) + '">' + esc(s.kind) + '</span>' +
        (ow ? '<span class="tag owe">欠 ' + ow + ' 件</span>' : '') + (s.status !== '在職' ? '<span class="tag off">離職</span>' : '') + '</h3>' +
        '<div class="meta">' + esc(s.title) + '　' + esc(sizeText(s)) +
        (s.status === '在職' ? '　下次 ' + esc(ym(s.nextDue)) : '　' + fullDate(s.leaveDate) + ' 離職') + '</div></div>';
    });
    return html;
  }

  function bindPeople() {
    var pq = q('pq');
    pq.oninput = function () { S.pq = pq.value; clearTimeout(bindPeople._t); bindPeople._t = setTimeout(function () { render(); var x = q('pq'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    q('pf').onchange = function () { S.pf = q('pf').value; render(); };
    q('addStaff').onclick = function () { openStaffForm(null); };
  }

  function issuesBySlip(staffId) {
    var map = {};
    S.data.issues.forEach(function (i) { if (i.staffId === staffId) (map[i.slipId] = map[i.slipId] || []).push(i); });
    return S.data.slips.filter(function (sl) { return map[sl.id]; }).map(function (sl) { return { slip: sl, lines: map[sl.id] }; });
  }

  function openPerson(id) {
    var s = staffById(id);
    if (!s) return;
    var ow = owesOf(id), hist = issuesBySlip(id);
    var html = '<h2>' + esc(s.name) + ' <span class="tag k-' + esc(s.kind) + '">' + esc(s.kind) + '</span>' +
      (s.status !== '在職' ? '<span class="tag off">離職</span>' : '') + '</h2>' +
      '<dl class="kv"><dt>工號</dt><dd>' + esc(s.id) + '</dd><dt>職稱</dt><dd>' + esc(s.title) + '</dd>' +
      '<dt>到職日</dt><dd>' + fullDate(s.hireDate) + '</dd><dt>發放月</dt><dd>每年 ' + esc(s.month) + ' 月</dd>' +
      '<dt>尺寸</dt><dd>' + esc(sizeText(s)) + '</dd>' +
      (s.status === '在職' ? '<dt>下次發放</dt><dd>' + esc(ym(s.nextDue)) + '（' + esc(s.nextCycle) + ' 年度）' + (s.hireDone !== 'Y' ? '；到職 2 套還沒發' : '') + '</dd>'
        : '<dt>離職日</dt><dd>' + fullDate(s.leaveDate) + '</dd>') +
      (s.note ? '<dt>備註</dt><dd>' + esc(s.note) + '</dd>' : '') + '</dl>';
    if (ow.length) {
      html += '<div class="sec">欠發</div><ul class="plain">' + ow.map(function (o) {
        return '<li>' + esc(o.item) + ' ' + esc(o.size) + '×' + esc(o.qty) + '　<span class="muted">' + esc(o.type) + '，' + fullDate(o.date) + '</span>' +
          '　<button class="link" data-cancel="' + esc(o.id) + '">取消</button></li>';
      }).join('') + '</ul>';
    }
    html += '<div class="foot">' + '<button class="btn" id="pEdit">編輯</button>' +
      (s.status === '在職' ? '<button class="btn primary" id="pIssue">發放</button>' : '') + '</div>';
    html += '<div class="sec">發放紀錄（' + hist.length + '）</div><div class="hist">' +
      (hist.length ? hist.map(function (h) {
        return '<div class="hrow"><div><span class="d">' + fullDate(h.slip.date) + '</span>　' +
          h.lines.map(function (l) { return esc(l.item) + ' ' + esc(l.size) + '×' + esc(l.qty) + '（' + esc(l.type) + '）'; }).join('、') + '</div>' +
          '<button class="link" data-slip="' + esc(h.slip.id) + '">' + (h.slip.hasSign ? '簽名' : '明細') + '</button></div>';
      }).join('') : '<div class="muted small">還沒有紀錄</div>') + '</div>';
    html += '<div class="foot"><button class="btn" id="pClose">關閉</button></div>';
    openModal(html);
    q('pClose').onclick = closeModal;
    q('pEdit').onclick = function () { openStaffForm(id); };
    var pi = q('pIssue');
    if (pi) pi.onclick = function () { openIssue(id); };
    all('[data-slip]', $mbody).forEach(function (b) { b.onclick = function () { openSlip(b.getAttribute('data-slip')); }; });
    all('[data-cancel]', $mbody).forEach(function (b) {
      b.onclick = function () { askCancelOwe(b.getAttribute('data-cancel'), id); };
    });
  }

  function askCancelOwe(oweId, staffId) {
    var o = S.data.owes.filter(function (x) { return x.id === oweId; })[0];
    openModal('<h2>取消欠發</h2><p>' + esc(o.name) + '：' + esc(o.item) + ' ' + esc(o.size) + '×' + esc(o.qty) + '</p>' +
      '<label for="cr">原因<span class="req">*</span></label><input type="text" id="cr" placeholder="例如：已自行購買、到職前已領">' +
      '<div class="foot"><button class="btn" id="cx">返回</button><button class="btn danger" id="ok">取消這筆欠發</button></div>');
    q('cx').onclick = function () { openPerson(staffId); };
    q('ok').onclick = function () {
      api('cancelOwe', { id: oweId, reason: q('cr').value }, false, '處理中…').then(function (r) {
        setData(r); render(); openPerson(staffId); toast('已取消');
      }, function () {});
    };
  }

  var TITLES = ['護理師', '護士', '台籍照服員', '外籍照服員', '中階技術人力', '行政人員', '社工', '總務', '司機', '主任', '行政組長'];
  var SCRUB_TITLES = ['護理師', '護士', '護理長'];

  function openStaffForm(id) {
    var s = id ? staffById(id) : null;
    var f = s ? {
      id: s.id, name: s.name, title: s.title, kind: s.kind, hireDate: s.hireDate, month: s.month,
      topSize: s.topSize, pantsSize: s.pantsSize, pantsNone: s.pantsNone === 'Y', note: s.note, status: s.status, leaveDate: ''
    } : { id: '', name: '', title: '', kind: '粉T', hireDate: today(), month: '', topSize: '', pantsSize: '', pantsNone: false, note: '', status: '在職' };
    var kindTouched = !!s, monthTouched = !!s;

    function draw() {
      var html = '<h2>' + (s ? '編輯 ' + esc(s.name) : '新增人員') + '</h2>' +
        '<div class="grid2">' +
        '<div><label for="fId">工號' + (s ? '' : '<span class="req">*</span>') + '</label>' +
        (s ? '<div class="fixed">' + esc(f.id) + '</div>' : '<input type="text" id="fId" value="' + esc(f.id) + '">') + '</div>' +
        '<div><label for="fName">姓名<span class="req">*</span></label><input type="text" id="fName" value="' + esc(f.name) + '"></div>' +
        '<div><label for="fTitle">職稱<span class="req">*</span></label><input type="text" id="fTitle" list="titles" value="' + esc(f.title) + '">' +
        '<datalist id="titles">' + TITLES.map(function (t) { return '<option value="' + t + '">'; }).join('') + '</datalist></div>' +
        '<div><label for="fHire">到職日<span class="req">*</span></label><input type="date" id="fHire" value="' + esc(f.hireDate) + '"></div>' +
        '</div>' +
        '<label>品項</label><div class="choices">' + ['粉T', '刷手服'].map(function (k) {
          return '<button type="button" class="choice' + (f.kind === k ? ' on' : '') + '" data-kind="' + k + '">' + k +
            '<small>' + (k === '粉T' ? '有庫存，當場發' : '上衣＋長褲，沒有庫存') + '</small></button>';
        }).join('') + '</div>' +
        '<label for="fMonth">發放月</label><select id="fMonth">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) {
          return '<option value="' + m + '"' + (String(f.month) === String(m) ? ' selected' : '') + '>每年 ' + m + ' 月</option>';
        }).join('') + '</select><div class="hint">新進人員預設是到職月份。</div>' +
        sizePicker(f.kind === '刷手服' ? ITEM.TOP : ITEM.PINK, f.topSize, 'top', f.kind === '刷手服' ? '上衣尺寸' : '粉T尺寸');
      if (f.kind === '刷手服') {
        html += '<label class="chk" style="margin-top:14px"><input type="checkbox" id="fNone"' + (f.pantsNone ? ' checked' : '') + '> 長褲不發（自己買）</label>';
        if (!f.pantsNone) html += sizePicker(ITEM.PANTS, f.pantsSize, 'pants', '長褲尺寸');
      }
      html += '<label for="fNote">備註<span class="opt">選填</span></label><input type="text" id="fNote" value="' + esc(f.note) + '">';
      if (!s && f.kind === '刷手服') html += '<div class="alertbox">刷手服沒有庫存：儲存後會自動記「到職欠發」' + (f.pantsNone ? '上衣 2 件' : '上衣、長褲各 2 件') + '，貨到後在「待辦」補發。</div>';
      if (s && s.status === '在職') {
        html += '<div class="askbox bad"><label class="chk"><input type="checkbox" id="fLeave"' + (f.status === '離職' ? ' checked' : '') + '> 設為離職</label>' +
          (f.status === '離職' ? '<label for="fLeaveDate">離職日</label><input type="date" id="fLeaveDate" value="' + esc(f.leaveDate || today()) + '">' +
            '<div class="hint">離職後不再提醒，還沒補的欠發會取消，紀錄保留。</div>' : '') + '</div>';
      }
      if (s && s.status === '離職') {
        html += '<label class="chk" style="margin-top:14px"><input type="checkbox" id="fBack"' + (f.status === '在職' ? ' checked' : '') + '> 復職</label>';
      }
      html += '<div class="foot"><button class="btn" id="fCancel">取消</button><button class="btn primary" id="fSave">儲存</button></div>';
      openModal(html);
      bindForm();
    }

    function sync() {
      var x;
      if ((x = q('fId'))) f.id = x.value;
      f.name = q('fName').value; f.title = q('fTitle').value; f.hireDate = q('fHire').value;
      f.month = q('fMonth').value; f.note = q('fNote').value;
      if ((x = q('fLeaveDate'))) f.leaveDate = x.value;
    }

    function bindForm() {
      q('fTitle').oninput = function () {
        f.title = q('fTitle').value;
        if (!kindTouched) {
          var k = SCRUB_TITLES.indexOf(f.title.trim()) >= 0 ? '刷手服' : '粉T';
          if (k !== f.kind) { sync(); f.kind = k; f.topSize = ''; draw(); var t = q('fTitle'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
        }
      };
      q('fHire').onchange = function () {
        if (!monthTouched && q('fHire').value) { q('fMonth').value = String(Number(q('fHire').value.slice(5, 7))); }
      };
      q('fMonth').onchange = function () { monthTouched = true; };
      if (!monthTouched && !f.month && f.hireDate) q('fMonth').value = String(Number(f.hireDate.slice(5, 7)));
      all('[data-kind]', $mbody).forEach(function (b) {
        b.onclick = function () { sync(); kindTouched = true; var k = b.getAttribute('data-kind'); if (k !== f.kind) { f.kind = k; f.topSize = ''; f.pantsSize = ''; } draw(); };
      });
      all('[data-sz]', $mbody).forEach(function (b) {
        b.onclick = function () { sync(); var w = b.getAttribute('data-w'); f[w === 'pants' ? 'pantsSize' : 'topSize'] = b.getAttribute('data-sz'); draw(); };
      });
      var none = q('fNone');
      if (none) none.onchange = function () { sync(); f.pantsNone = none.checked; draw(); };
      var lv = q('fLeave');
      if (lv) lv.onchange = function () { sync(); f.status = lv.checked ? '離職' : '在職'; draw(); };
      var bk = q('fBack');
      if (bk) bk.onchange = function () { f.status = bk.checked ? '在職' : '離職'; };
      q('fCancel').onclick = function () { if (s) openPerson(s.id); else closeModal(); };
      q('fSave').onclick = function () {
        sync();
        var fields = { name: f.name, title: f.title, kind: f.kind, hireDate: f.hireDate, month: f.month || Number((f.hireDate || '').slice(5, 7)),
          topSize: f.topSize, pantsSize: f.pantsSize, pantsNone: f.pantsNone ? 'Y' : '', note: f.note };
        if (s) {
          if (f.status !== s.status) { fields.status = f.status; fields.leaveDate = f.leaveDate || today(); }
          api('updateStaff', { id: s.id, fields: fields }, false, '儲存中…').then(function (r) {
            setData(r); render(); openPerson(s.id); toast('已更新');
          }, function () {});
        } else {
          fields.id = f.id;
          api('createStaff', { fields: fields }, false, '儲存中…').then(function (r) {
            setData(r); render(); openPerson(r.result.id); toast('已新增 ' + f.name);
          }, function () {});
        }
      };
    }
    draw();
  }

  function sizePicker(item, cur, w, label) {
    return '<label>' + label + '<span class="req">*</span></label><div class="choices sz">' + sizesFor(item).map(function (z) {
      return '<button type="button" class="choice' + (cur === z ? ' on' : '') + '" data-sz="' + esc(z) + '" data-w="' + w + '">' + esc(z) + '</button>';
    }).join('') + '</div>';
  }

  // ===== 發放 =====
  function openIssue(staffId, oweId) {
    var s = staffById(staffId);
    if (!s) return;
    var due = dueOf(staffId);
    var owes = owesOf(staffId);
    var F = { date: today(), due: null, repay: {}, other: null, saveSize: true };
    if (due) {
      F.due = { type: due.type, cycle: due.cycle, lines: {} };
      itemsOf(s).forEach(function (it) {
        var sz = sizeOf(s, it) || '';
        var qty = 2;
        if (it === ITEM.PINK) qty = Math.max(0, Math.min(2, stockOf(sz)));
        F.due.lines[it] = { size: sz, qty: qty };
      });
    }
    owes.forEach(function (o) {
      var on = oweId ? true : !due;
      var qty = Number(o.qty);
      if (o.item === ITEM.PINK) qty = Math.min(qty, stockOf(o.size));
      F.repay[o.id] = { on: on && qty > 0, size: o.size, qty: Math.max(1, qty) };
    });
    if (!due && !owes.length) F.other = { item: itemsOf(s)[0], size: sizeOf(s, itemsOf(s)[0]) || '', qty: 1, note: '' };

    openModal('<h2>發放：' + esc(s.name) + ' <span class="tag k-' + esc(s.kind) + '">' + esc(s.kind) + '</span></h2>' +
      '<div class="muted small">' + esc(s.id) + '　' + esc(s.title) + '</div>' +
      '<div id="issForm"></div>' +
      '<div class="sigwrap" id="sigWrap"><div class="sighead"><label style="margin:0">領取人簽名<span class="req">*</span></label>' +
      '<button class="link" id="sigClear">重簽</button></div>' +
      '<canvas class="sigpad" id="sigPad"></canvas><div class="hint">請 ' + esc(s.name) + ' 本人在框內簽名。</div></div>' +
      '<div class="foot"><button class="btn" id="iCancel">取消</button><button class="btn primary" id="iOk">確認發放</button></div>');
    var pad = makePad(q('sigPad'));
    q('sigClear').onclick = function () { pad.clear(); };
    q('iCancel').onclick = closeModal;

    function lines() {
      var out = [], owe = [];
      if (F.due) itemsOf(s).forEach(function (it) {
        var l = F.due.lines[it];
        if (l.qty > 0) out.push({ item: it, size: l.size, qty: l.qty });
        if (l.qty < 2) owe.push({ item: it, size: l.size, qty: 2 - l.qty });
      });
      owes.forEach(function (o) { var r = F.repay[o.id]; if (r.on) out.push({ item: o.item, size: r.size, qty: r.qty }); });
      if (F.other) out.push({ item: F.other.item, size: F.other.size, qty: F.other.qty });
      return { out: out, owe: owe };
    }

    function stockWarn() {
      var want = {};
      lines().out.forEach(function (l) { if (l.item === ITEM.PINK && l.size) want[l.size] = (want[l.size] || 0) + l.qty; });
      return Object.keys(want).filter(function (z) { return want[z] > stockOf(z); }).map(function (z) {
        return '粉T ' + z + ' 庫存只剩 ' + stockOf(z) + ' 件，這次要發 ' + want[z] + ' 件';
      });
    }

    function qtyPicker(key, cur, max, min) {
      var h = '<div class="choices qty">';
      for (var n = min; n <= max; n++) h += '<button type="button" class="choice' + (cur === n ? ' on' : '') + '" data-q="' + key + '" data-n="' + n + '">' + n + ' 件</button>';
      return h + '</div>';
    }
    function szPicker(key, item, cur) {
      return '<div class="choices sz">' + sizesFor(item).map(function (z) {
        var stockTxt = item === ITEM.PINK ? '<small>' + stockOf(z) + '</small>' : '';
        return '<button type="button" class="choice' + (cur === z ? ' on' : '') + '" data-s="' + key + '" data-z="' + esc(z) + '">' + esc(z) + stockTxt + '</button>';
      }).join('') + '</div>';
    }

    function draw() {
      var h = '<label for="iDate">發放日期</label><input type="date" id="iDate" value="' + esc(F.date) + '" max="' + esc(today()) + '">';
      if (F.due) {
        var d = due;
        h += '<div class="sec">' + (d.type === '到職' ? '到職 2 套' : d.cycle + ' 年度週年 2 套（' + ym(d.due) + ' 到期' + (d.state === '逾期' ? '，已逾期' : '') + '）') + '</div>';
        itemsOf(s).forEach(function (it) {
          var l = F.due.lines[it];
          h += '<div class="itembox"><div class="ih">' + esc(it) + (it === ITEM.PINK ? '<small>尺寸下方數字是庫存</small>' : '<small>沒有庫存，到貨才發</small>') + '</div>' +
            '<div class="lab">尺寸</div>' + szPicker('due:' + it, it, l.size) +
            '<div class="lab">這次發</div>' + qtyPicker('due:' + it, l.qty, 2, 0) +
            (l.qty < 2 ? '<div class="warnline">少發 ' + (2 - l.qty) + ' 件，會記為欠發，之後在「待辦」補發。</div>' : '') + '</div>';
        });
      }
      if (owes.length) {
        h += '<div class="sec">補發欠發</div>';
        owes.forEach(function (o) {
          var r = F.repay[o.id];
          h += '<div class="itembox' + (r.on ? '' : ' off') + '"><label class="chk" style="margin:0"><input type="checkbox" data-ro="' + esc(o.id) + '"' + (r.on ? ' checked' : '') + '> ' +
            esc(o.item) + ' ' + esc(o.size) + '×' + esc(o.qty) + '　<span class="muted small">' + esc(o.type) + '欠發，' + fullDate(o.date) + '</span></label>';
          if (r.on) h += '<div class="lab">尺寸</div>' + szPicker('owe:' + o.id, o.item, r.size) +
            '<div class="lab">這次補</div>' + qtyPicker('owe:' + o.id, r.qty, Number(o.qty), 1) +
            (r.qty < Number(o.qty) ? '<div class="warnline">還會剩 ' + (Number(o.qty) - r.qty) + ' 件欠發。</div>' : '');
          h += '</div>';
        });
      }
      if (F.other) {
        h += '<div class="sec">其他發放</div><div class="itembox">';
        var its = itemsOf(s);
        if (its.length > 1) h += '<div class="choices">' + its.map(function (it) {
          return '<button type="button" class="choice' + (F.other.item === it ? ' on' : '') + '" data-oi="' + esc(it) + '">' + esc(it) + '</button>';
        }).join('') + '</div>';
        else h += '<div class="ih">' + esc(its[0]) + '</div>';
        h += '<div class="lab">尺寸</div>' + szPicker('oth', F.other.item, F.other.size) +
          '<div class="lab">件數</div>' + qtyPicker('oth', F.other.qty, 4, 1) +
          '<div class="lab">原因<span class="req">*</span></div><input type="text" id="oNote" placeholder="例如：換尺寸、弄破加發" value="' + esc(F.other.note) + '">' +
          '<div style="margin-top:6px"><button class="link" id="oDel">不要其他發放</button></div></div>';
      } else {
        h += '<div style="margin-top:12px"><button class="link" id="oAdd">＋其他發放（換尺寸、加發）</button></div>';
      }
      h += '<label class="chk" style="margin-top:14px"><input type="checkbox" id="iSave"' + (F.saveSize ? ' checked' : '') + '> 把這次的尺寸存成 ' + esc(s.name) + ' 的尺寸</label>';
      var L = lines(), warn = stockWarn();
      h += '<div class="sumbox">' + (L.out.length ? '這次發出：<b>' + L.out.map(function (l) { return short(l.item) + ' ' + esc(l.size || '?') + '×' + l.qty; }).join('、') + '</b>' : '這次沒有發出任何東西') +
        (L.owe.length ? '<div class="owe">記欠發：' + L.owe.map(function (l) { return short(l.item) + ' ' + esc(l.size || '?') + '×' + l.qty; }).join('、') + '</div>' : '') + '</div>';
      if (warn.length) h += '<div class="alertbox bad">' + warn.map(esc).join('<br>') + '</div>';
      q('issForm').innerHTML = h;
      q('sigWrap').style.display = L.out.length ? '' : 'none';
      if (L.out.length) pad.fit();
      q('iOk').textContent = L.out.length ? '確認發放' : '記為欠發';
      bindDraw();
    }

    function bindDraw() {
      q('iDate').onchange = function () { F.date = q('iDate').value; };
      all('[data-q]', $mbody).forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute('data-q'), n = Number(b.getAttribute('data-n'));
          if (k.indexOf('due:') === 0) F.due.lines[k.slice(4)].qty = n;
          else if (k.indexOf('owe:') === 0) F.repay[k.slice(4)].qty = n;
          else F.other.qty = n;
          draw();
        };
      });
      all('[data-s]', $mbody).forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute('data-s'), z = b.getAttribute('data-z');
          if (k.indexOf('due:') === 0) F.due.lines[k.slice(4)].size = z;
          else if (k.indexOf('owe:') === 0) F.repay[k.slice(4)].size = z;
          else F.other.size = z;
          draw();
        };
      });
      all('[data-ro]', $mbody).forEach(function (c) {
        c.onchange = function () { F.repay[c.getAttribute('data-ro')].on = c.checked; draw(); };
      });
      all('[data-oi]', $mbody).forEach(function (b) {
        b.onclick = function () { var it = b.getAttribute('data-oi'); F.other.item = it; F.other.size = sizeOf(s, it) || ''; draw(); };
      });
      var on = q('oNote');
      if (on) on.oninput = function () { F.other.note = on.value; };
      var oa = q('oAdd');
      if (oa) oa.onclick = function () { var it = itemsOf(s)[0]; F.other = { item: it, size: sizeOf(s, it) || '', qty: 1, note: '' }; draw(); };
      var od = q('oDel');
      if (od) od.onclick = function () { F.other = null; draw(); };
      q('iSave').onchange = function () { F.saveSize = q('iSave').checked; };
    }

    q('iOk').onclick = function () {
      var L = lines();
      if (!L.out.length && !L.owe.length) { toast('沒有要發放的東西', true); return; }
      var miss = L.out.concat(L.owe).filter(function (l) { return !l.size; });
      if (miss.length) { toast('請選 ' + miss[0].item + ' 的尺寸', true); return; }
      if (stockWarn().length) { toast('庫存不夠，請改件數或尺寸', true); return; }
      if (F.other && !F.other.note.trim()) { toast('其他發放請寫原因', true); return; }
      if (L.out.length && pad.isEmpty()) { toast('請領取人簽名', true); return; }
      var payload = { staffId: s.id, date: F.date, saveSize: F.saveSize };
      if (F.due) payload.due = { type: F.due.type, cycle: F.due.cycle, lines: itemsOf(s).map(function (it) { return { item: it, size: F.due.lines[it].size, qty: F.due.lines[it].qty }; }) };
      payload.repay = owes.filter(function (o) { return F.repay[o.id].on; }).map(function (o) { return { oweId: o.id, size: F.repay[o.id].size, qty: F.repay[o.id].qty }; });
      if (F.other) payload.other = { lines: [{ item: F.other.item, size: F.other.size, qty: F.other.qty }], note: F.other.note };
      if (L.out.length) payload.sign = pad.toDataURL();
      api('issue', payload, false, '儲存中…').then(function (r) {
        setData(r); closeModal(); render();
        toast(r.result.slipId ? '已發放（' + r.result.slipId + '）' : '已記欠發');
      }, function () {});
    };
    draw();
  }

  // 簽名板
  function makePad(cv) {
    var ctx = null, drawing = false, dirty = false, w = 0;
    function fit() {
      var r = cv.getBoundingClientRect();
      if (!r.width || r.width === w) return;
      w = r.width;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1f2f3a';
      dirty = false; cv.classList.remove('signed');
    }
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    cv.addEventListener('pointerdown', function (e) {
      fit(); e.preventDefault(); drawing = true;
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      var p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke();
    });
    cv.addEventListener('pointermove', function (e) {
      if (!drawing) return;
      e.preventDefault();
      var p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (!dirty) { dirty = true; cv.classList.add('signed'); }
    });
    function up() { drawing = false; }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);
    return {
      fit: function () { setTimeout(fit, 0); },
      clear: function () { w = 0; fit(); },
      isEmpty: function () { return !dirty; },
      toDataURL: function () {
        // 縮到寬 600 以內、白底，檔案小一點
        var scale = Math.min(1, 600 / cv.width);
        var c2 = document.createElement('canvas');
        c2.width = Math.round(cv.width * scale); c2.height = Math.round(cv.height * scale);
        var x = c2.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c2.width, c2.height);
        x.drawImage(cv, 0, 0, c2.width, c2.height);
        return c2.toDataURL('image/png');
      }
    };
  }

  // ===== 簽收單 =====
  function openSlip(id) {
    var sl = S.data.slips.filter(function (x) { return x.id === id; })[0];
    if (!sl) return;
    var lines = S.data.issues.filter(function (i) { return i.slipId === id; });
    openModal('<h2>' + esc(sl.id) + '　' + esc(sl.name) + '</h2>' +
      '<dl class="kv"><dt>日期</dt><dd>' + fullDate(sl.date) + '</dd><dt>工號</dt><dd>' + esc(sl.staffId || '（已離職）') + '</dd>' +
      '<dt>發放人</dt><dd>' + esc(sl.by || '－') + '</dd><dt>來源</dt><dd>' + esc(sl.source) + '</dd></dl>' +
      '<div class="sec">明細</div><ul class="plain">' + lines.map(function (l) {
        return '<li>' + esc(l.item) + ' ' + esc(l.size) + '×' + esc(l.qty) + '　<span class="muted">' + esc(l.type) + (l.cycle ? ' ' + esc(l.cycle) + ' 年度' : '') + (l.note && l.note !== '舊資料匯入' ? '，' + esc(l.note) : '') + '</span></li>';
      }).join('') + '</ul>' +
      '<div class="sec">領取人簽名</div><div id="signBox">' + (sl.hasSign ? '<div class="muted small">載入中…</div>' : '<div class="muted small">舊資料匯入，沒有簽名</div>') + '</div>' +
      '<div class="foot">' + (sl.staffId && staffById(sl.staffId) ? '<button class="btn" id="sPerson">看這個人</button>' : '') + '<button class="btn" id="sClose">關閉</button></div>');
    q('sClose').onclick = closeModal;
    var sp = q('sPerson');
    if (sp) sp.onclick = function () { openPerson(sl.staffId); };
    if (sl.hasSign) {
      var show = function (u) { var b = q('signBox'); if (b) b.innerHTML = '<img class="sigimg" src="' + u + '" alt="簽名">'; };
      if (S.signCache[id]) show(S.signCache[id]);
      else api('getSign', { slipId: id }, true).then(function (r) { S.signCache[id] = r.dataUrl; show(r.dataUrl); }, function (e) {
        var b = q('signBox'); if (b) b.innerHTML = '<div class="muted small">' + esc(e.error || '載入失敗') + '</div>';
      });
    }
  }

  // ===== 粉T 庫存 =====
  function viewStock() {
    var d = S.data, fc = d.forecast;
    var rows = fc.sizes.filter(function (r) { return r.stock || r.needYear || r.owe || r.needAlert; });
    var html = '';
    if (fc.low) html += '<div class="alertbox bad"><b>庫存不夠發 ' + d.alertMonths + ' 個月</b><br>' + esc(lowText()) + '</div>';
    html += '<div class="tiles" style="margin-top:10px">' + rows.map(function (r) {
      return '<div class="tile' + (r.low ? ' low' : '') + '"><div class="tl">' + esc(r.size) + '</div><div class="tv">' + r.stock + '</div>' +
        '<div class="ts">' + d.alertMonths + ' 個月內要發 ' + r.needAlert + (r.owe ? '，欠發 ' + r.owe : '') + '</div></div>';
    }).join('') + '</div>';
    html += '<div class="toolbar"><button class="btn primary" id="sIn">進貨</button><button class="btn" id="sCount">盤點</button></div>';

    html += '<div class="panel"><div class="sechead" style="margin:0 0 8px"><div class="ptitle" style="margin:0">建議訂購量（未來 ' + d.forecastMonths + ' 個月）</div>' +
      '<button class="btn sm" id="copyOrder">複製訂購清單</button></div>' +
      '<table class="tbl"><tr><th>尺寸</th><th>要發</th><th>欠發</th><th>現有</th><th>建議</th><th>訂購量</th></tr>';
    var tot = { y: 0, o: 0, s: 0, g: 0, q: 0 };
    rows.forEach(function (r) {
      var oq = S.order[r.size] !== undefined ? S.order[r.size] : r.suggest;
      tot.y += r.needYear; tot.o += r.owe; tot.s += r.stock; tot.g += r.suggest; tot.q += Number(oq) || 0;
      html += '<tr><td>' + esc(r.size) + '</td><td>' + r.needYear + '</td><td>' + r.owe + '</td><td>' + r.stock + '</td><td>' + r.suggest + '</td>' +
        '<td><input type="number" min="0" inputmode="numeric" data-ord="' + esc(r.size) + '" value="' + esc(oq) + '"></td></tr>';
    });
    html += '<tr class="tot"><td>合計</td><td>' + tot.y + '</td><td>' + tot.o + '</td><td>' + tot.s + '</td><td>' + tot.g + '</td><td id="ordTot">' + tot.q + '</td></tr></table>' +
      '<div class="hint">建議 ＝ 未來 ' + d.forecastMonths + ' 個月要發 ＋ 欠發 － 現有，不含新進人員。訂購量可以直接改，改完按「複製訂購清單」。</div></div>';

    var lg = d.ledger.slice(0, S.ledgerN);
    html += '<div class="panel"><div class="ptitle">庫存異動</div><table class="tbl ledger"><tr><th class="l">日期</th><th class="l">異動</th><th>尺寸</th><th>數量</th><th>結存</th><th class="l">說明</th></tr>' +
      lg.map(function (r) {
        var n = Number(r.qty);
        return '<tr><td class="l">' + fullDate(r.date).slice(2) + '</td><td class="l">' + esc(r.kind) + '</td><td>' + esc(r.size) + '</td><td>' + (n > 0 ? '+' : '') + n + '</td><td>' + r.balance + '</td>' +
          '<td class="l small">' + esc([r.ref, r.kind === '盤點' ? '實點 ' + r.count : '', r.note === '舊資料匯入' ? '' : r.note, r.by].filter(Boolean).join('　')) + '</td></tr>';
      }).join('') + '</table>' +
      (d.ledger.length > S.ledgerN ? '<div class="more"><button class="btn sm" id="moreLedger">顯示更多</button></div>' : '') + '</div>';
    return html;
  }

  function bindStock() {
    q('sIn').onclick = function () { openStockForm('in'); };
    q('sCount').onclick = function () { openStockForm('count'); };
    var ml = q('moreLedger');
    if (ml) ml.onclick = function () { S.ledgerN += 50; render(); };
    all('[data-ord]').forEach(function (inp) {
      inp.oninput = function () {
        S.order[inp.getAttribute('data-ord')] = inp.value;
        q('ordTot').textContent = all('[data-ord]').reduce(function (n, x) { return n + (Number(x.value) || 0); }, 0);
      };
    });
    q('copyOrder').onclick = function () {
      var lines = all('[data-ord]').map(function (x) { return { size: x.getAttribute('data-ord'), n: Number(x.value) || 0 }; }).filter(function (l) { return l.n > 0; });
      if (!lines.length) { toast('訂購量都是 0', true); return; }
      copyText('粉色圓領T 訂購（' + fullDate(today()) + '）\n' + lines.map(function (l) { return l.size + ' × ' + l.n; }).join('\n') +
        '\n合計 ' + lines.reduce(function (n, l) { return n + l.n; }, 0) + ' 件');
    };
  }

  function openStockForm(mode) {
    var sizes = S.data.options['粉T尺寸'];
    var title = mode === 'in' ? '粉T 進貨' : '粉T 盤點';
    openModal('<h2>' + title + '</h2>' +
      '<label for="kDate">日期</label><input type="date" id="kDate" value="' + esc(today()) + '" max="' + esc(today()) + '">' +
      '<div class="numgrid"><div class="h">尺寸</div><div class="h">目前帳上</div><div class="h">' + (mode === 'in' ? '進貨件數' : '實際點到') + '</div>' +
      sizes.map(function (z) {
        return '<div><b>' + esc(z) + '</b></div><div>' + stockOf(z) + '</div><div><input type="number" min="0" inputmode="numeric" data-k="' + esc(z) + '"></div>';
      }).join('') + '</div>' +
      '<div class="hint">' + (mode === 'in' ? '沒進的尺寸留空白。' : '有點的尺寸才填，留空白的不變。系統會記下和帳上的差異。') + '</div>' +
      '<label for="kNote">備註<span class="opt">選填</span></label><input type="text" id="kNote" placeholder="' + (mode === 'in' ? '例如：廠商、單據號碼' : '') + '">' +
      '<div class="foot"><button class="btn" id="kCancel">取消</button><button class="btn primary" id="kOk">儲存</button></div>');
    q('kCancel').onclick = closeModal;
    q('kOk').onclick = function () {
      var items = all('[data-k]', $mbody).map(function (x) {
        var o = { size: x.getAttribute('data-k') };
        o[mode === 'in' ? 'qty' : 'count'] = x.value;
        return o;
      }).filter(function (o) { return (o.qty || o.count || '') !== ''; });
      if (!items.length) { toast('請填數量', true); return; }
      api(mode === 'in' ? 'stockIn' : 'stockCount', { date: q('kDate').value, items: items, note: q('kNote').value }, false, '儲存中…').then(function (r) {
        setData(r); closeModal(); S.order = {}; render(); toast(title + '已儲存');
      }, function () {});
    };
  }

  // ===== 紀錄 =====
  function viewRecords() {
    var kw = S.rq.trim();
    var list = S.data.slips.filter(function (sl) { return !kw || (sl.name + sl.id + sl.summary + sl.by).indexOf(kw) >= 0; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
    var html = '<div class="toolbar"><input type="search" id="rq" placeholder="搜尋姓名、單號、尺寸" value="' + esc(S.rq) + '"></div>' +
      '<div class="muted small" style="margin:0 2px 8px">簽收單 ' + list.length + ' 張</div>';
    list.slice(0, 200).forEach(function (sl) {
      html += '<div class="card" data-slip="' + esc(sl.id) + '"><h3>' + esc(sl.name) + ' <span class="no">' + esc(sl.id) + '</span>' +
        (sl.hasSign ? '' : '<span class="tag off">' + esc(sl.source) + '</span>') + '</h3>' +
        '<div class="meta">' + fullDate(sl.date) + '　' + esc(sl.summary) + (sl.by ? '　發放：' + esc(sl.by) : '') + '</div></div>';
    });
    if (list.length > 200) html += '<div class="muted small center">只列最近 200 張，請用搜尋找更早的</div>';
    return html;
  }
  function bindRecords() {
    var rq = q('rq');
    rq.oninput = function () { S.rq = rq.value; clearTimeout(bindRecords._t); bindRecords._t = setTimeout(function () { render(); var x = q('rq'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
  }

  // ===== 設定（主任） =====
  var OPT_CATS = ['粉T尺寸', '刷手服尺寸'];
  function viewSettings() {
    var users = S.data.users || [];
    var html = '<div class="panel"><div class="sechead" style="margin:0 0 8px"><div class="ptitle" style="margin:0">可以使用的人</div><button class="btn sm primary" id="uAdd">＋新增</button></div>' +
      '<table class="tbl users"><tr><th>姓名</th><th>手機</th><th>角色</th></tr>' + users.map(function (u) {
        return '<tr data-uid="' + esc(u.id) + '" class="' + (u.active ? '' : 'off') + '"><td>' + esc(u.name) + '</td><td>' + esc(u.phone) + '</td><td>' + esc(u.role) + (u.active ? '' : '（停用）') + '</td></tr>';
      }).join('') + '</table><div class="hint">行政：發放、進貨、盤點、人員維護。主任：另外可以管理帳號與尺寸選項。員工不用帳號，領取時簽名即可。</div></div>';
    OPT_CATS.forEach(function (cat) { html += optEditor(cat); });
    return html;
  }

  function optEditor(cat) {
    var vals = S.optDraft && S.optDraft[cat] ? S.optDraft[cat] : S.data.options[cat].slice();
    return '<div class="panel" data-cat="' + esc(cat) + '"><div class="ptitle">' + esc(cat) + '</div>' +
      vals.map(function (v, i) {
        return '<div class="optrow"><input type="text" data-i="' + i + '" value="' + esc(v) + '">' +
          '<button class="btn sm" data-up="' + i + '"' + (i ? '' : ' disabled') + '>↑</button><button class="btn sm danger" data-del="' + i + '">✕</button></div>';
      }).join('') +
      '<div class="toolbar" style="margin-top:8px"><button class="btn sm" data-add="1">＋加一個</button><button class="btn sm primary" data-save="1">儲存</button></div></div>';
  }

  function bindSettings() {
    q('uAdd').onclick = function () { openUser(null); };
    all('tr[data-uid]').forEach(function (tr) { tr.onclick = function () { openUser(tr.getAttribute('data-uid')); }; });
    all('[data-cat]').forEach(function (box) {
      var cat = box.getAttribute('data-cat');
      S.optDraft = S.optDraft || {};
      var read = function () { return all('input[data-i]', box).map(function (x) { return x.value; }); };
      var redraw = function (vals) { S.optDraft[cat] = vals; render(); };
      all('[data-up]', box).forEach(function (b) { b.onclick = function () { var v = read(), i = +b.getAttribute('data-up'); var t = v[i - 1]; v[i - 1] = v[i]; v[i] = t; redraw(v); }; });
      all('[data-del]', box).forEach(function (b) { b.onclick = function () { var v = read(); v.splice(+b.getAttribute('data-del'), 1); redraw(v); }; });
      box.querySelector('[data-add]').onclick = function () { var v = read(); v.push(''); redraw(v); };
      box.querySelector('[data-save]').onclick = function () {
        api('saveOptions', { category: cat, values: read() }, false, '儲存中…').then(function (r) {
          delete S.optDraft[cat]; setData(r); render(); toast(cat + '已儲存');
        }, function () {});
      };
    });
  }

  function openUser(id) {
    var u = id ? (S.data.users || []).filter(function (x) { return x.id === id; })[0] : null;
    var f = u ? { name: u.name, phone: u.phone, role: u.role, active: u.active } : { name: '', phone: '', role: '行政', active: true };
    var self = u && u.id === S.data.user.id;
    function draw() {
      openModal('<h2>' + (u ? '編輯帳號' : '新增帳號') + '</h2>' +
        '<label for="uName">姓名</label><input type="text" id="uName" value="' + esc(f.name) + '">' +
        '<label for="uPhone">手機</label><input type="tel" id="uPhone" inputmode="numeric" placeholder="09xxxxxxxx" value="' + esc(f.phone) + '">' +
        '<label>角色</label><div class="choices">' + ['行政', '主任'].map(function (r) {
          return '<button type="button" class="choice' + (f.role === r ? ' on' : '') + '" data-role="' + r + '"' + (self ? ' disabled' : '') + '>' + r + '</button>';
        }).join('') + '</div>' +
        (u ? '<label class="chk" style="margin-top:14px"><input type="checkbox" id="uActive"' + (f.active ? ' checked' : '') + (self ? ' disabled' : '') + '> 啟用（取消勾選就是停用）</label>' : '') +
        '<div class="foot">' + (u ? '<button class="btn danger" id="uReset">重設驗證</button>' : '') +
        '<button class="btn" id="uCancel">取消</button><button class="btn primary" id="uSave">儲存</button></div>');
      q('uName').oninput = function (e) { f.name = e.target.value; };
      q('uPhone').oninput = function (e) { f.phone = e.target.value; };
      var act = q('uActive');
      if (act) act.onchange = function () { f.active = act.checked; };
      all('[data-role]', $mbody).forEach(function (b) { b.onclick = function () { f.role = b.getAttribute('data-role'); draw(); }; });
      q('uCancel').onclick = closeModal;
      q('uSave').onclick = function () {
        var p = { name: f.name.trim(), phone: f.phone, role: f.role };
        if (u) { p.id = u.id; p.active = f.active; }
        api(u ? 'updateUser' : 'createUser', p, false, '儲存中…').then(function (r) { setData(r); closeModal(); render(); toast('已儲存'); }, function () {});
      };
      var rs = q('uReset');
      if (rs) rs.onclick = function () {
        api('resetLogin', { id: u.id }, false).then(function (r) { setData(r); closeModal(); render(); toast(f.name + ' 的裝置都要重新驗證'); }, function () {});
      };
    }
    draw();
  }

  // ===== 啟動 =====
  render();
  refresh();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refresh(); });
  setInterval(function () { if (document.visibilityState === 'visible') refresh(); }, 60000);
})();
