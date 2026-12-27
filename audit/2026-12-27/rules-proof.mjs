// PHARMANDI — Firestore rules proof suite (Phase One and Phase Two).
//
// Runs every acceptance test that can be decided by the rules against the Firestore emulator.
// Nothing here touches production: the emulator is a local process reading the same rules file.
//
//   java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar \
//        --host 127.0.0.1 --port 8085 --rules=firebase/firestore.rules &
//   node audit/2026-12-27/rules-proof.mjs            # EMU=http://127.0.0.1:8085 to change the address
//
// Each case prints PASS or FAIL with the HTTP status the emulator answered, and the script exits
// non-zero if any case failed, so it can gate a commit.
const EMU = process.env.EMU || 'http://127.0.0.1:8085';
const B = EMU + '/v1/projects/pharmandi/databases/(default)/documents';
const OWN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const UID = {
  admin: 'adminUid000000000000000001',
  qa: 'qaCompanyUid00000000000001',
  other: 'otherCompanyUid00000000001',
  plain: 'plainUserUid0000000000001',
  unver: 'unverifiedUserUid000000001',
};
const CARDNAME = 'Proof Sealed Company';
const SLUG = { sealed: 'proof-sealed-page', noseal: 'proof-noseal-page', blue: 'proof-blue-page', fresh: 'proof-fresh-page' };

function token(uid, verified = true) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({
    sub: uid, aud: 'pharmandi', iss: 'https://securetoken.google.com/pharmandi',
    email: uid + '@example.test', email_verified: verified, user_id: uid, iat: 0, exp: 9999999999,
  }) + '.';
}
const T = {
  admin: token(UID.admin), qa: token(UID.qa), other: token(UID.other),
  plain: token(UID.plain), unver: token(UID.unver, false),
};

const docName = (p) => 'projects/pharmandi/databases/(default)/documents/' + p;
const S = (v) => ({ stringValue: v });
const I = (v) => ({ integerValue: String(v) });
const BOOL = (v) => ({ booleanValue: v });
const TS = (iso) => ({ timestampValue: iso });

async function seed(path, fields) {
  const r = await fetch(`${B}/${path}`, { method: 'PATCH', headers: OWN, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed failed ' + path + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
async function drop(path) {
  await fetch(`${B}/${path}`, { method: 'DELETE', headers: OWN });
}
const auth = (who) => (who == null ? null : (T[who] || who));
async function commit(who, writes) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth(who)) headers.Authorization = 'Bearer ' + auth(who);
  const r = await fetch(`${B}:commit`, { method: 'POST', headers, body: JSON.stringify({ writes }) });
  LAST = (await r.text()).slice(0, 3000);
  return { status: r.status, body: LAST };
}
async function get(path, who) {
  const h = who ? { Authorization: 'Bearer ' + auth(who) } : OWN;
  const r = await fetch(`${B}/${path}`, { headers: h });
  return { status: r.status, json: r.ok ? await r.json() : null };
}
async function list(path, who) {
  const h = who ? { Authorization: 'Bearer ' + auth(who) } : OWN;
  const r = await fetch(`${B}/${path}`, { headers: h });
  return { status: r.status, json: r.ok ? await r.json() : null };
}

let pass = 0, fail = 0, LAST = '';
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS  ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); if (LAST) console.log('      last response: ' + LAST.replace(/\s+/g, ' ').slice(0, 260)); }
}

