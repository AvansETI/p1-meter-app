import type { GridPreset, NationalValues, SupplierPreset } from './types';

// Source: docs/design/2026-11-27-tariff-presets-data.md. All amounts excl. VAT.

export const national2026: NationalValues[] = [
  {
    year: 2026,
    electricityEnergyTaxPerKwh: 0.0916,
    gasEnergyTaxPerM3: 0.6007,
    vatPercent: 21,
    taxReductionPerYear: 519.8,
    reference: {
      date: '2026-11-27',
      url: 'https://www.rijksoverheid.nl/onderwerpen/energie-thuis/vraag-en-antwoord/opbouw-energierekening',
    },
  },
];

export const suppliers2026: SupplierPreset[] = [
  {
    id: 'tibber-2026',
    supplier: 'Tibber',
    year: 2026,
    name: 'Tibber 2026',
    markupPerKwh: 0.0149,
    markupPerM3: 0.073,
    supplierPerMonth: 5.78,
    // 5.99 incl. VAT on tibber.com
    supplierGasPerMonth: 4.95,
    exportFeePerKwh: 0.0149,
    refundMarkupOnExport: true,
    reference: { date: '2026-11-27', url: 'https://tibber.com/nl/energiecontract' },
  },
];

const connections = (perDay1to3x25: number, perDay3x35: number) => [
  { connection: '1x25A', perDay: perDay1to3x25 },
  { connection: '3x25A', perDay: perDay1to3x25 },
  { connection: '3x35A', perDay: perDay3x35 },
];

export const grids2026: GridPreset[] = [
  {
    id: 'liander-2026',
    operator: 'Liander',
    year: 2026,
    electricity: connections(1.0824, 4.3839),
    gas: [
      { sjv: '<500', perDay: 0.4312 },
      { sjv: '500-4000', perDay: 0.6037 },
      { sjv: '>4000', perDay: 0.9487 },
    ],
    reference: {
      date: '2026-11-27',
      url: 'https://www.liander.nl/-/media/files/tarieven/consument/2026/jaarlijkse-netwerkkosten-stroom-2026-v10.pdf',
    },
  },
  {
    id: 'enexis-2026',
    operator: 'Enexis',
    year: 2026,
    electricity: connections(1.0774, 4.4629),
    gas: [
      { sjv: '<500', perDay: 0.4226 },
      { sjv: '500-4000', perDay: 0.6031 },
      { sjv: '>4000', perDay: 0.9643 },
    ],
    reference: {
      date: '2026-11-27',
      url: 'https://www.enexis.nl/-/media/enexis-nl/pdf-documents/tarieven/tarieven-consument/2026/ptkv-elektriciteit--01012026v10.pdf',
    },
  },
  {
    id: 'stedin-2026',
    operator: 'Stedin',
    year: 2026,
    electricity: connections(1.0795, 4.357),
    gas: [
      { sjv: '<500', perDay: 0.4387 },
      { sjv: '500-4000', perDay: 0.6214 },
      { sjv: '>4000', perDay: 0.987 },
    ],
    reference: {
      date: '2026-11-27',
      url: 'https://www.stedin.net/-/media/project/online/files/tarieven/tarieven-2026/tarieven-2026_elektriciteit_kleinverbruik.pdf',
    },
  },
];

export const gridsCoteq2026: GridPreset[] = [
  {
    id: 'coteq-2026',
    operator: 'Coteq',
    year: 2026,
    electricity: connections(1.0333, 4.4196),
    gas: [
      { sjv: '<500', perDay: 0.4221 },
      { sjv: '500-4000', perDay: 0.5856 },
      { sjv: '>4000', perDay: 0.9127 },
    ],
    reference: { date: '2026-11-28', url: 'https://coteqnetbeheer.nl/actuele-tarieven' },
  },
];
