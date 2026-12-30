import { dosesDoDia, intervalo, dataLocal, chaveAgenda, primeiroDia, linkAgenda } from './calculos.js';
import { iniciarSync } from './sync.js';

const CHAVE = 'meusremedios-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let dados = { remedios: [], fila: {}, apagar: [] };
try { dados = { ...dados, ...JSON.parse(localStorage.getItem(CHAVE)) }; } catch {}
let sync, editando = null, aviso = '', conta = { texto: 'Conectando...', logado: null };

function gravar(redesenhar) {
  try { localStorage.setItem(CHAVE, JSON.stringify(dados)); } catch { alert('Não foi possível salvar neste navegador.'); }
  if (redesenhar) desenhar();
}
function mudou(id) { dados.fila[id] = 1; gravar(true); sync?.enviar(); }

const pendenteAgenda = () => dados.apagar.length > 0 || dados.remedios.some(r => r.agendaChave && r.agendaChave !== chaveAgenda(r));
const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
// Sem o campo "criados" = remédio cadastrado antes desta marcação, com lembretes já feitos.
const criados = r => r.criados || r.horas;
const lembretes = r => r.agendaChave ? '' : r.horas.map(h => {
  const u = linkAgenda(r, h, dataLocal(), fuso), feito = criados(r).includes(h);
  return u ? `<a class="lembrete${feito ? ' criado' : ''}" href="${esc(u)}" target="_blank" rel="noopener" data-remedio="${esc(r.id)}" data-hora="${h}">${feito ? `✓ Lembrete criado ${h}` : `Criar lembrete ${h}`}</a>` : '';
}).join('');

let animar = null; // dose recém-marcada: { chave, de }
let fracaoAtual = 0;
function anel(feitas, total) {
  const para = total ? feitas / total : 0, de = animar ? animar.de : para;
  fracaoAtual = para;
  return total ? `<div class="anel" role="img" aria-label="${feitas} de ${total} doses tomadas"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/><circle class="arco" cx="22" cy="22" r="18" pathLength="100" style="--de:${100 - de * 100};--para:${100 - para * 100}"${para ? '' : ' opacity="0"'}/></svg><b>${feitas}/${total}</b><small>${total === 1 ? 'dose' : 'doses'}</small></div>` : '';
}
// Um toque por vez: mostra sempre o próximo lembrete que falta criar.
function proximoLembrete() {
  const iso = dataLocal();
  const faltam = dados.remedios.filter(r => !r.agendaChave && (!r.fim || r.fim >= iso))
    .flatMap(r => r.horas.filter(h => !criados(r).includes(h)).map(h => ({ r, h, u: linkAgenda(r, h, iso, fuso) }))).filter(x => x.u);
  if (!faltam.length) return '';
  const { r, h, u } = faltam[0];
  return `<div class="card aviso"><h2>${faltam.length === 1 ? 'Falta 1 lembrete no celular' : `Faltam ${faltam.length} lembretes no celular`}</h2><a class="lembrete proximo" href="${esc(u)}" target="_blank" rel="noopener" data-remedio="${esc(r.id)}" data-hora="${h}">Criar: ${esc(r.nome)} às ${h}</a><p class="mut">Salve na Agenda e volte aqui para o próximo.</p></div>`;
}

