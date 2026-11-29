import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

export type AuthUser = {
  name: string;
  email: string;
  avatarUrl: string | null;
  demo: boolean;
};

// Paste the real Firebase web config here when the Firebase project exists
// (console.firebase.google.com -> project settings -> web app). While apiKey
// is empty the site runs in demo mode: the full sign-in UI works against a
// local demo visitor, so the experience can be reviewed before connecting.
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8',
  authDomain: 'pharmandi.firebaseapp.com',
  projectId: 'pharmandi',
  appId: '1:375769849911:web:0da01b6d391659d022dfb2',
};

export const authIsDemo = !FIREBASE_CONFIG.apiKey;

// Demo sign-in is for preview builds only. On production, an unconfigured
// sign-in shows a clear inactive state instead of any simulated success.
const allowDemo =
  typeof window !== 'undefined' && window.location.pathname.includes('/preview/');

const STORE_KEY = 'pharmandi-demo-user';

type Listener = () => void;
const listeners = new Set<Listener>();
let currentUser: AuthUser | null = null;
try {
  currentUser = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
} catch {
  currentUser = null;
}

function emit() {
  listeners.forEach((l) => l());
}

function setUser(u: AuthUser | null) {
  currentUser = u;
  if (u && u.demo) {
    localStorage.setItem(STORE_KEY, JSON.stringify(u));
  } else {
    localStorage.removeItem(STORE_KEY);
  }
  emit();
}

export function useAuthUser(): AuthUser | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => currentUser
  );
}

// Real Google sign-in via Firebase Auth. The firebase package is code-split,
// so demo-mode visitors never download it.
let firebaseAuth: import('firebase/auth').Auth | null = null;

async function firebaseSignIn(): Promise<void> {
  const { initializeApp } = await import('firebase/app');
  const { getAuth, GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  if (!firebaseAuth) {
    firebaseAuth = getAuth(initializeApp(FIREBASE_CONFIG));
  }
  const cred = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
  const u = cred.user;
  setUser({ name: u.displayName || u.email || 'User', email: u.email || '', avatarUrl: u.photoURL, demo: false });
}

async function firebaseRestore(): Promise<void> {
  const { initializeApp } = await import('firebase/app');
  const { getAuth, onAuthStateChanged } = await import('firebase/auth');
  if (!firebaseAuth) {
    firebaseAuth = getAuth(initializeApp(FIREBASE_CONFIG));
  }
  onAuthStateChanged(firebaseAuth, (u) => {
    if (u) setUser({ name: u.displayName || u.email || 'User', email: u.email || '', avatarUrl: u.photoURL, demo: false });
  });
}

export async function authSignIn(): Promise<'ok' | 'needs-demo'> {
  if (authIsDemo) return 'needs-demo';
  await firebaseSignIn();
  return 'ok';
}

export async function authSignOut(): Promise<void> {
  if (!authIsDemo && firebaseAuth) {
    const { signOut } = await import('firebase/auth');
    await signOut(firebaseAuth);
  }
  setUser(null);
}

export function demoSignIn(lang: 'en' | 'ar'): void {
  setUser({
    name: lang === 'ar' ? 'زائر تجريبي' : 'Demo visitor',
    email: '',
    avatarUrl: null,
    demo: true,
  });
}

if (!authIsDemo) {
  firebaseRestore().catch(() => {});
}

const authStrings = {
  en: {
    signIn: 'Sign in',
    signOut: 'Sign out',
    demoBadge: 'Demo',
    soonBadge: 'Soon',
    demoTitle: 'Demo mode',
    demoBody: 'Google sign-in is being connected to Pharmandi. This preview shows exactly how it will look, so for now you can sign in as a demo visitor.',
    inactiveTitle: 'Sign in is coming soon',
    inactiveBody: 'Google sign-in is being connected to Pharmandi. The whole directory stays fully readable without an account.',
    privacyNote: 'Sign-in uses your Google account. Pharmandi receives only your name and email, used to show your signed-in account. Nothing is posted anywhere.',
    demoContinue: 'Continue as demo visitor',
    demoCancel: 'Cancel',
  },
  ar: {
    signIn: 'تسجيل الدخول',
    signOut: 'تسجيل الخروج',
    demoBadge: 'تجريبي',
    soonBadge: 'قريبًا',
    demoTitle: 'وضع تجريبي',
    demoBody: 'جاري ربط تسجيل الدخول بحساب جوجل في فارماندي. هذه المعاينة توضح الشكل النهائي بالضبط، لذلك يمكنك الآن الدخول كزائر تجريبي.',
    inactiveTitle: 'تسجيل الدخول قريبًا',
    inactiveBody: 'جاري ربط تسجيل الدخول بحساب جوجل في فارماندي. كل أقسام الدليل تبقى متاحة للقراءة بدون حساب.',
    privacyNote: 'تسجيل الدخول يتم عبر حساب جوجل. يستقبل فارماندي اسمك وبريدك الإلكتروني فقط لعرض حسابك داخل الموقع، ولا يُنشر أي شيء في أي مكان.',
    demoContinue: 'متابعة كزائر تجريبي',
    demoCancel: 'إلغاء',
  },
};

export function AuthSection({ lang }: { lang: 'en' | 'ar' }) {
  const t = authStrings[lang];
  const user = useAuthUser();
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (user) {
    return (
      <div className="auth-user">
        {user.avatarUrl ? (
          <img className="auth-avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="auth-avatar auth-avatar-fallback" aria-hidden="true">
            {user.name.trim().charAt(0).toUpperCase()}
          </span>
        )}
        <span className="auth-name">{user.name}</span>
        {user.demo && <span className="auth-demo-badge">{t.demoBadge}</span>}
        <button type="button" className="auth-signout" onClick={() => void authSignOut()}>
          {t.signOut}
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="auth-btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void authSignIn()
            .then((r) => {
              if (r === 'needs-demo') setModalOpen(true);
            })
            .finally(() => setBusy(false));
        }}
      >
        {t.signIn}
        {authIsDemo && <span className="auth-demo-badge">{allowDemo ? t.demoBadge : t.soonBadge}</span>}
      </button>
      {modalOpen && createPortal(
        <div className="auth-modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="auth-modal" role="dialog" aria-modal="true" dir={lang === 'ar' ? 'rtl' : 'ltr'} onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-modal-title">{allowDemo ? t.demoTitle : t.inactiveTitle}</h3>
            <p className="auth-modal-body">{allowDemo ? t.demoBody : t.inactiveBody}</p>
            <p className="auth-modal-body auth-modal-note">{t.privacyNote}</p>
            <div className="auth-modal-actions">
              {allowDemo && (
                <button
                  type="button"
                  className="auth-btn"
                  onClick={() => {
                    demoSignIn(lang);
                    setModalOpen(false);
                  }}
                >
                  {t.demoContinue}
                </button>
              )}
              <button type="button" className="auth-cancel" onClick={() => setModalOpen(false)}>
                {t.demoCancel}
              </button>
            </div>
          </div>
        </div>
      , document.body)}
    </>
  );
}
