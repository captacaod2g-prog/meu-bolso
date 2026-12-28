// Login Google, Firestore (usuarios/{uid}/remedios) e Google Agenda.
import { evento, chaveAgenda, dataLocal } from './calculos.js';
const config = {
  apiKey: 'AIzaSyBJ9XWhLOXjGhc-VV4TNIxzlRzZdFcaNzk',
  authDomain: 'meu-bolso-c00cd.firebaseapp.com',
  projectId: 'meu-bolso-c00cd',
  storageBucket: 'meu-bolso-c00cd.firebasestorage.app',
  messagingSenderId: '790780486014',
  appId: '1:790780486014:web:33eeaab54cf1741c65932f'
};
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export async function iniciarSync(app) { // app: { dados(), gravar(), status(texto, logado) }
  let A, fs, auth, db, usuario = null, parar, token = null, expira = 0, ocupado = false;
  try {
    const [core, a, f] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(SDK + m + '.js')));
    A = a; fs = f;
    const fb = core.initializeApp(config);
    auth = A.getAuth(fb);
    db = fs.initializeFirestore(fb, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) {
    console.warn(e);
    app.status('Sem conexão. Os dados ficam só neste aparelho por enquanto.', null);
    return null;
  }
  const ref = id => fs.doc(db, 'usuarios', usuario.uid, 'remedios', id);
  const falhou = e => { console.error(e); app.status('Erro ao sincronizar. Confira a internet.', usuario); };

  function enviar() {
    if (!usuario) return;
    const d = app.dados();
    for (const id of Object.keys(d.fila)) {
      const x = d.remedios.find(r => r.id === id);
      delete d.fila[id];
      (x ? fs.setDoc(ref(id), x) : fs.deleteDoc(ref(id))).catch(e => { app.dados().fila[id] = 1; app.gravar(); falhou(e); });
    }
    app.gravar();
  }

  A.onAuthStateChanged(auth, u => {
    parar?.(); parar = null; usuario = u;
    if (!u) return app.status('Entre para ver os mesmos remédios no celular e no computador.', null);
    const d = app.dados();
    if (d.dono !== u.uid) {
      // Primeira vez: sobe o que está no aparelho. Outra conta: não mistura.
      if (d.dono) { d.remedios = []; d.fila = {}; d.apagar = []; }
      else d.remedios.forEach(r => d.fila[r.id] = 1);
      d.dono = u.uid;
    }
    app.status(`Sincronizado como ${u.email}`, u);
    enviar();
    parar = fs.onSnapshot(fs.collection(db, 'usuarios', u.uid, 'remedios'), { includeMetadataChanges: true }, s => {
      if (s.empty && s.metadata.fromCache && !s.metadata.hasPendingWrites) return;
      app.dados().remedios = s.docs.map(x => x.data()).filter(r => r.id && r.nome && Array.isArray(r.horas) && Array.isArray(r.dias));
      app.gravar(true);
    }, falhou);
  });

  async function chamar(metodo, url, corpo) {
    const res = await fetch(url, { method: metodo, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
    if (res.ok) return res.status === 204 ? null : res.json();
    const j = await res.json().catch(() => ({}));
    throw Object.assign(new Error(j.error?.message || 'HTTP ' + res.status), { status: res.status });
  }
  const remover = async id => { try { await chamar('DELETE', `${API}/${id}`); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } };

  return {
    enviar,
    entrar: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch(e => app.status(`Não foi possível entrar (${e.code || 'erro'}).`, null)),
    sair: () => { token = null; return A.signOut(auth); },
    conectado: () => !!token && Date.now() < expira,
    // Precisa ser chamado direto de um toque, senão o navegador bloqueia a janela do Google.
    async agenda() {
      if (ocupado) return '';
      ocupado = true;
      try {
        if (!token || Date.now() >= expira) {
          const p = new A.GoogleAuthProvider();
          p.addScope('https://www.googleapis.com/auth/calendar.events');
          if (usuario) p.setCustomParameters({ login_hint: usuario.email });
          const res = await A.signInWithPopup(auth, p);
          token = A.GoogleAuthProvider.credentialFromResult(res)?.accessToken;
          expira = Date.now() + 50 * 60 * 1000;
          if (!token) return 'O Google não liberou a agenda.';
        }
        const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
        for (const id of [...app.dados().apagar]) {
          await remover(id);
          app.dados().apagar = app.dados().apagar.filter(x => x !== id);
          app.gravar();
        }
        for (const { id } of [...app.dados().remedios]) {
          const atual = () => app.dados().remedios.find(r => r.id === id);
          const r = atual();
          if (!r || r.agendaChave === chaveAgenda(r)) continue;
          const chave = chaveAgenda(r), ids = { ...r.agenda };
          const salvar = () => { const x = atual(); if (x) { x.agenda = { ...ids }; app.dados().fila[id] = 1; app.gravar(); } };
          for (const hora of Object.keys(ids)) { await remover(ids[hora]); delete ids[hora]; salvar(); }
          for (const hora of r.horas) {
            const corpo = evento(r, hora, dataLocal(), fuso);
            if (corpo) { ids[hora] = (await chamar('POST', API, corpo)).id; salvar(); }
          }
          const x = atual(); if (x) { x.agendaChave = chave; salvar(); }
        }
        enviar(); app.gravar(true);
        return 'Lembretes atualizados na Google Agenda.';
      } catch (e) {
        console.error(e);
        enviar();
        if (e.status === 401) token = null;
        if (e.status === 403) return 'Falta liberar a Google Agenda: ative a "Google Calendar API" do projeto (veja o passo a passo no LEIA-ME).';
        return 'Não consegui atualizar a agenda (' + (e.code || e.message) + '). Tente de novo.';
      } finally { ocupado = false; }
    }
  };
}
