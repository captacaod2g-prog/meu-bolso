import { CATEGORIAS, soma, reais, paraCentavos, mesAnterior, agrupar, gastosDoMes, dicas, lerNota, vencimentos, pendentes, ultimoNoLocal, diaSemBanco } from './calculos.js';
import { lerExtrato, ehFatura } from './extrato.js';
import { lerPDF } from './pdf.js';
import { iniciarSync, anotar } from './sync.js';

const CHAVE = 'meubolso-v1';
const INICIO = '2027-01'; // o gráfico de meses começa quando o uso começou
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hoje = () => new Date().toLocaleDateString('sv-SE');

let dados = { lancamentos: [], limites: {} };
try { dados = JSON.parse(localStorage.getItem(CHAVE)) || dados; } catch {}
let mes = hoje().slice(0, 7), editando = null;

let busca = '', categoriaManual = false;

// Feriados nacionais (BrasilAPI), guardados no aparelho para funcionar sem internet.
const feriados = {}, pedidos = new Set();
function feriadosDe(ano) {
  if (!feriados[ano]) try { feriados[ano] = JSON.parse(localStorage.getItem('feriados-' + ano)); } catch {}
  if (!feriados[ano] && !pedidos.has(ano)) {
    pedidos.add(ano);
    fetch(`https://brasilapi.com.br/api/feriados/v1/${ano}`)
      .then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)))
      .then(l => {
        if (!Array.isArray(l)) return;
        feriados[ano] = l;
        try { localStorage.setItem('feriados-' + ano, JSON.stringify(l)); } catch {}
        desenharFuturos();
      })
      .catch(e => console.warn('Feriados indisponíveis', e));
  }
  return feriados[ano] || [];
}

let sync, conta = { texto: 'Conectando...', logado: null };

function gravar(redesenhar) {
  try { localStorage.setItem(CHAVE, JSON.stringify(dados)); }
  catch { alert('Não foi possível salvar neste navegador.'); }
  if (redesenhar) desenhar();
}
function salvar() {
  let antes;
  try { antes = JSON.parse(localStorage.getItem(CHAVE)); } catch {}
  anotar(antes, dados);
  gravar(true);
  sync?.enviar();
}
function mostrarConta() {
  const atalho = $('#atalhoConta');
  atalho.textContent = conta.logado ? 'Sincronizado' : 'Entrar';
  atalho.classList.toggle('ligado', !!conta.logado);
  $('#conta').innerHTML = `<p class="mut">${esc(conta.texto)}</p>` + (conta.logado === null ? '' :
    conta.logado ? '<button id="sair">Sair</button>' : '<button id="entrar" class="ok">Entrar com Google</button>');
}

const barra = (nome, valor, max, extra = '', estourou = false, cor = '') =>
  `<div class="barra"${cor ? ` style="--c:${cor}"` : ''}><div><span>${esc(nome)}</span><span>${reais(valor)}${extra}</span></div><i><b class="${estourou ? 'estourou' : ''}" style="width:${Math.min(100, valor / (max || 1) * 100)}%"></b></i></div>`;
const card = (t, h) => `<div class="card"><h2>${t}</h2>${h || '<p class="mut">Nada por aqui ainda.</p>'}</div>`;

function cardMeta(sobra, rec) {
  const meta = dados.limites._meta;
  if (!meta) return card('Meta de economia', '<p class="mut">Quanto você quer que sobre por mês?</p><button data-tela="ajustes">Definir meta</button>');
  const falta = meta - sobra;
  const texto = !rec ? 'Lance sua renda do mês para acompanhar.' : falta <= 0 ? 'Meta batida neste mês.' : `Faltam ${reais(falta)} para a meta.`;
  return card('Meta de economia', barra(`Meta de ${reais(meta)}`, Math.max(0, sobra), meta, '', false, 'var(--bom)') + `<p class="${rec && falta <= 0 ? 'bom' : 'mut'}">${texto}</p>`);
}

