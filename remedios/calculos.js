export const SIGLAS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export const dataLocal = (d = new Date()) => d.toLocaleDateString('sv-SE');
const somaDia = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return dataLocal(d); };
const diaSemana = iso => new Date(iso + 'T12:00').getDay();

export const valeNoDia = (r, iso) => iso >= r.inicio && (!r.fim || iso <= r.fim) && r.dias.includes(diaSemana(iso));

export const dosesDoDia = (lista, iso) => lista
  .filter(r => valeNoDia(r, iso))
  .flatMap(r => r.horas.map(hora => ({ r, hora, feito: !!r.tomadas?.[iso]?.includes(hora) })))
  .sort((a, b) => a.hora.localeCompare(b.hora) || a.r.nome.localeCompare(b.r.nome));

export function intervalo(primeira, cada) {
  const [h, m] = primeira.split(':').map(Number);
  return Array.from({ length: 24 / cada }, (_, i) => `${String((h + i * cada) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`).sort();
}

export function primeiroDia(r, desde) {
  let d = r.inicio > desde ? r.inicio : desde;
  for (let i = 0; i < 7; i++, d = somaDia(d, 1)) if (valeNoDia(r, d)) return d;
  return null;
}

// Evento repetido da Google Agenda para um horário. null = não há mais doses.
export function evento(r, hora, hoje, fuso) {
  const dia = primeiroDia(r, hoje);
  if (!dia) return null;
  const [h, m] = hora.split(':').map(Number);
  const fim = new Date(`${dia}T${hora}`); fim.setMinutes(fim.getMinutes() + 10);
  let regra = r.dias.length === 7 ? 'RRULE:FREQ=DAILY' : 'RRULE:FREQ=WEEKLY;BYDAY=' + r.dias.map(d => SIGLAS[d]).join(',');
  if (r.fim) regra += ';UNTIL=' + new Date(r.fim + 'T23:59:59').toISOString().replace(/[-:]|\.\d{3}/g, '');
  return {
    summary: `💊 ${r.nome}${r.dose ? ' – ' + r.dose : ''}`,
    description: r.obs || '',
    start: { dateTime: `${dia}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`, timeZone: fuso },
    end: { dateTime: `${dataLocal(fim)}T${fim.toTimeString().slice(0, 8)}`, timeZone: fuso },
    recurrence: [regra],
    visibility: 'private',
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] }
  };
}

// Muda só quando algo que aparece na agenda muda.
export const chaveAgenda = r => JSON.stringify([r.nome, r.dose, r.obs, r.horas, r.dias, r.inicio, r.fim]);

// Link que abre a Google Agenda com o evento preenchido (não precisa liberar API).
export function linkAgenda(r, hora, hoje, fuso) {
  const e = evento(r, hora, hoje, fuso);
  if (!e) return '';
  const c = d => d.dateTime.replace(/[-:]/g, '');
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
    action: 'TEMPLATE', text: e.summary, details: e.description,
    dates: `${c(e.start)}/${c(e.end)}`, ctz: fuso, recur: e.recurrence[0]
  });
}
