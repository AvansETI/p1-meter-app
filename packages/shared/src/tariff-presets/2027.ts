import type { GridPreset } from './types';

// Source: docs/design/2026-11-27-tariff-presets-data.md. All amounts excl. VAT, per day.
// No national values or suppliers for 2027 yet: they are added once published.

export const grids2027: GridPreset[] = [
  {
    id: 'liander-2027',
    operator: 'Liander',
    year: 2027,
    electricity: [
      { connection: '1x25A', perDay: 1.3188 },
      { connection: '3x25A', perDay: 1.3188 },
      { connection: '3x35A', perDay: 5.5518 },
    ],
    gas: [
      { sjv: '<500', perDay: 0.4703 },
      { sjv: '500-4000', perDay: 0.671 },
      { sjv: '>4000', perDay: 1.0724 },
    ],
    reference: {
      date: '2026-11-28',
      url: 'https://www.liander.nl/-/media/files/tarieven/consument/2027/jaarlijkse-netbeheerderskosten-stroom-2027.pdf',
    },
  },
  {
    id: 'westland-2027',
    operator: 'Westland',
    year: 2027,
    electricity: [
      { connection: '1x25A', perDay: 1.1169 },
      { connection: '3x25A', perDay: 1.1169 },
      { connection: '3x35A', perDay: 4.5668 },
    ],
    gas: [
      { sjv: '<500', perDay: 0.4056 },
      { sjv: '500-4000', perDay: 0.5633 },
      { sjv: '>4000', perDay: 0.8786 },
    ],
    reference: {
      date: '2026-11-28',
      url: 'https://westlandinfra.nl/thuis-kleinzakelijk/tarieven/bekijk-de-huidige-tarieven/',
    },
  },
];
