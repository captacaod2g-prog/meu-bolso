// Leitura de extrato bancário (OFX ou CSV), feita no próprio aparelho.
import { paraCentavos, ultimoNoLocal } from './calculos.js';

const limpo = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function dataISO(s) {
  s = String(s).trim();
  let m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) { const b = s.match(/^(\d{2})\/(\d{2})\/(\d{4}|\d{2})/); if (b) m = [0, b[3].length === 2 ? '20' + b[3] : b[3], b[2], b[1]]; }
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// Aceita 1.234,56 e 1234.56, com sinal, "-" no fim, parênteses ou D (débito).
function numero(s) {
  s = String(s).trim();
  const negativo = /^-|^\(|-$|\sD$|^R\$\s*-/i.test(s);
  return (negativo ? -1 : 1) * paraCentavos(s);
}

function separar(linha, sep) {
  const r = ['']; let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') { if (aspas && linha[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else aspas = !aspas; }
    else if (c === sep && !aspas) r.push('');
    else r[r.length - 1] += c;
  }
  return r.map(x => x.trim());
}

function lerOFX(texto) {
  return texto.split(/<STMTTRN>/i).slice(1).map(b => {
    const campo = t => (b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1] || '').trim();
    const v = campo('TRNAMT');
    return { data: dataISO(campo('DTPOSTED')), valor: Math.round(Number(v.replace(',', '.')) * 100),
      local: campo('MEMO') || campo('NAME'), ref: campo('FITID') };
  });
}

function lerCSV(texto) {
  const linhas = texto.split(/\r?\n/).filter(l => l.trim());
  for (let i = 0; i < Math.min(linhas.length, 20); i++) {
    for (const sep of [';', ',', '\t']) {
      const c = separar(linhas[i], sep).map(limpo);
      const data = c.findIndex(x => /^(data|date)/.test(x));
      const valor = c.findIndex(x => /^(valor|amount|quantia)/.test(x));
      let local = c.findIndex(x => /descri|historico|title|lancamento|estabelecimento|memo/.test(x));
      if (data < 0 || valor < 0 || local < 0) continue;
      return linhas.slice(i + 1).map(l => {
        const p = separar(l, sep);
        return { data: dataISO(p[data] || ''), valor: numero(p[valor] || ''), local: p[local] || '', ref: '' };
      });
    }
  }
  return [];
}

function marca(s) {
  let a = 2166136261, b = 5381;
  for (const c of s) { a = Math.imul(a ^ c.codePointAt(0), 16777619) >>> 0; b = (Math.imul(b, 33) ^ c.codePointAt(0)) >>> 0; }
  return a.toString(36) + b.toString(36);
}

const REGRAS = [['Mercado', /mercad|supermerc|covabra|atacad|hortifr|acougue/], ['Saúde', /farmac|drog|raia|rd saude/], ['Transporte', /posto|combust|uber|99 ?app|pedagio|estacion/],
  ['Alimentação fora', /restaur|lanch|pizz|esfih|churrasc|padaria|burger|ifood|ifd\*/], ['Assinaturas', /netflix|spotify|prime|youtube/], ['Contas', /juros|energia|elektro|agua|internet|vivo|claro|tim /],
  ['Pix / Transferência', /\bpix\b|transf|\bted\b/]];

export const ehFatura = texto => /^date,(category,)?title,amount/i.test(texto.trim());

// Devolve itens prontos para conferir; "aviso" explica por que vem desmarcado.
export function lerExtrato(texto, dados, cartao) {
  const brutos = /<STMTTRN>/i.test(texto) ? lerOFX(texto) : lerCSV(texto);
  const vistos = new Map(), ids = new Set(dados.lancamentos.map(x => x.id));
  // Cada lançamento manual só explica uma linha do extrato.
  const manuais = dados.lancamentos.filter(x => x.tipo !== 'conta' && !x.id.startsWith('ext_'));
  return brutos.filter(x => x.data && x.valor && !/^saldo/.test(limpo(x.local))).map(x => {
    const chave = x.ref || `${x.data}|${x.valor}|${x.local}`;
    const n = (vistos.get(chave) || 0) + 1; vistos.set(chave, n);
    const id = 'ext_' + marca(`${chave}|${x.ref ? x.data + x.valor : ''}|${n}`);
    const sinal = cartao ? -x.valor : x.valor;
    const tipo = sinal < 0 ? 'gasto' : 'receita', valor = Math.abs(x.valor);
    const local = (x.local || 'Sem descrição').replace(/\s+/g, ' ').slice(0, 60);
    const antigo = ultimoNoLocal(dados, local);
    const categoria = antigo?.categoria || (REGRAS.find(([, re]) => re.test(limpo(local))) || ['Outros'])[0];
    let aviso = '';
    if (ids.has(id)) aviso = 'Já importado';
    else {
      const i = manuais.findIndex(y => y.data === x.data && y.valor === valor && y.tipo === tipo);
      if (i >= 0) { aviso = `Parece repetido de "${manuais[i].local}"`; manuais.splice(i, 1); }
      else if (/pagamento.*(fatura|cartao)|pagamento recebido|fatura.*paga/.test(limpo(local))) aviso = 'Pagamento de fatura, pode contar duas vezes';
      else if (cartao && tipo === 'receita') aviso = 'Estorno ou crédito na fatura';
    }
    return { item: { id, tipo, valor, local, data: x.data, categoria, nivel: antigo?.nivel || 'importante' }, aviso };
  });
}
