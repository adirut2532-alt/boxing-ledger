// --- CLOUD SYNC (loaded only after the person opens the cloud panel or is already signed in) ---
// The phone's own copy stays the working copy; this module keeps it and Firestore equal.
// Every record carries `u` (when it last changed); the newer one wins, deletions included.
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
const [{ initializeApp }, authSdk, storeSdk] = await Promise.all([
  import(`${SDK}/firebase-app.js`),
  import(`${SDK}/firebase-auth.js`),
  import(`${SDK}/firebase-firestore.js`)
]);

// A Firebase web config is public by design; access is decided by firestore.rules.
const app = initializeApp({
  apiKey: 'AIzaSyDDoBPoH2UV1JZhVehNyvLgSEkuqhJ_8UM',
  authDomain: 'boxing-ledger.firebaseapp.com',
  projectId: 'boxing-ledger',
  appId: '1:35374646177:web:003eaab6aa48813cee81e0'
});
const auth = authSdk.getAuth(app);
const db = storeSdk.getFirestore(app);
auth.languageCode = 'th';

// Records are grouped into one document per creation month: opening the app reads a
// handful of documents, and a record never moves when its date is edited.
function partOf(key) {
  if (key.startsWith('c:')) return 'channels';
  const stamp = /^t:t-(\d{13})$/.exec(key);
  return stamp ? new Date(Number(stamp[1])).toISOString().slice(0, 7) : 'misc';
}

const ERRORS = {
  'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/wrong-password': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/user-not-found': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
  'auth/missing-password': 'กรุณากรอกรหัสผ่าน',
  'auth/weak-password': 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัว',
  'auth/password-does-not-meet-requirements': 'รหัสผ่านสั้นหรือเดาง่ายเกินไป',
  'auth/email-already-in-use': 'อีเมลนี้มีบัญชีแล้ว ให้กดเข้าสู่ระบบแทน',
  'auth/too-many-requests': 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่',
  'auth/network-request-failed': 'ต่อเน็ตไม่ได้ ลองใหม่เมื่อมีสัญญาณ',
  'permission-denied': 'คลาวด์ไม่อนุญาตให้บันทึก ลองออกจากระบบแล้วเข้าใหม่',
  'resource-exhausted': 'ใช้โควตาฟรีของวันนี้ครบแล้ว จะซิงก์ต่อพรุ่งนี้'
};
export const explain = e => ERRORS[e && e.code] || `ทำรายการไม่สำเร็จ (${(e && e.code) || 'ไม่ทราบสาเหตุ'})`;

export const signUp = (email, password) => authSdk.createUserWithEmailAndPassword(auth, email, password);
export const signIn = (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password);
export const resetPassword = email => authSdk.sendPasswordResetEmail(auth, email);
export const signOut = () => authSdk.signOut(auth);

// host: { local(), link(uid, remote), apply(pulls), reconcile(local, remote), status(name, detail), user(user) }
let host = null, user = null, stopListening = null, timer = null;
let remote = new Map(), serverSeen = false, sending = false, linking = false, blocked = null;

export function start(h) {
  host = h;
  authSdk.onAuthStateChanged(auth, next => {
    if (stopListening) stopListening();
    stopListening = null;
    user = next;
    remote = new Map();
    serverSeen = false; sending = false; linking = false; blocked = null;
    host.user(next ? { uid: next.uid, email: next.email } : null);
    if (next) listen(next.uid);
  });
  addEventListener('online', () => { blocked = null; reportStatus(); sync(); });
  addEventListener('offline', reportStatus);
}

function listen(uid) {
  reportStatus();
  stopListening = storeSdk.onSnapshot(
    storeSdk.collection(db, 'users', uid, 'ledger'),
    { includeMetadataChanges: true },
    snap => {
      const next = new Map();
      snap.forEach(part => {
        for (const [key, text] of Object.entries(part.data().r || {})) next.set(key, JSON.parse(text));
      });
      remote = next;
      sending = snap.metadata.hasPendingWrites;
      // Before the server has answered, "nothing there" means "not known yet", never "empty".
      if (!snap.metadata.fromCache) serverSeen = true;
      sync();
    },
    e => { blocked = e; reportStatus(); }
  );
}

// Called after every save on this device.
export function changed() {
  blocked = null;
  clearTimeout(timer);
  timer = setTimeout(sync, 300);
}

async function sync() {
  if (!user || !serverSeen || linking) return reportStatus();
  const uid = user.uid;
  linking = true;
  let linked = false;
  try { linked = await host.link(uid, remote); } finally { linking = false; }
  if (!user || user.uid !== uid) return;
  if (!linked) return signOut();

  const { pull, push } = host.reconcile(host.local(), remote);
  if (pull.length) host.apply(pull);
  if (push.length && !blocked) send(uid, push);
  reportStatus();
}

function send(uid, push) {
  const parts = new Map();
  for (const [key, record] of push) {
    const part = partOf(key);
    if (!parts.has(part)) parts.set(part, {});
    parts.get(part)[key] = JSON.stringify(record);
    remote.set(key, record); // do not send the same change twice while it is on its way
  }
  sending = true;
  for (const [part, r] of parts) {
    storeSdk.setDoc(storeSdk.doc(db, 'users', uid, 'ledger', part), { r }, { merge: true })
      .catch(e => { blocked = e; reportStatus(); }); // stays on the phone; retried on the next change or reopen
  }
}

function reportStatus() {
  if (!host || !user) return;
  if (blocked) return host.status('error', explain(blocked));
  if (!navigator.onLine) return host.status('offline');
  if (!serverSeen) return host.status('connecting');
  host.status(sending ? 'sending' : 'synced');
}