function desenhar() {
  const [a, m] = mes.split('-');
  $('#mes').textContent = new Date(a, m - 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const g = gastosDoMes(dados, mes), total = soma(g);
  const rec = soma(dados.lancamentos.filter(x => x.tipo === 'receita' && x.data.startsWith(mes)));
  const meses = [5, 4, 3, 2, 1, 0].map(n => mesAnterior(mes, n)).filter(k => k >= INICIO).map(k => [k, soma(gastosDoMes(dados, k))]);
  const max = Math.max(...meses.map(x => x[1]));

  const aPagar = soma(pendentes(dados, mes, hoje().slice(0, 7)).map(v => v.conta)), prevista = rec - total - aPagar;
  const base = Math.max(rec, total + aPagar) || 1;
  const fatia = (v, c) => `<i style="width:${v / base * 100}%;background:${c}"></i>`;
  const item = (nome, v, c) => `<span style="--c:${c}">${nome}<b>${reais(v)}</b></span>`;
  $('#resumo').innerHTML = `<div class="painel">
    <p>${aPagar ? 'Sobra prevista no mês' : 'Sobrou no mês'}</p>
    <div class="sobra">${reais(prevista)}</div>
    <div class="fatias">${fatia(total, '#f08d76')}${fatia(aPagar, '#f2b22e')}${fatia(Math.max(0, prevista), '#6ccf9d')}</div>
    <div class="legenda">${item('Entrou', rec, '#fff')}${item('Gastei', total, '#f08d76')}${aPagar ? item('A pagar', aPagar, '#f2b22e') + item('Na conta hoje', rec - total, '#6ccf9d') : ''}</div>
  </div><div class="grade">`
    + cardMeta(prevista, rec)
    + card('Para onde foi o dinheiro', agrupar(g, 'categoria').map(c => {
      const lim = dados.limites[c.nome];
      return barra(c.nome, c.total, lim || total, lim ? ` de ${reais(lim)}` : ` · ${Math.round(c.total / total * 100)}%`, lim && c.total > lim, corDe(c.nome));
    }).join(''))
    + card('Lugares onde mais gasto', agrupar(g, 'local').slice(0, 5).map((l, _, t) => barra(`${l.nome} (${l.vezes}x)`, l.total, t[0].total)).join(''))
    + (meses.length ? card('Mês a mês', `<ol class="colunas">${meses.map(([k, v]) => `<li${k === mes ? ' class="atual"' : ''} title="${k.slice(5)}/${k.slice(0, 4)}: ${reais(v)}"><span>${v ? Math.round(v / 100).toLocaleString('pt-BR') : '–'}</span><i><b style="height:${v ? Math.max(4, v / max * 100) : 0}%"></b></i><small>${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][k.slice(5) - 1]}</small></li>`).join('')}</ol><p class="mut">Gastos em reais</p>`) : '') + '</div>';

  if (!$('#busca')) $('#lancamentos').innerHTML = '<div class="acoes"><button class="importar ok">Importar extrato do banco</button></div><input id="busca" type="search" placeholder="Buscar por nome ou categoria" aria-label="Buscar nos gastos"><div id="listaGastos"></div>';
  desenharLista();

  desenharFuturos();

  $('#dicas').innerHTML = card('Onde dá para economizar', dicas(dados, mes).map(d => `<p>${esc(d)}</p>`).join(''))
    + card('Regra 50/30/20', `<p class="mut">Guia simples: 50% da renda para necessidades, 30% para desejos e 20% para guardar ou quitar dívidas.</p>${rec ? `<p>Para sua renda deste mês: ${reais(rec * .5)} · ${reais(rec * .3)} · ${reais(rec * .2)}</p>` : '<p>Lance sua renda para ver os valores.</p>'}`);

  // Não redesenha os ajustes enquanto um limite está sendo digitado.
  if (!document.activeElement?.dataset.limite) $('#ajustes').innerHTML = card('Sincronização', '<div id="conta"></div>') + card('Extrato do banco', '<p class="mut">Aceita arquivos OFX, CSV ou PDF do extrato da conta.</p><button class="importar">Importar extrato</button>') + card('Meta de economia por mês', `<label>Quanto quero que sobre (R$)<input inputmode="decimal" data-limite="_meta" placeholder="sem meta" value="${dados.limites._meta ? (dados.limites._meta / 100).toFixed(2).replace('.', ',') : ''}"></label>`) + card('Limite mensal por categoria', CATEGORIAS.map(c =>
    `<label>${c}<input inputmode="decimal" data-limite="${c}" placeholder="sem limite" value="${dados.limites[c] ? (dados.limites[c] / 100).toFixed(2).replace('.', ',') : ''}"></label>`).join(''))
    + card('Seus dados', `<p class="mut">Ficam neste aparelho e, se você entrar com Google, também no Firebase. Faça backup de vez em quando.</p>
      <p><button id="backup">Baixar backup</button> <button id="csv">Exportar planilha (CSV)</button></p>
      <label>Restaurar backup<input type="file" id="restaurar" accept=".json"></label>`);
  mostrarConta();
}

