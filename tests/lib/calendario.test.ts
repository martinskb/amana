import { describe, expect, it } from 'vitest';
import { linkCalendario } from '../../src/lib/calendario';

const horario = { titulo: 'Corte, Barba em Barbearia do João', inicio: '2026-11-18T12:00:00+00:00', minutos: 60 };

describe('linkCalendario', () => {
  it('fora do Android, um .ics com início, fim e lembrete', () => {
    const [tipo, corpo] = linkCalendario(horario, false).split(/,(.*)/s);
    const ics = decodeURIComponent(corpo);
    expect(tipo).toBe('data:text/calendar;charset=utf-8');
    expect(ics).toContain('DTSTART:20261118T120000Z\r\nDTEND:20261118T130000Z\r\nSUMMARY:Corte\\, Barba em Barbearia do João\r\n');
    expect(ics).toContain('TRIGGER:-PT1H');
  });

  it('no Android, o Google Agenda preenchido', () => {
    const url = new URL(linkCalendario(horario, true));
    expect(url.host).toBe('calendar.google.com');
    expect(url.searchParams.get('text')).toBe(horario.titulo);
    expect(url.searchParams.get('dates')).toBe('20261118T120000Z/20261118T130000Z');
  });
});
