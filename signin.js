/* 26 Dec 2026: the handler for a sign-in link (mode=signIn).
 *
 * The custom action URL is auth.html, which forwards here with the query string untouched. This page
 * completes the sign-in with the SDK, so the session lands where the site's own page reads it, and then
 * sends the person on to the continue URL - the claim page - which writes the claim and reads it back.
 *
 * It spends the code only when it can finish. With the address saved in this browser (the claim form
 * saves it before it sends) it signs in at once; in a browser that does not have it, it asks for the
 * address instead of failing, which is the cross-device case that used to dead-end.
 *
 * The key and config below are the Firebase web config: public by design, shipped in the site's page.
 */
(function () {
  var B = 'https://www.gstatic.com/firebasejs/12.19.0/';
  var CFG = {
    apiKey: 'AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8',
    authDomain: 'pharmandi.firebaseapp.com',
    projectId: 'pharmandi',
    storageBucket: 'pharmandi.firebasestorage.app',
    messagingSenderId: '375769849911',
    appId: '1:375769849911:web:0da01b6d391659d022dfb2'
  };

  var T = {
    en: {
      nav_market: 'Marketplace',
      nav_production: 'Production',
      nav_quality: 'Quality',
      nav_supplies: 'Supplies',
      nav_companies: 'Companies',
      nav_jobs: 'Jobs',
      nav_apis: 'APIs',
      nav_cvs: 'CVs',
      foot_about: 'About us',
      foot_contact: 'Contact us',
      foot_privacy: 'Privacy',
      foot_disclaimer: 'Disclaimer',

      checking_h: 'Signing you in…', checking_p: 'One moment.',
      ask_h: 'Type the address the link was sent to',
      ask_p: 'This browser does not have that address saved. Type it to finish signing in. It is the address this link came to.',
      email_l: 'Email', ask_btn: 'Sign in',
      ok_h: 'You are signed in', ok_p: 'Taking you back to the page you came from…', ok_btn: 'Carry on',
      bad_h: 'This link has expired or has already been used',
      bad_p: 'A sign-in link works once, and only for an hour. Ask for a new one from the claim page and press it again.',
      wrong_h: 'The sign-in did not finish',
      wrong_p: 'Nothing has been used up. Open the link again, or ask for a new one from the claim page.',
      nolink_h: 'Open the link from your email',
      nolink_p: 'This page needs the sign-in link from the email we sent. Open the newest email and use its link.',
      mismatch: 'That address does not match this link. Type the address the link was sent to.',
      needmail: 'Type the address.',
      back: 'Back to Pharmandi', title: 'Signing you in'
    },
    ar: {
      nav_market: 'السوق',
      nav_production: 'الإنتاج',
      nav_quality: 'الجودة',
      nav_supplies: 'المستلزمات',
      nav_companies: 'الشركات',
      nav_jobs: 'الوظائف',
      nav_apis: 'المواد الفعالة',
      nav_cvs: 'السير الذاتية',
      foot_about: 'عن فارماندي',
      foot_contact: 'تواصل معنا',
      foot_privacy: 'الخصوصية',
      foot_disclaimer: 'إخلاء المسؤولية',

      checking_h: 'بنسجّل دخولك…', checking_p: 'لحظة واحدة.',
      ask_h: 'اكتب البريد اللي وصل عليه اللينك',
      ask_p: 'المتصفح ده مش محفوظ فيه البريد. اكتبه علشان نكمّل تسجيل الدخول. هو نفس البريد اللي وصل عليه اللينك.',
      email_l: 'البريد الإلكتروني', ask_btn: 'سجّل الدخول',
      ok_h: 'تم تسجيل دخولك', ok_p: 'بنرجّعك للصفحة اللي جيت منها…', ok_btn: 'كمّل',
      bad_h: 'اللينك ده انتهت صلاحيته أو اتستخدم قبل كده',
      bad_p: 'لينك الدخول بيشتغل مرة واحدة وخلال ساعة بس. اطلب واحد جديد من صفحة الطلب واضغط عليه تاني.',
      wrong_h: 'تسجيل الدخول مكتملش',
      wrong_p: 'مفيش حاجة اتستخدمت. افتح اللينك تاني، أو اطلب واحد جديد من صفحة الطلب.',
      nolink_h: 'افتح اللينك اللي في الإيميل',
      nolink_p: 'الصفحة دي محتاجة لينك تسجيل الدخول اللي في الإيميل اللي بعتناه. افتح آخر إيميل واستخدم اللينك بتاعه.',
      mismatch: 'البريد ده مش بتاع اللينك. اكتب البريد اللي وصل عليه اللينك.',
      needmail: 'اكتب البريد.',
      back: 'رجوع لفارماندي', title: 'بنسجّل دخولك'
    }
  };

  var params = new URLSearchParams(location.search);
  var mode = (params.get('mode') || '').trim();
  var code = params.get('oobCode') || '';
  var cont = params.get('continueUrl') || '';
  var lang = 'en';
  var busy = false;

  function pickLang() {
    var q = (params.get('lang') || '').toLowerCase();
    if (q.indexOf('ar') === 0) return 'ar';
    if (q.indexOf('en') === 0) return 'en';
    try { var s = localStorage.getItem('pm_lang') || ''; if (s.indexOf('ar') >= 0) return 'ar'; } catch (e) { }
    return 'en';
  }
  function dict() { return T[lang] || T.en; }
  function applyLang() {
    var d = dict();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = d.title + ' — Pharmandi';
    var els = document.querySelectorAll('[data-t]');
    for (var i = 0; i < els.length; i++) {
      var k = els[i].getAttribute('data-t');
      if (d[k]) els[i].textContent = d[k];
    }
    document.getElementById('lang-en').setAttribute('aria-pressed', lang === 'en' ? 'true' : 'false');
    document.getElementById('lang-ar').setAttribute('aria-pressed', lang === 'ar' ? 'true' : 'false');
  }
  function show(id) {
    var all = ['s-check', 's-ask', 's-ok', 's-bad', 's-wrong', 's-nolink'];
    for (var i = 0; i < all.length; i++) {
      var el = document.getElementById(all[i]);
      if (el) el.classList.toggle('hide', all[i] !== id);
    }
  }
  function setMsg(text) {
    var m = document.getElementById('ask-msg');
    if (!m) return;
    m.textContent = text || '';
    m.classList.toggle('hide', !text);
  }

  /* Where the visitor goes when the sign-in is done: the page that sent the link, which the mail
     carries as continueUrl. Anything that is not pharmandi.com is ignored, and pmclaim=1 tells the
     claim page that the sign-in has already been completed, so it writes the claim instead of
     waiting for a link it will never see again. */
  /* 31 Dec 2026, CodeQL (cross-site scripting through a user-provided value): the address this page
     returns to comes from the page's own query string, and it was being handed to an href after a
     regex test. It is rebuilt from parts now - the host is one of two constants, the path, query and
     fragment are each checked against a fixed shape - so nothing typed into the address bar reaches
     the link as it stands. The behaviour is the same for every address the site itself produces. */
  function target() {
    var u;
    try { u = new URL(String(cont || ''), 'https://pharmandi.com/'); } catch (e) { u = new URL('https://pharmandi.com/'); }
    var onSite = u.protocol === 'https:' && /^(www\.)?pharmandi\.com$/i.test(u.hostname);
    var host = onSite && /^www\./i.test(u.hostname) ? 'www.pharmandi.com' : 'pharmandi.com';
    var path = onSite && /^\/[A-Za-z0-9._~\/-]*$/.test(u.pathname) ? u.pathname : '/';
    var q = onSite && /^(\?[A-Za-z0-9._~=&%+-]*)?$/.test(u.search) ? u.search : '';
    if (!/(?:^|[?&])pmclaim=1(?:&|$)/.test(q)) q += (q ? '&' : '?') + 'pmclaim=1';
    var frag = onSite && /^#[A-Za-z0-9._~-]*$/.test(u.hash) ? u.hash : '';
    return 'https://' + host + path + q + frag;
  }

  function complete(email) {
    if (busy) return;
    busy = true;
    setMsg('');
    show('s-check');
    var go = document.getElementById('ask-go');
    if (go) go.disabled = true;
    var app, au, auth;
    Promise.all([import(B + 'firebase-app.js'), import(B + 'firebase-auth.js')]).then(function (m) {
      app = m[0]; au = m[1];
      var a;
      try { a = app.initializeApp(CFG); } catch (e) { a = app.getApp(); }
      auth = au.getAuth(a);
      try { return au.setPersistence(auth, au.indexedDBLocalPersistence); } catch (e) { return null; }
      return null;
    }).then(function () {
      return au.signInWithEmailLink(auth, email, location.href);
    }).then(function () {
      try { localStorage.setItem('pmLastEmail', email); localStorage.removeItem('pmClaimEmail'); } catch (e) { }
      var t = target();
      var link = document.getElementById('ok-go');
      if (link) link.setAttribute('href', t);
      show('s-ok');
      location.replace(t);
    }).catch(function (err) {
      busy = false;
      if (go) go.disabled = false;
      var c = String((err && (err.code || err.message)) || '');
      if (/invalid-email/i.test(c)) {
        /* the address does not belong to this link: ask again rather than dead-end */
        show('s-ask');
        var f = document.getElementById('ask-mail');
        if (f) { f.value = email; f.focus(); }
        setMsg(dict().mismatch);
        return;
      }
      if (/invalid-action-code|expired-action-code/i.test(c)) { show('s-bad'); return; }
      show('s-wrong');
      if (window.console && console.warn) console.warn('sign-in link failed', err);
    });
  }

  /* exposed so the return address can be checked on the live site without signing in */
  window.pmSignInTarget = target;

  function start() {
    lang = pickLang();
    applyLang();
    document.getElementById('lang-en').addEventListener('click', function () { lang = 'en'; applyLang(); });
    document.getElementById('lang-ar').addEventListener('click', function () { lang = 'ar'; applyLang(); });

    var f = document.getElementById('f-ask');
    if (f) f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = (document.getElementById('ask-mail').value || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { setMsg(dict().needmail); return; }
      complete(v);
    });

    if (mode !== 'signIn' || !code) { show('s-nolink'); return; }

    /* 26 Dec 2026, his own test: the address used to be kept under one key that was deleted as soon as a
       sign-in succeeded, so a second link in the same browser - the normal case when the first one is
       tried twice - arrived with nothing saved and asked him to type his own address again. The address
       he last asked from is kept separately and never cleared, so this browser can always finish. */
    var stored = '';
    try {
      stored = (localStorage.getItem('pmClaimEmail') || localStorage.getItem('pmLastEmail') || localStorage.getItem('pmSignInEmail') || '').trim().toLowerCase();
    } catch (e) { }
    if (stored) {
      var pre = document.getElementById('ask-mail');
      if (pre) pre.value = stored;
      complete(stored);
      return;
    }
    show('s-ask');
    var box = document.getElementById('ask-mail');
    if (box) box.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