function desenharLista() {
  const limpo = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const q = limpo(busca.trim());
  const doMes = dados.lancamentos.filter(x => x.tipo !== 'conta' && x.data.startsWith(mes))
    .filter(x => !q || limpo(`${x.local} ${x.tipo === 'receita' ? 'Receita' : x.categoria}`).includes(q))
    .sort((x, y) => y.data.localeCompare(x.data));
  const dias = [...new Set(doMes.map(x => x.data))];
  const nomeDia = d => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const linha = x => `<div class="item">
    <i class="marca" style="--c:${x.tipo === 'receita' ? 'var(--bom)' : corDe(x.categoria)}" aria-hidden="true"></i>
    <div><strong>${esc(x.local)}</strong><div class="mut">${x.tipo === 'receita' ? 'Receita' : esc(x.categoria)}</div></div>
    <span class="${x.tipo === 'receita' ? 'bom' : ''}">${reais(x.valor)}</span>
    <button data-editar="${esc(x.id)}" class="icone" aria-label="Editar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button><button data-apagar="${esc(x.id)}" class="icone" aria-label="Apagar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button></div>`;
  $('#listaGastos').innerHTML = card(q ? `Encontrados no mês: ${doMes.length}` : 'Lançamentos do mês', dias.map(d => {
    const itens = doMes.filter(x => x.data === d), gasto = soma(itens.filter(x => x.tipo !== 'receita'));
    return `<h3 class="dia"><span>${esc(nomeDia(d))}</span><span>${gasto ? reais(gasto) : ''}</span></h3>${itens.map(linha).join('')}`;
  }).join(''));
}

// A mesma categoria tem sempre a mesma cor, na lista e no resumo.
const CORES = ['#2a8c82', '#d9822b', '#5b6fd6', '#c2557a', '#6a9a2d', '#8b62c9', '#c9a227', '#3b8fc4', '#b4593f', '#6b7f88'];
const corDe = c => CORES[Math.max(0, CATEGORIAS.indexOf(c)) % CORES.length];