function desenhar() {
  const iso = dataLocal(), agora = new Date().toTimeString().slice(0, 5);
  const doses = dosesDoDia(dados.remedios, iso), falta = doses.filter(d => !d.feito);
  const prox = falta.find(d => d.hora >= agora);
  const atrasadas = falta.filter(d => d.hora < agora).length;
  const acabando = dados.remedios.filter(r => r.estoque != null && r.estoque <= r.porVez * r.horas.length * 5 && primeiroDia(r, iso));
  $('#hoje').innerHTML = `<div class="painel">
      ${anel(doses.length - falta.length, doses.length)}
      <p>${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div class="sobra">${prox ? prox.hora : doses.length && !falta.length ? 'Tudo certo' : atrasadas ? atrasadas + ' sem marcar' : 'Livre'}</div>
      <p>${prox ? `Próximo: ${esc(prox.r.nome)}` : !doses.length ? 'Nenhuma dose para hoje.' : !falta.length ? 'Todas as doses de hoje marcadas.' : ''}${prox && atrasadas ? ` · ${atrasadas} sem marcar` : ''}</p>
    </div>
    ${pendenteAgenda() ? '<div class="card aviso"><p>Há mudanças que ainda não estão nos lembretes do celular.</p><button type="button" class="ok" data-agenda>Atualizar lembretes</button></div>' : ''}
    ${aviso ? `<p role="status">${esc(aviso)}</p>` : ''}
    <div class="card"><h2>Doses de hoje</h2>${doses.map(d => `<div class="item${d.feito ? ' feito' : d.hora < agora ? ' atrasado' : ''}${animar?.chave === d.r.id + d.hora && d.feito ? ' agora' : ''}">
      <span class="hora">${d.hora}</span><div><strong>${esc(d.r.nome)}</strong><br><span class="mut">${esc([d.r.dose, d.r.obs].filter(Boolean).join(' · '))}</span></div>
      <button type="button" data-tomei="${esc(d.r.id)}" data-hora="${d.hora}" class="${d.feito ? '' : 'ok'}">${d.feito ? 'Desfazer' : 'Tomei'}</button></div>`).join('') || '<p class="mut">Toque no + para cadastrar um remédio.</p>'}</div>
    ${proximoLembrete()}
    ${acabando.length ? `<div class="card aviso"><h2>Estoque acabando</h2>${acabando.map(r => `<p>${esc(r.nome)}: restam ${r.estoque}</p>`).join('')}</div>` : ''}`;
  const nomes = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const br = d => d.split('-').reverse().join('/');
  animar = null;
  $('#lista').innerHTML = `${proximoLembrete()}<div class="card"><h2>Remédios cadastrados</h2>${[...dados.remedios].sort((a, b) => a.nome.localeCompare(b.nome)).map(r => `<div class="item">
    <div><strong>${esc(r.nome)}</strong> <span class="mut">${esc(r.dose)}</span><br><span class="mut">${r.horas.join(', ')} · ${r.dias.length === 7 ? 'todos os dias' : r.dias.map(d => nomes[d]).join(', ')}${r.fim ? ' · até ' + br(r.fim) : ''}${r.estoque != null ? ' · estoque ' + r.estoque : ''}</span><div class="lembretes">${lembretes(r)}</div></div>
    <button type="button" data-editar="${esc(r.id)}">Editar</button></div>`).join('') || '<p class="mut">Nenhum ainda.</p>'}</div>`;
}

function mostrarConta() {
  const a = $('#atalhoConta');
  a.textContent = conta.logado ? 'Sincronizado' : 'Entrar';
  a.classList.toggle('ligado', !!conta.logado);
  $('#conta').innerHTML = `<p class="mut">${esc(conta.texto)}</p>` + (conta.logado === null && !sync ? '' :
    conta.logado ? '<button type="button" id="sair">Sair</button>' : '<button type="button" id="entrar" class="ok">Entrar com Google</button>');
}

async function agenda() {
  if (!sync) { aviso = 'Sem conexão com o Google. Abra o app com internet.'; }
  else { $('#statusAgenda').textContent = 'Enviando...'; aviso = await sync.agenda(); }
  $('#statusAgenda').textContent = aviso;
  desenhar();
}

const form = $('#form');
const campoHora = v => `<span><input type="time" value="${v}" required><button type="button" class="icone" data-tira aria-label="Remover horário">×</button></span>`;
function abrir(r) {
  editando = r?.id || null;
  form.reset(); $('#erro').textContent = '';
  $('#titulo').textContent = r ? 'Editar remédio' : 'Novo remédio';
  for (const c of ['nome', 'dose', 'obs', 'fim']) form[c].value = r?.[c] || '';
  form.inicio.value = r?.inicio || dataLocal();
  form.estoque.value = r?.estoque ?? '';
  form.porVez.value = r?.porVez || 1;
  $('#horas').innerHTML = (r?.horas || ['08:00']).map(campoHora).join('');
  $('#dias').innerHTML = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((l, i) => `<label>${l}<input type="checkbox" value="${i}" ${!r || r.dias.includes(i) ? 'checked' : ''}></label>`).join('');
  $('#excluir').hidden = !r;
  $('#mais').open = !!(r && (r.fim || r.estoque != null || r.obs));
  $('#dlg').showModal();
}