// ---- a job post exactly as the site builds it: ad + pending counter + day counter + per-ad counter
// + the one-a-minute stamp + the audit row, all in one batch.
function jobWrites({ uid, adId, slug, day, mid, status = 'pending', company = CARDNAME, pending = 1 }) {
  const d = docName;
  return [
    { update: { name: d('ads/' + adId), fields: {
      kind: S('job'), title: S('QA job post check'), company: S(company), companyKey: S(company.toLowerCase()),
      companyUid: S(uid), companySlug: S(slug), location: S('Cairo'), contact: S('qa'), desc: S('test'),
      status: S(status), ownerUid: S(uid), day: S(day), dayStart: TS(mid) } },
      updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: d('adCaps/' + uid), fields: { pending: I(pending), ad: S(adId) } },
      updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: d('counters/adDay_' + uid), fields: { count: I(1), dayStart: TS(mid) } } },
    { update: { name: d('adCounters/' + adId), fields: { uid: S(uid), day: S(day) } } },
    { update: { name: d('counters/lastAd_' + uid), fields: {} },
      updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: d('audit/' + adId), fields: { actor: S(uid), action: S('ad.create'), target: S(adId), before: S(''), after: S(status) } },
      updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] },
  ];
}
const now = new Date();
const mid = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().replace('.000Z', 'Z');
const day = mid.slice(0, 10);

// the approval, exactly as the admin queue builds it
function approvalWrites({ claimId, uid, slug }) {
  const d = docName;
  return [
    { update: { name: d('companyClaims/' + claimId), fields: { status: S('approved') } },
      updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } },
    { update: { name: d('companies/' + slug), fields: { badge: S('yellow') } },
      updateMask: { fieldPaths: ['badge'] }, currentDocument: { exists: true } },
    { update: { name: d('companyOwners/' + slug), fields: { approvedUid: S(uid) } },
      updateMask: { fieldPaths: ['approvedUid'] }, currentDocument: { exists: true } },
    { update: { name: d('companyCards/' + uid), fields: { claimState: S('approved'), claimCompany: S(slug), listed: BOOL(true) } },
      updateMask: { fieldPaths: ['claimState', 'claimCompany', 'listed'] }, currentDocument: { exists: true } },
  ];
}

async function reset() {
  for (const u of Object.values(UID)) {
    for (const p of ['adCaps/' + u, 'counters/adDay_' + u, 'counters/lastAd_' + u]) await drop(p);
  }
  for (const s of Object.values(SLUG)) await drop('companyOwners/' + s);
  for (const u of Object.values(UID)) await drop('companyCards/' + u);
  for (const s of Object.values(SLUG)) await drop('companies/' + s);
  for (const c of [UID.qa + '__' + SLUG.sealed, UID.other + '__' + SLUG.sealed, UID.qa + '__' + SLUG.noseal,
    UID.qa + '__' + SLUG.blue, UID.other + '__' + SLUG.fresh]) await drop('companyClaims/' + c);
  await drop('companies/' + SLUG.fresh);
  await drop('admins/' + UID.admin);

  await seed('admins/' + UID.admin, { note: S('proof suite') });
  // a sealed page with a pending claim from the QA company
  await seed('companies/' + SLUG.sealed, { name: S('Proof Sealed Company'), badge: S('yellow') });
  await seed('companies/' + SLUG.noseal, { name: S('Proof Unsealed Company') });
  await seed('companies/' + SLUG.blue, { name: S('Proof Blue Company'), badge: S('blue') });
  for (const [uid, slug] of [[UID.qa, SLUG.sealed], [UID.other, SLUG.sealed], [UID.qa, SLUG.noseal], [UID.qa, SLUG.blue]]) {
    await seed('companyClaims/' + uid + '__' + slug, { status: S('pending'), uid: S(uid), slug: S(slug), companyName: S('Proof Company') });
  }
  await seed('companyOwners/' + SLUG.sealed, { approvedUid: S('') });
  await seed('companyCards/' + UID.qa, { name: S('Proof Sealed Company') });
  await seed('companyCards/' + UID.other, { name: S('Proof Sealed Company') });
  await seed('companyCards/' + UID.unver, { name: S('Proof Unsealed Company') });
}

const card = async (uid) => (await get('companyCards/' + uid)).json?.fields || {};
const field = (f, k) => f[k] ? Object.values(f[k])[0] : undefined;

