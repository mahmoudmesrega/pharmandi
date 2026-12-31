/* PH-31 (12 Dec 2026): the handler for the email-confirmation link.
 *
 * Applies the oobCode with Identity Toolkit and says plainly what happened. A spent or old code gets
 * an explanation and a way forward, which is what Firebase's own action page does not do.
 *
 * The key below is the Firebase web API key: public by design, shipped in the site's own page.
 */
(function () {
  var KEY = 'AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8';
  var API = 'https://identitytoolkit.googleapis.com/v1/accounts:update?key=';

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

      checking_h: 'Confirming your address…', checking_p: 'One moment.',
      ok_h: 'Your email address is confirmed', ok_p: 'You can sign in now. Nothing else about your account has changed.',
      bad_h: 'This link has expired or has already been used',
      bad_p: 'If your address is already confirmed, sign in and carry on. If it is not, sign in and ask for a new confirmation link from your account.',
      nolink_h: 'Open the link from your email',
      nolink_p: 'This page needs the confirmation link from the email we sent. Open the newest email and use its link, or sign in and ask for a new one.',
      signin: 'Go to sign in', back: 'Back to Pharmandi',
      title_ok: 'Address confirmed — Pharmandi', title_bad: 'Link expired — Pharmandi',
      title_nolink: 'Open the link from your email — Pharmandi'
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

      checking_h: 'بنتأكد من العنوان…', checking_p: 'لحظة واحدة.',
      ok_h: 'عنوان بريدك اتأكد', ok_p: 'تقدر تسجل دخول دلوقتي. مفيش حاجة تانية في حسابك اتغيرت.',
      bad_h: 'اللينك ده انتهت صلاحيته أو اتستخدم قبل كده',
      bad_p: 'لو عنوانك متأكد خلاص، سجل دخول وكمّل. لو مش متأكد، سجل دخول واطلب لينك تأكيد جديد من حسابك.',
      nolink_h: 'افتح اللينك اللي في الإيميل',
      nolink_p: 'الصفحة دي محتاجة لينك التأكيد اللي في الإيميل اللي بعتناه. افتح آخر إيميل واستخدم اللينك بتاعه، أو سجل دخول واطلب واحد جديد.',
      signin: 'روح لتسجيل الدخول', back: 'رجوع لـ Pharmandi',
      title_ok: 'العنوان اتأكد — Pharmandi', title_bad: 'اللينك انتهى — Pharmandi',
      title_nolink: 'افتح اللينك اللي في الإيميل — Pharmandi'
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
  function show(which, titleKey) {
    ['s-check', 's-ok', 's-bad', 's-nolink'].forEach(function (id) {
      document.getElementById(id).classList.toggle('hide', id !== which);
    });
    if (titleKey) document.title = (T[lang] || T.en)[titleKey] || document.title;
  }

  var code = new URLSearchParams(location.search).get('oobCode') || '';
  function start() {
    lang = pickLang(); applyLang();
    document.getElementById('lang-en').addEventListener('click', function () { lang = 'en'; applyLang(); });
    document.getElementById('lang-ar').addEventListener('click', function () { lang = 'ar'; applyLang(); });
    if (!code) { show('s-nolink', 'title_nolink'); return; }
    fetch(API + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode: code })
    }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || 'failed'); return j; });
    }).then(function () {
      show('s-ok', 'title_ok');
    }).catch(function () {
      show('s-bad', 'title_bad');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
