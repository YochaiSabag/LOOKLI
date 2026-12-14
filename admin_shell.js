/* LOOKLI Admin shell: ניווט אחיד לכל עמודי האדמין.
   מקור אמת יחיד לרשימת העמודים. להוספת עמוד חדש: להוסיף שורה ב-GROUPS (ושם הדף ב-route).
   במחשב: סרגל עליון עם תפריטים לפי קבוצות. בטלפון: סרגל כותרת קטן + סרגל לשוניות תחתון + תפריט עולה. */
(function () {
  'use strict';
  if (window.__ashLoaded) return;
  window.__ashLoaded = true;

  var ICONS = {
    analytics: '<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/>',
    searches: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    whatsapp: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.2A8 8 0 1 1 21 12z"/>',
    newsletter: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    sponsored: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    ads: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    pricing: '<path d="M20 12l-8 8-9-9V3h8l9 9z"/><circle cx="7.5" cy="7.5" r="1"/>',
    tagger: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 17l9 4 9-4"/>',
    imgreview: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    imgscan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/>',
    config: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    tasks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    site: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    chev: '<path d="m6 9 6 6 6-6"/>'
  };

  // label = שם מלא (תפריטים), short = שם קצר (סרגל תחתון/כותרת)
  var GROUPS = [
    { id: 'overview', label: 'סקירה', items: [
      { href: '/admin/analytics', icon: 'analytics', label: 'אנליטיקס' },
      { href: '/admin/searches', icon: 'searches', label: 'חיפושים' }
    ] },
    { id: 'marketing', label: 'שיווק', items: [
      { href: '/admin/whatsapp', icon: 'whatsapp', label: 'תוכן לוואטסאפ', short: 'וואטסאפ' },
      { href: '/admin/newsletter', icon: 'newsletter', label: 'ניוזלטר ורשימת תפוצה', short: 'ניוזלטר' },
      { href: '/admin/sponsored', icon: 'sponsored', label: 'מודעות ממומנות', short: 'ממומן' },
      { href: '/admin/ads', icon: 'ads', label: 'ניהול פרסום', short: 'מודעות' },
      { href: '/admin/pricing', icon: 'pricing', label: 'תמחור פרסום', short: 'תמחור' }
    ] },
    { id: 'catalog', label: 'קטלוג', items: [
      { href: '/admin/tagger', icon: 'tagger', label: 'טאגר מוצרים', short: 'טאגר' },
      { href: '/admin/image-review', icon: 'imgreview', label: 'בדיקת תמונות (ידני)', short: 'תמונות' },
      { href: '/admin/image-scan', icon: 'imgscan', label: 'סריקת תמונות אוטומטית', short: 'סריקה' }
    ] },
    { id: 'system', label: 'מערכת', items: [
      { href: '/admin/config', icon: 'config', label: 'הגדרות (צבעים, קטגוריות)', short: 'הגדרות' },
      { href: '/admin/tasks', icon: 'tasks', label: 'משימות' }
    ] }
  ];
  var LINKS = [
    { href: '/', icon: 'site', label: 'האתר הראשי', blank: true },
    { href: '/advertise', icon: 'site', label: 'עמוד פרסום ציבורי', blank: true },
    { href: '/advertise-pricing', icon: 'site', label: 'עמוד מחירים (לשליחה למפרסמים)', blank: true }
  ];
  // לשוניות הסרגל התחתון בטלפון (הוספה/החלפה כאן בלבד)
  var BOTTOM = ['/admin/analytics', '/admin/searches', '/admin/whatsapp', '/admin/tasks'];

  function svg(name, cls) {
    return '<svg class="' + (cls || 'ash-ic') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var path = location.pathname.replace(/\/+$/, '') || '/';
  var ALL = [];
  GROUPS.forEach(function (g) { g.items.forEach(function (it) { it.group = g.id; ALL.push(it); }); });
  var current = ALL.filter(function (it) { return it.href === path; })[0] || null;
  var curTitle = current ? (current.short || current.label) : 'ניהול';

  var css = '' +
    ':root{--ash-h:56px;--ash-bot:0px;--ash-bg:#10101a;--ash-bg2:#1a1a28;--ash-line:#2a2a3c;--ash-text:#f1f0ff;--ash-mut:#9aa0b4;--ash-acc:#c084fc;--ash-acc2:#818cf8}' +
    '#admin-shell{display:block;height:calc(var(--ash-h) + 14px)}' +
    '.ash-bar{position:fixed;top:0;right:0;left:0;height:var(--ash-h);z-index:80;background:var(--ash-bg);border-bottom:1px solid var(--ash-line);display:flex;align-items:center;gap:6px;padding:0 20px;font-family:Heebo,"Segoe UI",Arial,sans-serif;direction:rtl;color:var(--ash-text);box-sizing:border-box}' +
    '.ash-bar *{box-sizing:border-box}' +
    '.ash-logo{font-weight:900;font-size:19px;letter-spacing:.5px;text-decoration:none;background:linear-gradient(135deg,var(--ash-acc),var(--ash-acc2));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;margin-left:14px}' +
    '.ash-nav{display:flex;align-items:center;gap:2px;flex:1;min-width:0}' +
    '.ash-grp{position:relative}' +
    '.ash-gbtn{display:flex;align-items:center;gap:6px;background:none;border:0;color:var(--ash-mut);font:600 14px/1 Heebo,"Segoe UI",Arial,sans-serif;padding:10px 12px;border-radius:9px;cursor:pointer}' +
    '.ash-gbtn:hover,.ash-grp.open .ash-gbtn{background:var(--ash-bg2);color:var(--ash-text)}' +
    '.ash-grp.on .ash-gbtn{color:var(--ash-text);box-shadow:inset 0 -2px 0 var(--ash-acc)}' +
    '.ash-gbtn .ash-ic{width:14px;height:14px;transition:transform .15s}' +
    '.ash-grp.open .ash-gbtn .ash-ic{transform:rotate(180deg)}' +
    '.ash-menu{display:none;position:absolute;top:calc(100% + 6px);right:0;min-width:240px;background:var(--ash-bg2);border:1px solid var(--ash-line);border-radius:12px;padding:6px;box-shadow:0 12px 32px rgba(0,0,0,.45)}' +
    '.ash-grp.open .ash-menu{display:block}' +
    '.ash-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;color:var(--ash-text);text-decoration:none;font:500 14px/1.2 Heebo,"Segoe UI",Arial,sans-serif;white-space:nowrap}' +
    '.ash-item:hover{background:rgba(192,132,252,.12)}' +
    '.ash-item.on{background:rgba(192,132,252,.18);color:#fff;font-weight:700}' +
    '.ash-item .ash-ic{width:18px;height:18px;color:var(--ash-acc);flex:none}' +
    '.ash-end{margin-right:auto;display:flex;align-items:center;gap:4px}' +
    '.ash-site{display:flex;align-items:center;gap:6px;color:var(--ash-mut);text-decoration:none;font:600 13px/1 Heebo,"Segoe UI",Arial,sans-serif;padding:9px 12px;border-radius:9px}' +
    '.ash-site:hover{background:var(--ash-bg2);color:var(--ash-text)}' +
    '.ash-site .ash-ic{width:16px;height:16px}' +
    '.ash-ttl,.ash-tabs,.ash-sheet,.ash-back{display:none}' +
    '.ash-bar a:focus-visible,.ash-bar button:focus-visible,.ash-tabs a:focus-visible,.ash-tabs button:focus-visible,.ash-sheet a:focus-visible,.ash-sheet button:focus-visible{outline:2px solid var(--ash-acc);outline-offset:2px}' +
    /* ===== מובייל ===== */
    '@media (max-width:820px){' +
      ':root{--ash-h:52px;--ash-bot:64px}' +
      '.ash-bar{padding:0 14px;gap:10px}' +
      '.ash-nav{display:none}' +
      '.ash-logo{margin-left:0;font-size:17px}' +
      '.ash-ttl{display:block;flex:1;min-width:0;font:700 16px/1.2 Heebo,"Segoe UI",Arial,sans-serif;color:var(--ash-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ash-end{margin-right:0}' +
      '.ash-site{padding:10px;min-width:44px;min-height:44px;justify-content:center}' +
      '.ash-site span{display:none}' +
      '.ash-site .ash-ic{width:20px;height:20px}' +
      '.ash-tabs{display:flex;position:fixed;bottom:0;right:0;left:0;height:calc(var(--ash-bot) + env(safe-area-inset-bottom));padding-bottom:env(safe-area-inset-bottom);z-index:80;background:var(--ash-bg);border-top:1px solid var(--ash-line);direction:rtl;font-family:Heebo,"Segoe UI",Arial,sans-serif}' +
      '.ash-tab{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;background:none;border:0;color:var(--ash-mut);text-decoration:none;font:600 11px/1 Heebo,"Segoe UI",Arial,sans-serif;cursor:pointer;padding:6px 2px;-webkit-tap-highlight-color:transparent}' +
      '.ash-tab .ash-ic{width:23px;height:23px}' +
      '.ash-tab.on{color:var(--ash-acc)}' +
      '.ash-tab.on .ash-ic{stroke-width:2.2}' +
      '.ash-sheet{display:block;position:fixed;inset:0;z-index:1000;visibility:hidden;pointer-events:none}' +
      '.ash-sheet.open{visibility:visible;pointer-events:auto}' +
      '.ash-back{display:block;position:absolute;inset:0;background:rgba(0,0,0,.6);opacity:0;transition:opacity .2s}' +
      '.ash-sheet.open .ash-back{opacity:1}' +
      '.ash-panel{position:absolute;bottom:0;right:0;left:0;max-height:88vh;max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;background:var(--ash-bg2);border-radius:20px 20px 0 0;border-top:1px solid var(--ash-line);padding:8px 14px calc(18px + env(safe-area-inset-bottom));transform:translateY(100%);transition:transform .22s ease;direction:rtl;font-family:Heebo,"Segoe UI",Arial,sans-serif;color:var(--ash-text)}' +
      '.ash-sheet.open .ash-panel{transform:none}' +
      '.ash-grip{width:42px;height:4px;border-radius:4px;background:var(--ash-line);margin:4px auto 10px}' +
      '.ash-ph{display:flex;align-items:center;justify-content:space-between;padding:2px 4px 8px}' +
      '.ash-ph b{font-size:17px}' +
      '.ash-x{background:none;border:0;color:var(--ash-mut);width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer}' +
      '.ash-x .ash-ic{width:22px;height:22px}' +
      '.ash-gl{font:700 12px/1 Heebo,"Segoe UI",Arial,sans-serif;color:var(--ash-mut);letter-spacing:.4px;padding:14px 8px 6px}' +
      '.ash-panel .ash-item{min-height:50px;padding:12px;font-size:16px;white-space:normal}' +
      '.ash-panel .ash-item .ash-ic{width:22px;height:22px}' +
      /* פריסה כללית בטלפון: מרווח לסרגל התחתון, הודעות קופצות מעל הסרגל, שדות בלי זום אוטומטי, טבלאות נגללות לצדדים */
      'html{-webkit-text-size-adjust:100%}' +
      'body{padding-bottom:calc(var(--ash-bot) + env(safe-area-inset-bottom) + 12px)!important}' +
      '#toast,.toast{bottom:calc(var(--ash-bot) + env(safe-area-inset-bottom) + 14px)!important;max-width:calc(100vw - 24px)}' +
      'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]),select,textarea{font-size:16px!important}' +
      'table{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}' +
      'img,video,canvas{max-width:100%}' +
      /* טבלאות במצב כרטיסים (opt-in: class="ash-cards"): כל שורה הופכת לכרטיס עם תווית לכל שדה */
      'table.ash-cards{display:block!important;width:100%!important;overflow:visible!important;border:0!important}' +
      '.ash-cards thead{display:none!important}' +
      '.ash-cards tbody{display:block!important}' +
      '.ash-cards tr{display:block!important;background:rgba(255,255,255,.035);border:1px solid var(--ash-line)!important;border-radius:12px;margin:0 0 10px;padding:4px 14px}' +
      '.ash-cards td{display:flex!important;align-items:center;justify-content:space-between;gap:14px;padding:9px 0!important;border:0!important;border-bottom:1px solid rgba(255,255,255,.06)!important;text-align:start!important;min-width:0;max-width:100%;overflow-wrap:anywhere}' +
      '.ash-cards td:last-child{border-bottom:0!important}' +
      '.ash-cards td::before{content:attr(data-label);flex:none;color:var(--ash-mut);font-size:12px;font-weight:600}' +
      '.ash-cards td[data-label=""]::before{display:none}' +
      '.ash-cards td[data-label=""]{justify-content:flex-start}' +
      '.ash-cards td[colspan]{display:block!important;font-weight:700}' +
      '.ash-cards tr.dayrow{background:none;border:0!important;padding:0;margin:16px 0 6px}' +
      '.ash-cards tr.dayrow td{border:0!important;padding:0!important}' +
    '}' +
    '@media (prefers-reduced-motion:reduce){.ash-panel,.ash-back{transition:none}}';

  var st = document.createElement('style');
  st.id = 'ash-style';
  st.textContent = css;
  document.head.appendChild(st);

  // viewport: עמודים ישנים בלי meta (תמונות) נראים בטלפון כמו מחשב מכווץ
  if (!document.querySelector('meta[name=viewport]')) {
    var mv = document.createElement('meta');
    mv.name = 'viewport'; mv.content = 'width=device-width,initial-scale=1';
    document.head.appendChild(mv);
  }

  function itemHtml(it, cls) {
    var on = current && it.href === current.href;
    return '<a class="ash-item' + (on ? ' on' : '') + (cls ? ' ' + cls : '') + '" href="' + it.href + '"' + (it.blank ? ' target="_blank" rel="noopener"' : '') + (on ? ' aria-current="page"' : '') + '>' + svg(it.icon) + '<span>' + esc(it.label) + '</span></a>';
  }

  var nav = GROUPS.map(function (g) {
    var on = current && current.group === g.id;
    return '<div class="ash-grp' + (on ? ' on' : '') + '" data-g="' + g.id + '">' +
      '<button type="button" class="ash-gbtn" aria-haspopup="true" aria-expanded="false">' + esc(g.label) + svg('chev') + '</button>' +
      '<div class="ash-menu" role="menu">' + g.items.map(function (it) { return itemHtml(it); }).join('') + '</div></div>';
  }).join('');

  var bar = '<header class="ash-bar" role="banner">' +
    '<a class="ash-logo" href="/admin/analytics">LOOKLI</a>' +
    '<nav class="ash-nav" aria-label="ניווט ראשי">' + nav + '</nav>' +
    '<div class="ash-ttl">' + esc(curTitle) + '</div>' +
    '<div class="ash-end"><a class="ash-site" href="/" target="_blank" rel="noopener" aria-label="פתיחת האתר">' + svg('site') + '<span>האתר</span></a></div>' +
    '</header>';

  var tabs = '<nav class="ash-tabs" aria-label="ניווט מהיר">' +
    BOTTOM.map(function (h) {
      var it = ALL.filter(function (x) { return x.href === h; })[0]; if (!it) return '';
      var on = current && current.href === h;
      return '<a class="ash-tab' + (on ? ' on' : '') + '" href="' + h + '"' + (on ? ' aria-current="page"' : '') + '>' + svg(it.icon) + '<span>' + esc(it.short || it.label) + '</span></a>';
    }).join('') +
    '<button type="button" class="ash-tab' + (current && BOTTOM.indexOf(current.href) < 0 ? ' on' : '') + '" id="ash-more" aria-haspopup="dialog">' + svg('more') + '<span>עוד</span></button>' +
    '</nav>';

  var sheet = '<div class="ash-sheet" id="ash-sheet" role="dialog" aria-modal="true" aria-label="תפריט">' +
    '<div class="ash-back" data-close="1"></div>' +
    '<div class="ash-panel"><div class="ash-grip"></div>' +
    '<div class="ash-ph"><b>תפריט</b><button type="button" class="ash-x" data-close="1" aria-label="סגירה">' + svg('close') + '</button></div>' +
    GROUPS.map(function (g) { return '<div class="ash-gl">' + esc(g.label) + '</div>' + g.items.map(function (it) { return itemHtml(it); }).join(''); }).join('') +
    '<div class="ash-gl">קישורים</div>' + LINKS.map(function (it) { return itemHtml(it); }).join('') +
    '</div></div>';

  function mount() {
    var host = document.getElementById('admin-shell');
    if (!host) { host = document.createElement('div'); host.id = 'admin-shell'; document.body.insertBefore(host, document.body.firstChild); }
    host.innerHTML = bar;
    var wrap = document.createElement('div');
    wrap.innerHTML = tabs + sheet;
    while (wrap.firstChild) document.body.appendChild(wrap.firstChild);


  // תוויות לשדות בטבלאות במצב כרטיסים (גם לטבלאות שנבנות מחדש בזמן ריצה)
  function labelTables() {
    var ts = document.querySelectorAll('table.ash-cards');
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i], ths = [].slice.call(t.querySelectorAll('thead th')).map(function (th) { return th.textContent.trim(); });
      var rows = t.querySelectorAll('tbody tr');
      for (var r = 0; r < rows.length; r++) {
        var tr = rows[r]; if (tr.__ashL) continue; tr.__ashL = 1;
        var ci = 0;
        for (var c = 0; c < tr.children.length; c++) { var td = tr.children[c]; td.setAttribute('data-label', ths[ci] || ''); ci += td.colSpan || 1; }
      }
    }
  }
  var lblT = 0;
  function scheduleLabel() { if (lblT) return; lblT = requestAnimationFrame(function () { lblT = 0; labelTables(); }); }
  labelTables();
  if (window.MutationObserver) new MutationObserver(scheduleLabel).observe(document.body, { childList: true, subtree: true });

    var groups = host.querySelectorAll('.ash-grp');
    function closeMenus() { groups.forEach(function (g) { g.classList.remove('open'); g.querySelector('.ash-gbtn').setAttribute('aria-expanded', 'false'); }); }
    groups.forEach(function (g) {
      g.querySelector('.ash-gbtn').addEventListener('click', function (e) {
        e.stopPropagation();
        var was = g.classList.contains('open');
        closeMenus();
        if (!was) { g.classList.add('open'); g.querySelector('.ash-gbtn').setAttribute('aria-expanded', 'true'); }
      });
    });
    document.addEventListener('click', closeMenus);

    var sh = document.getElementById('ash-sheet'), lastFocus = null;
    function openSheet() { lastFocus = document.activeElement; sh.classList.add('open'); document.documentElement.style.overflow = 'hidden'; var x = sh.querySelector('.ash-x'); if (x) x.focus(); }
    function closeSheet() { sh.classList.remove('open'); document.documentElement.style.overflow = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
    document.getElementById('ash-more').addEventListener('click', openSheet);
    sh.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeSheet(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeMenus(); if (sh.classList.contains('open')) closeSheet(); } });
    // מעבר לרוחב מחשב כשהתפריט העולה פתוח - סוגרים אותו
    if (window.matchMedia) {
      var mq = window.matchMedia('(max-width:820px)');
      var onChange = function () { if (!mq.matches && sh.classList.contains('open')) closeSheet(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