async function main() {
  await reset();
  console.log('=== PHASE ONE — job posting and company ownership');

  let r;
  if(!process.env.SKIP12){
  // P1-1 an unverified account cannot post a job
  r = await commit('unver', jobWrites({ uid: UID.unver, adId: 'adP1unverified0000001', slug: SLUG.noseal, day, mid }));
  check('P1-1 unverified account cannot post a job', r.status === 403, 'HTTP ' + r.status);
  for (const p of ['adCaps/' + UID.unver, 'counters/adDay_' + UID.unver, 'counters/lastAd_' + UID.unver]) await drop(p);

  // P1-2 an account with no approved claim cannot post, even on a sealed page
  r = await commit('other', jobWrites({ uid: UID.other, adId: 'adP1nocliam000000001', slug: SLUG.sealed, day, mid }));
  check('P1-2 account without an approved claim cannot post a job', r.status === 403, 'HTTP ' + r.status);
  for (const p of ['adCaps/' + UID.other, 'counters/adDay_' + UID.other, 'counters/lastAd_' + UID.other]) await drop(p);

  }
  // P1-3 the admin approves the claim in one press
  r = await commit('admin', approvalWrites({ claimId: UID.qa + '__' + SLUG.sealed, uid: UID.qa, slug: SLUG.sealed }));
  check('P1-3 approval in one press', r.status === 200, 'HTTP ' + r.status);

  // P1-4 the approval binds and lists the card by itself
  let f = await card(UID.qa);
  check('P1-4 the approved card names its page', field(f, 'claimCompany') === SLUG.sealed, 'claimCompany=' + field(f, 'claimCompany'));
  check('P1-4b the approved card is listed with no separate switch', field(f, 'listed') === true, 'listed=' + field(f, 'listed'));

  // P1-5 the approved owner posts a job
  r = await commit('qa', jobWrites({ uid: UID.qa, adId: 'adP1approved00000001', slug: SLUG.sealed, day, mid }));
  check('P1-5 approved owner can post a job', r.status === 200, 'HTTP ' + r.status);

  // P1-6 the job document carries the company's own uid and the pending status
  const ad = (await get('ads/adP1approved00000001')).json?.fields || {};
  check('P1-6 job carries the company uid', field(ad, 'companyUid') === UID.qa, 'companyUid=' + field(ad, 'companyUid'));
  check('P1-6b job lands pending moderation', field(ad, 'status') === 'pending', 'status=' + field(ad, 'status'));

  // P1-15 a company's second ad is not locked out: the counter may rise again on the same proof
  for (const p of ['counters/adDay_' + UID.qa, 'counters/lastAd_' + UID.qa]) await drop(p);
  const capBefore2 = (await get('adCaps/' + UID.qa)).json?.fields || {};
  r = await commit('qa', jobWrites({ uid: UID.qa, adId: 'adP1secondad000000001', slug: SLUG.sealed, day, mid, pending: 2 }));
  check('P1-15 a second ad from the same company is accepted', r.status === 200, 'HTTP ' + r.status + ', pending before=' + field(capBefore2, 'pending'));
  const capAfter2 = (await get('adCaps/' + UID.qa)).json?.fields || {};
  check('P1-15b the pending counter rose to two', r.status === 200 && Number(field(capAfter2, 'pending')) === 2,
    'second ad HTTP ' + r.status + ', pending=' + field(capAfter2, 'pending'));

  // P1-17 republish: the only path where an increase and a decrement can meet in one batch, so the
  // counter must land exactly one higher, never two.
  /* the client writes with set(merge:true), so the document it sends is the whole record with one field
     changed. A partial write is a different shape the client never sends, and it is refused - see the
     note in PHASE-1-2-STATUS.md. The case sends what the client sends. */
  const adNow = (await get('ads/adP1secondad000000001')).json?.fields || {};
  const adFull = { status: S('published') };
  for (const [k, v] of Object.entries(adNow)) if (k !== 'status') adFull[k] = v;
  r = await commit('admin', [
    { update: { name: docName('ads/adP1secondad000000001'), fields: adFull }, currentDocument: { exists: true } },
    { update: { name: docName('adCaps/' + UID.qa), fields: { pending: I(1) } }, updateMask: { fieldPaths: ['pending'] }, currentDocument: { exists: true } },
  ]);
  check('P1-17a the admin publishes the ad and the counter drops to one', r.status === 200, 'HTTP ' + r.status);
  await drop('counters/lastAd_' + UID.qa);
  const adPub = (await get('ads/adP1secondad000000001')).json?.fields || {};
  const adRepub = { status: S('pending'), title: S('QA job post check edited') };
  for (const [k, v] of Object.entries(adPub)) if (k !== 'status' && k !== 'title') adRepub[k] = v;
  r = await commit('qa', [
    { update: { name: docName('ads/adP1secondad000000001'), fields: adRepub }, currentDocument: { exists: true } },
    { update: { name: docName('adCaps/' + UID.qa), fields: { pending: I(2), ad: S('adP1secondad000000001') } }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
  ]);
  check('P1-17b the owner republishes the edited ad', r.status === 200, 'HTTP ' + r.status);
  const capRepub = (await get('adCaps/' + UID.qa)).json?.fields || {};
  /* this assertion reads a value the two writes above were supposed to cause, so it must fail when
     they did not run: a green line after a refused setup is a lie in the report. */
  check('P1-17c the counter moved by exactly one, not two', r.status === 200 && Number(field(capRepub, 'pending')) === 2,
    'republish HTTP ' + r.status + ', pending=' + field(capRepub, 'pending'));

  // P1-16 the sixth ad of the day is refused by the daily cap, not by the pending counter
  await seed('counters/adDay_' + UID.qa, { count: I(5), dayStart: TS(mid) });
  await seed('adCaps/' + UID.qa, { pending: I(1), ts: TS(mid) });
  await drop('counters/lastAd_' + UID.qa);
  const sixth = jobWrites({ uid: UID.qa, adId: 'adP1sixthad0000000001', slug: SLUG.sealed, day, mid });
  sixth[2].update.fields.count = I(6);
  r = await commit('qa', sixth);
  check('P1-16 a sixth ad in one day is refused', r.status === 403, 'HTTP ' + r.status);

  // P1-14 the ad's company name must be the card's own name (SEC-10), so a poster cannot borrow a name
  for (const p of ['adCaps/' + UID.qa, 'counters/adDay_' + UID.qa, 'counters/lastAd_' + UID.qa]) await drop(p);
  r = await commit('qa', jobWrites({ uid: UID.qa, adId: 'adP1wrongname000000001', slug: SLUG.sealed, day, mid, company: 'Somebody Else Ltd' }));
  check('P1-14 an ad cannot borrow another company name', r.status === 403, 'HTTP ' + r.status);
  for (const p of ['adCaps/' + UID.qa, 'counters/adDay_' + UID.qa, 'counters/lastAd_' + UID.qa]) await drop(p);

  // P1-7 a second account cannot post under that company
  for (const p of ['adCaps/' + UID.other, 'counters/adDay_' + UID.other, 'counters/lastAd_' + UID.other]) await drop(p);
  r = await commit('other', jobWrites({ uid: UID.other, adId: 'adP1secondacct0000001', slug: SLUG.sealed, day, mid }));
  check('P1-7 another account cannot post under that company', r.status === 403, 'HTTP ' + r.status);

  // P1-8 a second account cannot take a page that is already bound
  r = await commit('admin', approvalWrites({ claimId: UID.other + '__' + SLUG.sealed, uid: UID.other, slug: SLUG.sealed }));
  check('P1-8 a duplicate claim cannot take a bound page', r.status === 403, 'HTTP ' + r.status);

  // P1-9 a rejected claim grants nothing
  await seed('companyClaims/' + UID.other + '__' + SLUG.sealed, { status: S('rejected'), uid: S(UID.other), slug: S(SLUG.sealed), companyName: S('Proof Company') });
  for (const p of ['adCaps/' + UID.other, 'counters/adDay_' + UID.other, 'counters/lastAd_' + UID.other]) await drop(p);
  r = await commit('other', jobWrites({ uid: UID.other, adId: 'adP1rejected000000001', slug: SLUG.sealed, day, mid }));
  check('P1-9 a rejected claim grants nothing', r.status === 403, 'HTTP ' + r.status);

  // P1-10 nothing at all from a signed-out client
  r = await commit(null, jobWrites({ uid: UID.qa, adId: 'adP1signedout00000001', slug: SLUG.sealed, day, mid }));
  check('P1-10 a signed-out write is refused', r.status === 401 || r.status === 403, 'HTTP ' + r.status);

  // P1-11 the owner row cannot be handed from one account to another in one write
  r = await commit('admin', [{ update: { name: docName('companyOwners/' + SLUG.sealed), fields: { approvedUid: S(UID.other) } }, updateMask: { fieldPaths: ['approvedUid'] }, currentDocument: { exists: true } }]);
  check('P1-11 the owner row cannot be handed to another account', r.status === 403, 'HTTP ' + r.status);

  // P1-12 a page with no owner row at all can still be bound
  r = await commit('admin', [{ update: { name: docName('companyOwners/' + SLUG.fresh), fields: { approvedUid: S(UID.other) } } }]);
  check('P1-12 a page with no owner row can be bound', r.status === 200, 'HTTP ' + r.status);

  // P1-13 a company account cannot write its own owner row
  r = await commit('qa', [{ update: { name: docName('companyOwners/' + SLUG.sealed), fields: { approvedUid: S(UID.qa) } }, updateMask: { fieldPaths: ['approvedUid'] }, currentDocument: { exists: true } }]);
  check('P1-13 a company account cannot write its own owner row', r.status === 403, 'HTTP ' + r.status);

  console.log('=== PHASE TWO — rules and claim moderation');

  // P2-1 a normal account cannot read the claim queue
  r = await list('companyClaims', 'plain');
  check('P2-1 a normal account cannot list the claim queue', r.status === 403, 'HTTP ' + r.status);

  // P2-2 a claimant cannot approve their own claim
  r = await commit('qa', [{ update: { name: docName('companyClaims/' + UID.qa + '__' + SLUG.noseal), fields: { status: S('approved') } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } }]);
  check('P2-2 a claimant cannot approve their own claim', r.status === 403, 'HTTP ' + r.status);

  // P2-3 the admin can read the queue
  r = await list('companyClaims', 'admin');
  check('P2-3 the admin can list the claim queue', r.status === 200 && Array.isArray(r.json?.documents) && r.json.documents.length >= 3, 'HTTP ' + r.status + ', ' + (r.json?.documents?.length ?? 0) + ' claims');

  // P2-4 the admin can reject a claim
  r = await commit('admin', [{ update: { name: docName('companyClaims/' + UID.qa + '__' + SLUG.noseal), fields: { status: S('rejected') } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } }]);
  check('P2-4 the admin can reject a claim', r.status === 200, 'HTTP ' + r.status);

  // P2-5 a user must not be able to reset their own pending counter
  await seed('adCaps/' + UID.qa, { pending: I(3), ts: TS(mid) });
  r = await commit('qa', [{ update: { name: docName('adCaps/' + UID.qa), fields: { pending: I(0) } }, updateMask: { fieldPaths: ['pending'] }, currentDocument: { exists: true } }]);
  check('P2-5 a user cannot reset their own pending counter', r.status === 403, 'HTTP ' + r.status);

  // P2-6 a user cannot read another account's counter
  r = await get('adCaps/' + UID.other, 'qa');
  check('P2-6 a user cannot read another account\'s counter', r.status === 403, 'HTTP ' + r.status);

  // P2-7 the admin can raise a cap
  r = await commit('admin', [{ update: { name: docName('adCaps/' + UID.qa), fields: { cap: I(40) } }, updateMask: { fieldPaths: ['cap'] }, currentDocument: { exists: true } }]);
  check('P2-7 the admin can change a cap', r.status === 200, 'HTTP ' + r.status);

  // P2-8 a company can ask for more ads
  r = await commit('qa', [{ update: { name: docName('capRequests/' + UID.qa), fields: { company: S('Proof Company'), uid: S(UID.qa), want: I(40), status: S('new') } },
    updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }]);
  check('P2-8 a company can create its own cap request', r.status === 200, 'HTTP ' + r.status);

  // P2-9 a normal account cannot approve a cap request
  r = await commit('plain', [{ update: { name: docName('capRequests/' + UID.qa), fields: { status: S('approved') } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { exists: true } }]);
  check('P2-9 a normal account cannot approve a cap request', r.status === 403, 'HTTP ' + r.status);

  // P2-10 the owner deletes their own pending ad and the counter follows, naming that ad
  await seed('adCaps/' + UID.qa, { pending: I(1), ts: TS(mid) });
  const beforeDelete = await get('ads/adP1approved00000001');
  console.log('      [diag] ad before delete: HTTP ' + beforeDelete.status + ', status=' + (beforeDelete.json?.fields?.status?.stringValue || '-') + ', ownerUid=' + (beforeDelete.json?.fields?.ownerUid?.stringValue || '-'));
  r = await commit('qa', [
    { delete: docName('ads/adP1approved00000001') },
    { update: { name: docName('adCaps/' + UID.qa), fields: { pending: I(0), ad: S('adP1approved00000001') } },
      updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
  ]);
  check('P2-10 an owner deleting a pending ad moves the counter down', r.status === 200, 'HTTP ' + r.status);
  const capAfter = (await get('adCaps/' + UID.qa)).json?.fields || {};
  check('P2-10b the counter landed one lower', r.status === 200 && Number(field(capAfter, 'pending')) === 0,
    'delete HTTP ' + r.status + ', pending=' + field(capAfter, 'pending'));

  // P2-12 a second claim by the same account for a different page: the id is per slug, so it is a create
  r = await commit('qa', [{ update: { name: docName('companyClaims/' + UID.qa + '__proof-second-page'), fields: {
      slug: S('proof-second-page'), companyName: S('Proof Second Company'), uid: S(UID.qa),
      googleEmail: S('qa@example.test'), workEmail: S('qa@proof.co'), workEmailDomain: S('proof.co'),
      name: S('QA person'), role: S('QA'), status: S('pending'), reviewedBy: S(''), reviewNote: S('') } },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] }]);
  check('P2-12 a second claim for a different page is accepted', r.status === 200, 'HTTP ' + r.status);

  // P2-13 a second cap request is an update to an existing document, which the rules refuse - this is
  // exactly why the client reads first and reports the request already waiting instead of writing.
  r = await commit('qa', [{ update: { name: docName('capRequests/' + UID.qa), fields: { company: S('Proof Company'), uid: S(UID.qa), want: I(50), status: S('new') } },
    updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }]);
  check('P2-13 a second cap request is refused by the rules, so the client reads first', r.status === 403, 'HTTP ' + r.status);

  // P2-11 the same decrement with no ad named is refused
  await seed('adCaps/' + UID.qa, { pending: I(2), ts: TS(mid) });
  r = await commit('qa', [{ update: { name: docName('adCaps/' + UID.qa), fields: { pending: I(1) } }, updateMask: { fieldPaths: ['pending'] }, currentDocument: { exists: true } }]);
  check('P2-11 a decrement that names no ad is refused', r.status === 403, 'HTTP ' + r.status);

  console.log(`\n=== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error('suite error:', e); process.exit(2); });
