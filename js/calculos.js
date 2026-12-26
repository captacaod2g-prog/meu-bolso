// Regras do app (sem tela): totais, dicas e leitura do texto da notinha.
export const CATEGORIAS = ['Mercado','Alimentação fora','Transporte','Moradia','Contas','Saúde','Lazer','Compras','Educação','Assinaturas','Pix / Transferência','Outros'];

export const soma = l => l.reduce((t, x) => t + x.valor, 0); // valores em centavos
export const reais = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function paraCentavos(s) {
  s = String(s).replace(/[^\d.,]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Math.round(Number(s) * 100) || 0;
}

export function mesAnterior(mes, n = 1) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function agrupar(lista, campo) {
  const g = new Map();
  for (const x of lista) {
    const chave = campo === 'local' ? x.local.trim().toLowerCase() : x[campo];
    const atual = g.get(chave) || { nome: x[campo].trim(), total: 0, vezes: 0 };
    atual.total += x.valor; atual.vezes++;
    g.set(chave, atual);
  }
  return [...g.values()].sort((a, b) => b.total - a.total);
}

export const gastosDoMes = (dados, mes) => dados.lancamentos.filter(x => x.tipo === 'gasto' && x.data.startsWith(mes));

export function dicas(dados, mes) {
  const g = gastosDoMes(dados, mes), total = soma(g), r = [];
  if (!total) return ['Anote seus gastos deste mês para receber dicas.'];
  const evit = soma(g.filter(x => x.nivel === 'evitavel'));
  if (evit) r.push(`Você marcou ${reais(evit)} como evitável (${Math.round(evit / total * 100)}% dos gastos). Cortando metade, sobram ${reais(evit / 2 * 12)} em um ano.`);
  const cats = agrupar(g, 'categoria');
  r.push(`Seu maior gasto é ${cats[0].nome}: ${reais(cats[0].total)}. Reduzir 10% economiza ${reais(cats[0].total / 10)} por mês.`);
  const antes = agrupar(gastosDoMes(dados, mesAnterior(mes)), 'categoria');
  for (const c of cats) {
    const a = antes.find(x => x.nome === c.nome);
    if (a && c.total > a.total * 1.2) r.push(`${c.nome} subiu ${reais(c.total - a.total)} em relação ao mês anterior.`);
  }
  const peq = g.filter(x => x.valor <= 3000);
  if (peq.length >= 5) r.push(`Foram ${peq.length} compras de até R$ 30, somando ${reais(soma(peq))}. Pequenos gastos acumulam.`);
  for (const c of cats) {
    const lim = dados.limites[c.nome];
    if (lim && c.total > lim) r.push(`${c.nome} passou do limite em ${reais(c.total - lim)}.`);
  }
  return r;
}

// Tenta achar total, data, loja e categoria no texto reconhecido.
export function lerNota(texto) {
  const linhas = texto.split('\n').map(l => l.trim()).filter(Boolean);
  const dinheiro = /\d{1,3}(?:\.\d{3})*,\s?\d{2}\b/g;
  const valores = l => (l.match(dinheiro) || []).map(paraCentavos);
  const comTotal = linhas.filter(l => /(valor\s*(total|a\s*pagar|pago)|\btotal\b)/i.test(l) && !/sub\s*total|tribut|imposto|itens|desconto/i.test(l) && valores(l).length);
  // Sem a linha "total", não chuta: o maior número pode ser o dinheiro entregue.
  const valor = comTotal.length ? valores(comTotal.at(-1)).at(-1) : 0;
  const d = texto.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
  const data = d && +d[2] >= 1 && +d[2] <= 12 && +d[1] >= 1 && +d[1] <= 31 ? `${d[3]}-${d[2]}-${d[1]}` : '';
  const local = (linhas.find(l => (l.match(/[A-Za-zÀ-ú]/g) || []).length >= 5) || '').slice(0, 50);
  const regras = [['Mercado', /mercad|atacad|hortifr|a[cç]ougue/i], ['Saúde', /farm[aá]c|drog/i], ['Transporte', /posto|combust|gasolina|etanol/i], ['Alimentação fora', /restaur|lanch|pizz|padaria|burger|caf[eé]\b/i]];
  const categoria = (regras.find(([, re]) => re.test(texto)) || ['Outros'])[0];
  return { valor, data, local, categoria };
}

// Parcelas e contas fixas que vencem no mês (AAAA-MM). parcelas = 0: repete todo mês.
// A conta está paga quando existe o lançamento de id c_<conta>_<mês>.
export function vencimentos(dados, mes) {
  const meses = s => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
  const ultimo = new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).getDate();
  return dados.lancamentos.filter(c => c.tipo === 'conta').flatMap(c => {
    const k = meses(mes) - meses(c.data), numero = (c.inicial || 1) + k;
    if (k < 0 || (c.parcelas && numero > c.parcelas)) return [];
    const id = `c_${c.id}_${mes}`;
    const data = `${mes}-${String(Math.min(+c.data.slice(8), ultimo)).padStart(2, '0')}`;
    return [{ conta: c, id, data, numero, paga: dados.lancamentos.find(x => x.id === id) }];
  }).sort((a, b) => a.data.localeCompare(b.data));
}

// Contas ainda não pagas do mês; no mês atual, inclui as atrasadas (até 24 meses).
export function pendentes(dados, mes, atual) {
  const lista = [];
  if (mes === atual) for (let n = 24; n > 0; n--) lista.push(...vencimentos(dados, mesAnterior(mes, n)));
  return [...lista, ...vencimentos(dados, mes)].filter(v => !v.paga);
}

// Último gasto lançado no mesmo lugar, para repetir categoria e nível.
export function ultimoNoLocal(dados, local) {
  const chave = local.trim().toLowerCase();
  return dados.lancamentos.filter(x => x.tipo === 'gasto' && x.local.trim().toLowerCase() === chave)
    .sort((a, b) => a.data.localeCompare(b.data)).at(-1);
}

// Aviso quando o vencimento cai em feriado nacional ou fim de semana.
export function diaSemBanco(data, feriados) {
  const f = feriados.find(x => x.date === data);
  if (f) return `feriado (${f.name})`;
  return ({ 0: 'domingo', 6: 'sábado' })[new Date(data + 'T12:00').getDay()] || '';
}
