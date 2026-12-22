/** 2026-11-18T12:00:00.000Z → 20261118T120000Z, o formato do iCalendar e do Google Agenda. */
const compacto = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapar = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/**
 * Link que põe o horário no calendário do cliente. No Android o arquivo .ics só é baixado, então vai pelo
 * Google Agenda (com o lembrete padrão da pessoa); nos outros, um .ics com lembrete 1 hora antes.
 */
export function linkCalendario(a: { titulo: string; inicio: string; minutos: number }, android = /Android/i.test(navigator.userAgent)): string {
  const ini = compacto(new Date(a.inicio));
  const fim = compacto(new Date(new Date(a.inicio).getTime() + a.minutos * 60_000));
  if (android) return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: a.titulo, dates: `${ini}/${fim}` })}`;
  const titulo = escapar(a.titulo);
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Amana//PT-BR',
    'BEGIN:VEVENT',
    `UID:${ini}-${Date.now()}@amana`,
    `DTSTAMP:${compacto(new Date())}`,
    `DTSTART:${ini}`,
    `DTEND:${fim}`,
    `SUMMARY:${titulo}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${titulo}`,
    'TRIGGER:-PT1H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}