const dataBr = d => d.split('-').reverse().join('/');
function desenharFuturos() {
  const atual = hoje().slice(0, 7);
  const doMes = vencimentos(dados, mes);
  // No mês atual, mostra também o que ficou sem pagar nos meses anteriores.
  const atrasadas = [];
  if (mes === atual) for (let n = 24; n > 0; n--) atrasadas.push(...vencimentos(dados, mesAnterior(mes, n)).filter(v => !v.paga));
  const lista = [...atrasadas, ...doMes];
  const falta = soma(lista.filter(v => !v.paga).map(v => v.conta));
  const aviso = v => {
    const d = !v.paga && diaSemBanco(v.data, feriadosDe(v.data.slice(0, 4)));
    return d ? `<div class="mut">Cai em ${esc(d)}</div>` : '';
  };
  const linha = v => `<div class="item"><div><strong>${esc(v.conta.local)}</strong>
    <div class="mut">${dataBr(v.data)}${v.conta.parcelas ? ` · parcela ${Number(v.numero)}/${Number(v.conta.parcelas)}` : ' · todo mês'}</div>
    <div class="mut ${v.paga ? 'bom' : v.data <= hoje() ? 'ruim' : ''}">${v.paga ? 'Pago' : v.data < hoje() ? 'Atrasado' : v.data === hoje() ? 'Vence hoje' : 'A pagar'}</div>${aviso(v)}</div>
    <span>${reais(v.paga ? v.paga.valor : v.conta.valor)}</span>
    ${v.paga ? `<button data-despagar="${esc(v.id)}">Desfazer</button>` : `<button data-pagar="${esc(v.id)}" data-conta="${esc(v.conta.id)}">Paguei</button>`}</div>`;
  const contas = dados.lancamentos.filter(x => x.tipo === 'conta');
  $('#futuros').innerHTML = `<p><button id="novaConta" class="ok">+ Nova conta futura</button></p>
    <div class="card"><div class="mut">Falta pagar</div><div class="num ruim">${reais(falta)}</div></div>`
    + card('Vencimentos do mês', lista.map(linha).join(''))
    + card('Próximos 6 meses', [1, 2, 3, 4, 5, 6].map(n => mesAnterior(mes, -n)).map(k => `<div class="item"><div>${k.slice(5)}/${k.slice(0, 4)}</div><span>${reais(soma(vencimentos(dados, k).filter(v => !v.paga).map(v => v.conta)))}</span></div>`).join(''))
    + card('Minhas contas', contas.map(c => `<div class="item"><div><strong>${esc(c.local)}</strong><div class="mut">${reais(c.valor)} · dia ${Number(c.data.slice(8))}</div></div>
      <button data-conta-editar="${esc(c.id)}" class="icone" aria-label="Editar conta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button><button data-conta-apagar="${esc(c.id)}" class="icone" aria-label="Apagar conta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button></div>`).join(''));
}

let pagando = null;
function abrirPagar(conta, id) {
  pagando = { conta, id };
  const f = $('#formPagar');
  f.reset();
  $('#tituloPagar').textContent = `Pagar ${conta.local}`;
  $('#statusPagar').textContent = '';
  f.valor.value = (conta.valor / 100).toFixed(2).replace('.', ',');
  f.data.value = hoje();
  $('#dlgPagar').showModal();
}
$('#cancelarPagar').onclick = () => $('#dlgPagar').close();
$('#formPagar').onsubmit = e => {
  e.preventDefault();
  const f = e.target, pago = paraCentavos(f.valor.value), { conta, id } = pagando;
  if (!pago) { $('#statusPagar').textContent = 'Informe um valor maior que zero.'; return; }
  $('#dlgPagar').close();
  if (dados.lancamentos.some(x => x.id === id)) return;
  dados.lancamentos = dados.lancamentos.concat({ id, tipo: 'gasto', valor: pago, local: conta.local, data: f.data.value, categoria: conta.categoria, nivel: 'essencial' });
  salvar();
};

let contaEditando = null;
function abrirConta(c) {
  contaEditando = c?.id || null;
  const f = $('#formConta');
  f.reset();
  $('#tituloConta').textContent = c ? 'Editar conta' : 'Nova conta futura';
  $('#statusConta').textContent = '';
  f.data.value = hoje();
  f.categoria.value = 'Contas';
  if (c) {
    for (const k of ['local', 'data', 'parcelas', 'inicial', 'categoria']) f[k].value = c[k];
    f.valor.value = (c.valor / 100).toFixed(2).replace('.', ',');
  }
  $('#dlgConta').showModal();
}