form.addEventListener('invalid', () => { $('#mais').open = true; }, true);
form.onsubmit = e => {
  e.preventDefault();
  const horas = [...new Set([...$('#horas').querySelectorAll('input')].map(i => i.value).filter(Boolean))].sort();
  const dias = [...$('#dias').querySelectorAll('input:checked')].map(i => +i.value);
  const nome = form.nome.value.trim(), fim = form.fim.value;
  const erro = !nome ? 'Escreva o nome.' : !horas.length ? 'Coloque pelo menos um horário.' : !dias.length ? 'Marque pelo menos um dia.' : fim && fim < form.inicio.value ? 'A data final é antes do começo.' : '';
  if (erro) return void ($('#erro').textContent = erro);
  const velho = dados.remedios.find(r => r.id === editando);
  const r = { ...velho, id: editando || crypto.randomUUID(), nome, dose: form.dose.value.trim(), obs: form.obs.value.trim(), horas, dias,
    inicio: form.inicio.value, fim, estoque: form.estoque.value === '' ? null : +form.estoque.value, porVez: +form.porVez.value || 1 };
  // Se mudou o que vai escrito no lembrete, ele precisa ser criado de novo.
  const igual = velho && ['nome', 'dose', 'obs', 'dias', 'inicio', 'fim'].every(c => String(velho[c] ?? '') === String(r[c] ?? ''));
  r.criados = igual ? criados(velho).filter(h => horas.includes(h)) : [];
  dados.remedios = [...dados.remedios.filter(x => x.id !== r.id), r];
  aviso = '';
  $('#dlg').close();
  mudou(r.id);
  if (sync?.conectado()) agenda();
  else document.querySelector('nav [data-tela=lista]').click();
};
$('#excluir').onclick = () => {
  const r = dados.remedios.find(x => x.id === editando);
  if (!r || !confirm(`Excluir ${r.nome}?`)) return;
  dados.apagar.push(...Object.values(r.agenda || {}));
  dados.remedios = dados.remedios.filter(x => x !== r);
  $('#dlg').close();
  mudou(r.id);
  if (sync?.conectado()) agenda();
};
$('#cancelar').onclick = () => $('#dlg').close();
$('#novo').onclick = () => abrir();
$('#maisHora').onclick = () => $('#horas').insertAdjacentHTML('beforeend', campoHora(''));
$('#intervalo').onchange = e => {
  const primeira = $('#horas input')?.value || '08:00';
  if (e.target.value) $('#horas').innerHTML = intervalo(primeira, +e.target.value).map(campoHora).join('');
};

document.addEventListener('click', e => {
  const link = e.target.closest('a.lembrete');
  if (link) {
    const { remedio, hora } = link.dataset;
    // espera o link abrir antes de redesenhar
    setTimeout(() => {
      const r = dados.remedios.find(x => x.id === remedio);
      if (!r || criados(r).includes(hora)) return;
      r.criados = [...criados(r), hora];
      mudou(r.id);
    }, 300);
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tela) {
    document.querySelectorAll('.tela').forEach(t => t.hidden = t.id !== b.dataset.tela);
    document.querySelectorAll('[data-tela]:not(.conta-atalho)').forEach(n => n.classList.toggle('on', n.dataset.tela === b.dataset.tela));
  }
  if ('agenda' in b.dataset) agenda();
  if ('tira' in b.dataset) b.parentElement.remove();
  if (b.dataset.editar) abrir(dados.remedios.find(r => r.id === b.dataset.editar));
  if (b.dataset.tomei) {
    const r = dados.remedios.find(x => x.id === b.dataset.tomei), iso = dataLocal(), hora = b.dataset.hora;
    const feitas = (r.tomadas ||= {})[iso] ||= [];
    const desfaz = feitas.includes(hora);
    r.tomadas[iso] = desfaz ? feitas.filter(h => h !== hora) : [...feitas, hora];
    // guarda só os últimos 60 dias marcados
    Object.keys(r.tomadas).sort().slice(0, -60).forEach(k => delete r.tomadas[k]);
    if (r.estoque != null) r.estoque = Math.max(0, r.estoque + (desfaz ? r.porVez : -r.porVez));
    animar = { chave: r.id + hora, de: fracaoAtual };
    if (!desfaz) navigator.vibrate?.(20);
    mudou(r.id);
  }
  if (b.id === 'entrar') sync?.entrar();
  if (b.id === 'sair') sync?.sair();
  if (b.id === 'exportar') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dados.remedios, null, 2)], { type: 'application/json' }));
    a.download = 'meus-remedios.json'; a.click();
    URL.revokeObjectURL(a.href);
  }
});

desenhar(); mostrarConta();
setInterval(desenhar, 60000);
document.addEventListener('visibilitychange', () => document.hidden || desenhar());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(e => console.warn(e));
iniciarSync({ dados: () => dados, gravar, status: (texto, logado) => { conta = { texto, logado }; mostrarConta(); } })
  .then(s => { sync = s; mostrarConta(); });
