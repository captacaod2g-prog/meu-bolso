// Resumo semanal por e-mail. Roda no Google Apps Script, com a conta dona do Firebase.
const PROJETO = 'meu-bolso-c00cd';
const MEU_UID = 'COLE_AQUI_SEU_UID'; // Firebase > Authentication > Usuários

// Rode esta função UMA vez: envia um teste e agenda toda segunda, por volta das 8h.
function instalar() {
  enviarResumo();
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('enviarResumo').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
}

function lerLancamentos() {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJETO +
    '/databases/(default)/documents/usuarios/' + MEU_UID + '/lancamentos?pageSize=300';
  const lista = [];
  let pagina = '';
  do {
    const r = UrlFetchApp.fetch(url + (pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''),
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
    const j = JSON.parse(r.getContentText());
    (j.documents || []).forEach(d => {
      const x = {};
      for (const k in d.fields) {
        const v = d.fields[k];
        x[k] = v.stringValue !== undefined ? v.stringValue : Number(v.integerValue !== undefined ? v.integerValue : v.doubleValue);
      }
      lista.push(x);
    });
    pagina = j.nextPageToken || '';
  } while (pagina);
  return lista;
}

function enviarResumo() {
  const dia = n => Utilities.formatDate(new Date(Date.now() - n * 864e5), 'America/Sao_Paulo', 'yyyy-MM-dd');
  const br = d => d.split('-').reverse().join('/');
  const reais = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const soma = l => l.reduce((t, x) => t + x.valor, 0);
  const todos = lerLancamentos();
  // Os 7 dias até ontem, comparados com os 7 anteriores.
  const periodo = (de, ate) => todos.filter(x => x.data >= dia(de) && x.data <= dia(ate));
  const semana = periodo(7, 1), gastos = semana.filter(x => x.tipo === 'gasto');
  const total = soma(gastos), antes = soma(periodo(14, 8).filter(x => x.tipo === 'gasto'));
  const porCategoria = {};
  gastos.forEach(x => porCategoria[x.categoria] = (porCategoria[x.categoria] || 0) + x.valor);

  const texto = [
    'Resumo de ' + br(dia(7)) + ' a ' + br(dia(1)), '',
    'Entrou: ' + reais(soma(semana.filter(x => x.tipo === 'receita'))),
    'Gastou: ' + reais(total) + ' (semana anterior: ' + reais(antes) + ')',
    'Evitável: ' + reais(soma(gastos.filter(x => x.nivel === 'evitavel'))), '',
    'Por categoria:',
    ...Object.entries(porCategoria).sort((a, b) => b[1] - a[1]).map(([c, v]) => '- ' + c + ': ' + reais(v)), '',
    'Maiores gastos:',
    ...gastos.sort((a, b) => b.valor - a.valor).slice(0, 5).map(x => '- ' + br(x.data) + ' ' + x.local + ': ' + reais(x.valor)), '',
    'Abrir o app: https://captacaod2g-prog.github.io/meu-bolso/'
  ].join('\n');
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Meu Bolso: resumo da semana', texto);
}
