// Extrato em PDF (formato de conta corrente, como o do Itaú), lido no próprio aparelho.
// Devolve o texto como CSV para passar pela mesma conferência dos outros formatos.
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DATA = /^(\d{2})\s?\/\s?(\d{2}|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?:\s?\/\s?(\d{4}|\d{2}))?(?=\s|$)/i;
const VALOR = /(?<![\d.,\/])-?\s?(?:R\$\s?)?-?\d{1,3}(?:\.\d{3})*,\d{2}(?:\s?-)?(?![\d%])/;

export function linhasParaCSV(linhas, hoje = new Date()) {
  const anoDoc = linhas.join('\n').match(/\b\d{2}\/\d{2}\/(20\d{2})\b/)?.[1];
  const saida = ['Data;Descrição;Valor'];
  for (const linha of linhas) {
    const d = linha.match(DATA);
    if (!d) continue;
    const resto = linha.slice(d[0].length).trim();
    const v = resto.match(VALOR); // o primeiro valor é o lançamento; o seguinte seria o saldo
    if (!v) continue;
    const local = resto.slice(0, v.index).trim();
    if (!local || /^(saldo|total|limite)/i.test(local)) continue;
    const mes = /\d/.test(d[2]) ? +d[2] : MESES.indexOf(d[2].toLowerCase()) + 1;
    let ano = d[3] ? (d[3].length === 2 ? 2000 + +d[3] : +d[3]) : +(anoDoc || hoje.getFullYear());
    if (!d[3] && new Date(ano, mes - 1, +d[1]) > hoje) ano--;
    saida.push(`${d[1]}/${String(mes).padStart(2, '0')}/${ano};"${local.replace(/"/g, '""')}";${v[0].replace(/R\$|\s/g, '')}`);
  }
  return saida.join('\n');
}

// Tabela do Itaú: o nome fica na coluna "Descrição" e pode continuar na linha de baixo.
// linhas: [{ y, itens: [{ x, fim, texto }] }] na ordem da página.
export function juntarColunas(linhas, colunas) {
  const saida = [];
  let aberto = null;
  const fechar = () => {
    if (!aberto) return;
    const tipo = aberto.tipo.join(' '), nome = aberto.nome.join(' ');
    const local = !nome ? tipo : /^(pix|compra|pagamento de (boleto|pix))/i.test(tipo) ? nome : `${tipo} ${nome}`;
    saida.push(`${aberto.data} ${local} ${aberto.valor}`);
    aberto = null;
  };
  for (const { y, itens } of linhas) {
    const data = itens[0].x < colunas.tipo - 3 && itens[0].texto.match(/^\d{2}\/\d{2}\/\d{4}$/)?.[0];
    const parte = (de, ate) => itens.filter(i => i.x >= de - 3 && i.x < ate - 3).map(i => i.texto).join(' ');
    const valor = itens.find(i => i.fim > colunas.nome && /^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(i.texto) && i.fim < colunas.saldo)?.texto;
    const tipo = parte(colunas.tipo, colunas.nome), nome = parte(colunas.nome, colunas.valor);
    if (data) {
      fechar();
      if (valor && (tipo || nome)) aberto = { data, valor, y, tipo: tipo ? [tipo] : [], nome: nome ? [nome] : [] };
    } else if (aberto && !valor && aberto.y - y < 19 && itens[0].x >= colunas.tipo - 3) {
      if (tipo) aberto.tipo.push(tipo);
      if (nome) aberto.nome.push(nome);
      aberto.y = y;
    } else fechar();
  }
  fechar();
  return saida;
}

export async function lerPDF(bytes) {
  const lib = await import('../vendor/pdf/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf/pdf.worker.min.mjs', import.meta.url).href;
  const tarefa = lib.getDocument({ data: bytes, isEvalSupported: false });
  tarefa.onPassword = (responder, motivo) => {
    const senha = prompt(motivo === 2 ? 'Senha incorreta. Digite a senha do PDF:' : 'Este PDF tem senha. Digite a senha:');
    if (senha === null) tarefa.destroy(); else responder(senha);
  };
  const doc = await tarefa.promise, linhas = [];
  let colunas = null; // o cabeçalho não se repete em todas as páginas
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    // Junta os pedaços que estão na mesma altura, da esquerda para a direita.
    const grupos = [];
    for (const i of items.filter(i => i.str.trim()).sort((a, b) => b.transform[5] - a.transform[5])) {
      const y = i.transform[5], g = grupos.at(-1);
      if (g && g.y - y < 3) g.itens.push(i); else grupos.push({ y, itens: [i] });
    }
    const pagina = grupos.map(g => ({ y: g.y, itens: g.itens.sort((a, b) => a.transform[4] - b.transform[4])
      .map(i => ({ x: i.transform[4], fim: i.transform[4] + i.width, texto: i.str.trim() })) }));
    for (const { itens } of pagina) {
      const acha = re => itens.find(i => re.test(i.texto));
      const t = acha(/^Lançamentos$/i), d = acha(/^Descri/i), v = acha(/^Valor/i), s = acha(/^Saldo/i);
      if (t && d && v && s) colunas = { tipo: t.x, nome: d.x, valor: v.x, saldo: s.x };
    }
    linhas.push(...(colunas ? juntarColunas(pagina, colunas) : pagina.map(l => l.itens.map(i => i.texto).join(' '))));
  }
  await tarefa.destroy();
  return linhasParaCSV(linhas);
}
