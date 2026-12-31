// Sincronização com o Firebase (login Google + Firestore).
// Sem internet ou sem login o app continua funcionando; as mudanças ficam na fila.
const config = {
  apiKey: 'AIzaSyBJ9XWhLOXjGhc-VV4TNIxzlRzZdFcaNzk',
  authDomain: 'meu-bolso-c00cd.firebaseapp.com',
  projectId: 'meu-bolso-c00cd',
  storageBucket: 'meu-bolso-c00cd.firebasestorage.app',
  messagingSenderId: '790780486014',
  appId: '1:790780486014:web:33eeaab54cf1741c65932f'
};
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';

export const valido = x => x && typeof x.id === 'string' && x.id && typeof x.local === 'string' && Number.isFinite(x.valor) && /^\d{4}-\d{2}-\d{2}$/.test(x.data);

// Anota na fila o que mudou entre a versão salva e a nova.
export function anotar(antes, dados) {
  const fila = dados.fila ||= {};
  const velhos = new Map((antes?.lancamentos || []).map(x => [x.id, JSON.stringify(x)]));
  for (const x of dados.lancamentos) {
    if (velhos.get(x.id) !== JSON.stringify(x)) fila[x.id] = x;
    velhos.delete(x.id);
  }
  for (const id of velhos.keys()) fila[id] = null;
  for (const [c, v] of Object.entries(dados.limites))
    if ((antes?.limites?.[c] || 0) !== v) (dados.filaLimites ||= {})[c] = v;
}

export async function iniciarSync(app) { // app: { dados(), gravar(), status() }
  let auth, fs, db, A, usuario = null, parar = [];
  let enviar = () => {};
  try {
    const [core, a, f] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(SDK + m + '.js')));
    A = a; fs = f;
    const fb = core.initializeApp(config);
    auth = A.getAuth(fb);
    db = fs.initializeFirestore(fb, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) {
    console.warn(e);
    app.status('Sem conexão para sincronizar. Abra o app de novo quando tiver internet.', null);
    return { enviar, entrar() {}, sair() {} };
  }

  const falhou = e => {
    console.error(e);
    const motivos = {
      'permission-denied': 'o servidor negou o acesso. Saia e entre de novo',
      unauthenticated: 'o login expirou. Saia e entre de novo',
      unavailable: 'sem conexão. Envia quando a internet voltar',
      'resource-exhausted': 'o limite diário do Firebase acabou. Tente amanhã'
    };
    app.status(`Não sincronizou: ${motivos[e?.code] || `erro ${e?.code || 'desconhecido'}. Confira a internet`}.`, usuario);
  };
  const itens = () => fs.collection(db, 'usuarios', usuario.uid, 'lancamentos');
  const limites = () => fs.doc(db, 'usuarios', usuario.uid, 'config', 'limites');

  enviar = () => {
    if (!usuario) return;
    const d = app.dados(), fila = d.fila || {}, lim = d.filaLimites;
    d.fila = {}; delete d.filaLimites;
    // Sem await: sem internet o Firestore guarda e envia depois.
    for (const [id, x] of Object.entries(fila)) {
      const ref = fs.doc(itens(), id);
      (x ? fs.setDoc(ref, x) : fs.deleteDoc(ref)).catch(e => { (app.dados().fila ||= {})[id] = x; app.gravar(); falhou(e); });
    }
    if (lim) fs.setDoc(limites(), lim, { merge: true }).catch(e => { app.dados().filaLimites = lim; app.gravar(); falhou(e); });
    app.gravar();
  };

  A.onAuthStateChanged(auth, u => {
    parar.forEach(p => p()); parar = []; usuario = u;
    if (!u) return app.status('Entre para ver os mesmos dados no celular e no computador.', null);
    const d = app.dados();
    if (d.dono !== u.uid) {
      // Primeira vez: sobe o que já está no aparelho. Outra conta: não mistura os dados.
      if (d.dono) { d.lancamentos = []; d.limites = {}; d.fila = {}; delete d.filaLimites; }
      else anotar(null, d);
      d.dono = u.uid;
      app.gravar(true);
    }
    app.status(`Sincronizado como ${u.email}`, u);
    enviar();
    parar.push(fs.onSnapshot(itens(), { includeMetadataChanges: true }, s => {
      // Cache ainda vazio não pode apagar o que está no aparelho.
      if (s.empty && s.metadata.fromCache && !s.metadata.hasPendingWrites) return;
      app.dados().lancamentos = s.docs.map(x => x.data()).filter(valido);
      app.gravar(true);
    }, falhou));
    parar.push(fs.onSnapshot(limites(), s => {
      if (!s.exists()) return;
      app.dados().limites = Object.fromEntries(Object.entries(s.data()).filter(([, v]) => Number.isFinite(v)));
      app.gravar(true);
    }, falhou));
  });

  return {
    enviar,
    entrar: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch(e => { console.error(e); app.status(`Não foi possível entrar (${e.code || 'erro'}).`, null); }),
    sair: () => A.signOut(auth)
  };
}
