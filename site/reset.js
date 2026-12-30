/* PH-31 (12 Dec 2026): the handler for the password reset link.
 *
 * It reads mode and oobCode from the query string, checks the code with Identity Toolkit, and only
 * spends it when the visitor submits a new password. That ordering is the point: Firebase's own
 * action page consumes the code when it is opened, so a mail scanner that fetches the link before
 * the person clicks it leaves them on a dead end. Here the code survives a prefetch.
 *
 * The key below is the Firebase web API key, which is public by design and shipped in the site's own
 * page. It is not a secret.
 */
(function () {
  var KEY = 'AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8';
  var API = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  var SIGNIN = 'https://pharmandi.com/#signin';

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

      checking_h: 'Checking your link…', checking_p: 'One moment.',
      form_h: 'Choose a new password', form_p: 'Set a password for this account and you can sign in again.',
      email_l: 'Email', pw_l: 'New password', pw2_l: 'Type it again', go: 'Save the new password',
      done_h: 'Your password is changed', done_p: 'Sign in with the new password. Nothing else about your account has changed.',
      signin: 'Go to sign in', back: 'Back to Pharmandi',
      bad_h: 'This link has expired or has already been used',
      bad_p: 'That happens if the link was opened before, or if it is older than an hour. Ask for a fresh one and it will work.',
      send: 'Send me a new link',
      short: 'The password needs at least 8 characters.', mismatch: 'The two passwords are not the same.',
      saving: 'Saving…', sent: 'If that address has an account, a new link is on its way. Check the inbox and the spam folder.',
      need_email: 'Type the email address for the account.', net: 'Could not reach the server. Check the connection and try again.',
      nolink: 'This page needs the link from the email. Open the newest email and use its link, or ask for a new one below.',
      nolink_h: 'Open the link from your email',
      title_form: 'Choose a new password — Pharmandi', title_done: 'Password changed — Pharmandi', title_bad: 'Link expired — Pharmandi'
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

      checking_h: 'بنتحقق من اللينك…', checking_p: 'لحظة واحدة.',
      form_h: 'اختار كلمة سر جديدة', form_p: 'حدد كلمة سر للحساب ده وتقدر تسجل دخول تاني.',
      email_l: 'البريد الإلكتروني', pw_l: 'كلمة السر الجديدة', pw2_l: 'اكتبها تاني', go: 'احفظ كلمة السر',
      done_h: 'كلمة السر اتغيرت', done_p: 'سجل دخول بكلمة السر الجديدة. مفيش حاجة تانية في حسابك اتغيرت.',
      signin: 'روح لتسجيل الدخول', back: 'رجوع لـ Pharmandi',
      bad_h: 'اللينك ده انتهت صلاحيته أو اتستخدم قبل كده',
      bad_p: 'ده بيحصل لو اللينك اتفتح قبل كده، أو لو عدّى عليه أكتر من ساعة. اطلب لينك جديد وهيبقى شغال.',
      send: 'ابعتلي لينك جديد',
      short: 'كلمة المرور يجب أن تتكون من 8 رموز على الأقل.', mismatch: 'كلمتا المرور غير متطابقتين.',
      saving: 'بنحفظ…', sent: 'لو العنوان ده ليه حساب، اللينك الجديد في السكة. بص في الإنبوكس والسبام.',
      need_email: 'اكتب البريد الإلكتروني بتاع الحساب.', net: 'مش قادرين نوصل للسيرفر. اتأكد من الاتصال وحاول تاني.',
      nolink: 'الصفحة دي محتاجة اللينك اللي في الإيميل. افتح آخر إيميل واستخدم اللينك بتاعه، أو اطلب واحد جديد تحت.',
      nolink_h: 'افتح اللينك اللي في الإيميل',
      title_form: 'اختار كلمة سر جديدة — Pharmandi', title_done: 'كلمة السر اتغيرت — Pharmandi', title_bad: 'اللينك انتهى — Pharmandi'
    }
  };

  var lang = 'en';
  function pickLang() {
    var sp = new URLSearchParams(location.search);
    var q = sp.get('lang');
    if (q === 'ar' || q === 'en') return q;
    /* 27 Dec 2026, the review's finding: the language of the page the mail returns to is the visitor's
       own choice, and the mail may arrive with no lang of its own. Read it before the stored guess. */
    try {
      var cu = new URL(sp.get('continueUrl') || '', location.origin);
      var cq = (cu.searchParams.get('lang') || '').toLowerCase();
      if (cq.indexOf('ar') === 0) return 'ar';
      if (cq.indexOf('en') === 0) return 'en';
    } catch (e2) { }
    try { var s = JSON.parse(localStorage.getItem('pm_lang') || '""'); if (s === 'ar') return 'ar'; } catch (e) { }
    return 'en';
  }
  function applyLang() {
    var dict = T[lang] || T.en;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    var els = document.querySelectorAll('[data-t]');
    for (var i = 0; i < els.length; i++) {
      var k = els[i].getAttribute('data-t');
      if (dict[k]) els[i].textContent = dict[k];
    }
    document.getElementById('lang-en').setAttribute('aria-pressed', lang === 'en' ? 'true' : 'false');
    document.getElementById('lang-ar').setAttribute('aria-pressed', lang === 'ar' ? 'true' : 'false');
  }
  function say(id, key, kind) {
    var el = document.getElementById(id);
    var dict = T[lang] || T.en;
    el.textContent = dict[key] || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function show(which) {
    ['s-check', 's-form', 's-done', 's-bad'].forEach(function (id) {
      document.getElementById(id).classList.toggle('hide', id !== which);
    });
  }
  function post(path, body) {
    return fetch(API + path + '?key=' + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) { var err = new Error((j && j.error && j.error.message) || 'request failed'); err.code = err.message; throw err; }
        return j;
      });
    });
  }

  var qs = new URLSearchParams(location.search);
  var mode = qs.get('mode') || 'resetPassword';
  var code = qs.get('oobCode') || '';

  function bad() { show('s-bad'); document.title = (T[lang] || T.en).title_bad; }

  function start() {
    lang = pickLang(); applyLang();
    document.getElementById('lang-en').addEventListener('click', function () { lang = 'en'; applyLang(); });
    document.getElementById('lang-ar').addEventListener('click', function () { lang = 'ar'; applyLang(); });

    document.getElementById('f').addEventListener('submit', function (e) {
      e.preventDefault();
      var dict = T[lang] || T.en;
      var pw = document.getElementById('pw').value, pw2 = document.getElementById('pw2').value;
      if (pw.length < 8) { say('msg', 'short', 'bad'); return; }
      if (pw !== pw2) { say('msg', 'mismatch', 'bad'); return; }
      var btn = document.getElementById('go'); btn.disabled = true; say('msg', 'saving', '');
      post('resetPassword', { oobCode: code, newPassword: pw }).then(function () {
        show('s-done'); document.title = dict.title_done;
      }).catch(function (err) {
        btn.disabled = false;
        if (/EXPIRED_OOB_CODE|INVALID_OOB_CODE/.test(String(err.code))) { bad(); }
        else if (/WEAK_PASSWORD/.test(String(err.code))) { say('msg', 'short', 'bad'); }
        else { say('msg', 'net', 'bad'); }
      });
    });

    document.getElementById('fr').addEventListener('submit', function (e) {
      e.preventDefault();
      var dict = T[lang] || T.en;
      var em = String(document.getElementById('email2').value || '').trim();
      if (!em || em.indexOf('@') < 1) { say('msg2', 'need_email', 'bad'); return; }
      var btn = document.getElementById('go2'); btn.disabled = true;
      post('sendOobCode', { requestType: 'PASSWORD_RESET', email: em }).then(function () {
        say('msg2', 'sent', 'good');
      }).catch(function () {
        // Identity Toolkit answers the same way for unknown addresses, so this is the only message
        // that tells the visitor nothing about whether the account exists.
        say('msg2', 'sent', 'good');
      }).then(function () { btn.disabled = false; });
    });

    if (!code) {
      // no code at all: explain and offer a fresh link rather than an error
      var dict = T[lang] || T.en;
      show('s-bad');
      var h = document.querySelector('#s-bad h1'); if (h) h.textContent = dict.nolink_h;
      var lead = document.querySelector('#s-bad p.lead'); if (lead) lead.textContent = dict.nolink;
      document.getElementById('msg2').textContent = '';
      document.getElementById('msg2').className = 'msg';
      document.title = dict.title_bad;
      return;
    }
    // verify only: this does not spend the code
    post('resetPassword', { oobCode: code }).then(function (j) {
      document.getElementById('email').value = j.email || '';
      show('s-form');
      document.title = (T[lang] || T.en).title_form;
    }).catch(function () { bad(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