function abrir(x) {
  editando = x?.id || null;
  categoriaManual = false;
  const f = $('#form');
  f.reset();
  $('#titulo').textContent = x ? 'Editar lançamento' : 'Novo lançamento';
  $('#status').textContent = ''; $('#det').hidden = true;
  f.data.value = hoje();
  if (x) for (const k of ['tipo', 'local', 'data', 'categoria', 'nivel']) f[k].value = x[k];
  if (x) f.valor.value = (x.valor / 100).toFixed(2).replace('.', ',');
  ajustarTipo();
  $('#dlg').showModal();
}
function repetirCategoria() {
  const f = $('#form');
  if (editando || categoriaManual) return;
  const x = ultimoNoLocal(dados, f.local.value);
  if (x) { f.categoria.value = x.categoria; f.nivel.value = x.nivel; }
}
const ajustarTipo = () => document.querySelectorAll('.so-gasto').forEach(e => e.hidden = $('#form').tipo.value === 'receita');

function baixar(nome, conteudo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo]));
  a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Foto em tamanho menor, cinza e com contraste: o OCR lê melhor e mais rápido.
async function preparar(arquivo) {
  const img = await createImageBitmap(arquivo);
  const k = Math.min(1, 1800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k;
  const ctx = c.getContext('2d');
  ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

let leitura = 0; // ignora o resultado se a janela foi fechada ou outra foto escolhida
async function escanear(arquivo) {
  const minha = ++leitura, st = $('#status');
  st.textContent = 'Lendo a notinha...';
  let w;
  try {
    const base = new URL('vendor/', location.href).href;
    w = await Tesseract.createWorker('por', 1, {
      workerPath: base + 'worker.min.js', corePath: base + 'core', langPath: base + 'lang',
      logger: p => { if (minha === leitura && p.status === 'recognizing text') st.textContent = `Lendo... ${Math.round(p.progress * 100)}%`; }
    });
    const { data } = await w.recognize(await preparar(arquivo));
    if (minha !== leitura) return;
    const n = lerNota(data.text), f = $('#form');
    if (n.valor) f.valor.value = (n.valor / 100).toFixed(2).replace('.', ',');
    if (n.data) f.data.value = n.data;
    if (n.local) f.local.value = n.local;
    if (!categoriaManual) f.categoria.value = n.categoria;
    repetirCategoria();
    $('#texto').textContent = data.text; $('#det').hidden = false;
    st.textContent = n.valor ? 'Pronto! Confira os dados antes de salvar.' : 'Não achei o total. Digite o valor ou tente uma foto mais nítida.';
  } catch (e) {
    console.error(e);
    if (minha === leitura) st.textContent = 'Não consegui ler a foto. Preencha manualmente.';
  } finally { await w?.terminate(); }
}

$('#form').categoria.innerHTML = CATEGORIAS.map(c => `<option>${c}</option>`).join('');
$('#form').addEventListener('change', e => {
  if (e.target.name === 'tipo') ajustarTipo();
  if (e.target.name === 'categoria' || e.target.name === 'nivel') categoriaManual = true;
});
$('#form').local.oninput = repetirCategoria;
document.addEventListener('input', e => { if (e.target.id === 'busca') { busca = e.target.value; desenharLista(); } });
$('#formConta').categoria.innerHTML = $('#form').categoria.innerHTML;
$('#cancelarConta').onclick = () => $('#dlgConta').close();
$('#formConta').onsubmit = e => {
  e.preventDefault();
  const f = e.target, valor = paraCentavos(f.valor.value), parcelas = Number(f.parcelas.value), inicial = Number(f.inicial.value);
  if (!valor) { $('#statusConta').textContent = 'Informe um valor maior que zero.'; return; }
  if (parcelas && inicial > parcelas) { $('#statusConta').textContent = 'A próxima parcela não pode passar do total.'; return; }
  const c = { id: contaEditando || Date.now().toString(36) + Math.random().toString(36).slice(2), tipo: 'conta', valor, local: f.local.value.trim(), data: f.data.value, parcelas, inicial, categoria: f.categoria.value, nivel: 'essencial' };
  dados.lancamentos = dados.lancamentos.filter(y => y.id !== c.id).concat(c);
  $('#dlgConta').close(); salvar();
};
$('#foto').onchange = e => { const a = e.target.files[0]; e.target.value = ''; if (a) escanear(a); };
$('#novo').onclick = () => abrir();

// Extrato: lê o arquivo, mostra para conferir e só então salva.
let textoExtrato = '', itensExtrato = [];
function mostrarExtrato() {
  itensExtrato = lerExtrato(textoExtrato, dados, $('#cartao').checked);
  const n = itensExtrato.length;
  $('#statusExtrato').textContent = n ? `${n} ${n === 1 ? 'lançamento encontrado' : 'lançamentos encontrados'}. Desmarque o que não quiser.` : 'Não reconheci o arquivo. Se for PDF, use o extrato da conta; ou baixe em OFX ou CSV.';
  $('#listaExtrato').innerHTML = itensExtrato.map(({ item: x, aviso }, i) => `<label class="item linha">
    <input type="checkbox" data-i="${i}" ${aviso ? '' : 'checked'} ${aviso === 'Já importado' ? 'disabled' : ''}>
    <div><strong>${esc(x.local)}</strong><div class="mut">${x.data.split('-').reverse().join('/')}${x.tipo === 'receita' ? ' · Entrada' : ''}</div>${x.tipo === 'gasto' && aviso !== 'Já importado' ? `<select class="cat" data-cat="${i}" aria-label="Categoria de ${esc(x.local)}">${CATEGORIAS.map(c => `<option${c === x.categoria ? ' selected' : ''}>${c}</option>`).join('')}</select>` : ''}${aviso ? `<div class="mut ruim">${esc(aviso)}</div>` : ''}</div>
    <span class="${x.tipo === 'receita' ? 'bom' : ''}">${reais(x.valor)}</span></label>`).join('');
}
$('#arquivoExtrato').onchange = async e => {
  const a = e.target.files[0]; e.target.value = '';
  if (!a) return;
  const bytes = await a.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-') {
    try { textoExtrato = await lerPDF(new Uint8Array(bytes)); }
    catch (erro) { console.error(erro); alert('Não consegui abrir o PDF. Confira a senha ou baixe o extrato de novo.'); return; }
  } else {
    try { textoExtrato = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { textoExtrato = new TextDecoder('windows-1252').decode(bytes); }
  }
  textoExtrato = textoExtrato.replace(/^\uFEFF/, '');
  $('#cartao').checked = ehFatura(textoExtrato);
  mostrarExtrato();
  $('#dlgExtrato').showModal();
};
$('#cartao').onchange = mostrarExtrato;
$('#cancelarExtrato').onclick = () => $('#dlgExtrato').close();
$('#formExtrato').onsubmit = e => {
  e.preventDefault();
  const novos = [...document.querySelectorAll('#listaExtrato [data-i]:checked')].map(c => itensExtrato[c.dataset.i].item);
  $('#dlgExtrato').close();
  if (!novos.length) return;
  dados.lancamentos = dados.lancamentos.concat(novos);
  mes = novos.map(x => x.data).sort().at(-1).slice(0, 7);
  salvar();
};
$('#cancelar').onclick = () => $('#dlg').close();
$('#dlg').onclose = () => leitura++;
$('#ant').onclick = () => { mes = mesAnterior(mes); desenhar(); };
$('#prox').onclick = () => { mes = mesAnterior(mes, -1); desenhar(); };

$('#form').onsubmit = e => {
  e.preventDefault();
  const f = e.target, valor = paraCentavos(f.valor.value);
  if (!valor) { $('#status').textContent = 'Informe um valor maior que zero.'; return; }
  const x = { id: editando || Date.now().toString(36) + Math.random().toString(36).slice(2), tipo: f.tipo.value, valor, local: f.local.value.trim(), data: f.data.value, categoria: f.categoria.value, nivel: f.nivel.value };
  dados.lancamentos = dados.lancamentos.filter(y => y.id !== x.id).concat(x);
  mes = x.data.slice(0, 7);
  $('#dlg').close(); salvar();
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.classList.contains('importar')) $('#arquivoExtrato').click();
  if (b.dataset.tela) {
    document.querySelectorAll('.tela').forEach(s => s.hidden = s.id !== b.dataset.tela);
    document.querySelectorAll('nav [data-tela]').forEach(n => n.classList.toggle('on', n === b));
  }
  if (b.dataset.editar) abrir(dados.lancamentos.find(x => x.id === b.dataset.editar));
  if (b.dataset.apagar && confirm('Apagar este lançamento?')) { dados.lancamentos = dados.lancamentos.filter(x => x.id !== b.dataset.apagar); salvar(); }
  if (b.id === 'novaConta') abrirConta();
  if (b.dataset.contaEditar) abrirConta(dados.lancamentos.find(x => x.id === b.dataset.contaEditar));
  if (b.dataset.contaApagar && confirm('Apagar esta conta? Os pagamentos já feitos continuam nos gastos.')) { dados.lancamentos = dados.lancamentos.filter(x => x.id !== b.dataset.contaApagar); salvar(); }
  if (b.dataset.pagar) {
    const c = dados.lancamentos.find(x => x.id === b.dataset.conta);
    if (c && !dados.lancamentos.some(x => x.id === b.dataset.pagar)) abrirPagar(c, b.dataset.pagar);
  }
  if (b.dataset.despagar && confirm('Desfazer o pagamento? O gasto será removido.')) { dados.lancamentos = dados.lancamentos.filter(x => x.id !== b.dataset.despagar); salvar(); }
  if (b.id === 'entrar') sync?.entrar();
  if (b.id === 'sair') sync?.sair();
  if (b.id === 'backup') baixar(`meu-bolso-${hoje()}.json`, JSON.stringify(dados));
  if (b.id === 'csv') {
    const cel = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    baixar(`meu-bolso-${hoje()}.csv`, '\ufeff' + ['Data;Tipo;Local;Categoria;Nível;Valor', ...dados.lancamentos.filter(x => x.tipo !== 'conta').map(x =>
      [x.data, x.tipo, x.local, x.tipo === 'gasto' ? x.categoria : '', x.tipo === 'gasto' ? x.nivel : '', (x.valor / 100).toFixed(2).replace('.', ',')].map(cel).join(';'))].join('\n'));
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.cat) {
    // vale também para as outras compras no mesmo lugar
    const { local } = itensExtrato[t.dataset.cat].item;
    document.querySelectorAll('#listaExtrato [data-cat]').forEach(s => {
      const x = itensExtrato[s.dataset.cat].item;
      if (x.local === local) x.categoria = s.value = t.value;
    });
  }
  if (t.dataset.limite) { dados.limites[t.dataset.limite] = paraCentavos(t.value); t.blur(); salvar(); }
  if (t.id === 'restaurar' && t.files[0]) {
    try {
      const n = JSON.parse(await t.files[0].text());
      const ok = Array.isArray(n.lancamentos) && n.lancamentos.every(x => x.id && x.local !== undefined && Number.isFinite(x.valor) && /^\d{4}-\d{2}-\d{2}$/.test(x.data));
      if (!ok) throw new Error('formato');
      if (confirm('Substituir os dados atuais pelo backup?')) { dados = { ...dados, lancamentos: n.lancamentos, limites: n.limites || {} }; salvar(); }
    } catch { alert('Arquivo de backup inválido.'); }
  }
});

navigator.serviceWorker?.register('sw.js');
desenhar();
iniciarSync({
  dados: () => dados,
  gravar,
  status: (texto, u) => { conta = { texto, logado: u ? true : /conexão/.test(texto) ? null : false }; mostrarConta(); }
}).then(s => sync = s);
