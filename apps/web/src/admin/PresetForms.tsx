import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonNote,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToggle,
  IonToolbar,
} from '@ionic/react';
import {
  formatPlainDate,
  GAS_SJV_BANDS,
  type GasSjv,
  type GridPreset,
  type NationalValues,
  type Reference,
  type SupplierPreset,
} from '@p1/shared';
import type { TFunction } from 'i18next';
import { trashOutline } from 'ionicons/icons';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FieldError } from '../api/client';
import { today } from '../history/dates';
import { parseAmount } from '../tariffs/draft';
import { usePresets } from './usePresets';
import {
  convertPeriod,
  convertVat,
  DEFAULT_VAT_PERCENT,
  inclToExcl,
  PERIOD_DAYS,
  round6,
  type Period,
} from './units';

/** Saves the preset; resolves to the errors to show, or nothing when it was saved. */
export type SaveHandler<T> = (preset: T) => Promise<FieldError[] | undefined>;

interface FormProps<T> {
  initial?: T;
  onCancel: () => void;
  onSave: SaveHandler<T>;
}

type Errors = Record<string, string>;

const show = (value: number | undefined) =>
  value === undefined ? '' : String(value).replace('.', ',');

const slug = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Collects local validation errors while converting the typed strings. */
function createConverter(t: TFunction, entry?: Entry) {
  const errors: Errors = {};
  /** `vat`: typed incl. VAT when the form says so; `native`: the period the preset stores. */
  const amount = (
    path: string,
    value: string,
    {
      optional = false,
      vat = false,
      native,
    }: { optional?: boolean; vat?: boolean; native?: Period } = {},
  ) => {
    if (optional && value.trim() === '') return undefined;
    let parsed = parseAmount(value);
    if (Number.isNaN(parsed)) errors[path] = t('tariffs.invalidAmount');
    else if (entry && (vat || native)) {
      if (vat && entry.vatIncl) parsed = inclToExcl(parsed, entry.rate);
      if (native) parsed = (parsed / PERIOD_DAYS[entry.period]) * PERIOD_DAYS[native];
      parsed = round6(parsed);
    }
    return parsed;
  };
  const text = (path: string, value: string) => {
    if (value.trim() === '') errors[path] = t('admin.required');
    return value.trim();
  };
  const year = (path: string, value: string) => {
    const parsed = Number(value);
    if (!Number.isInteger(parsed)) errors[path] = t('admin.invalidYear');
    return parsed;
  };
  const reference = (url: string, date: string): Reference => {
    if (url.trim() === '') errors['reference.url'] = t('admin.required');
    if (date.trim() === '') errors['reference.date'] = t('admin.required');
    return { url: url.trim(), date };
  };
  return { errors, amount, text, year, reference };
}

type FieldKind = 'money' | 'rate' | 'reduction';

/** The VAT and period switches of a form; `rate` is the VAT percentage used to convert. */
interface Entry {
  vatIncl: boolean;
  period: Period;
  rate: number;
  setVatIncl: (incl: boolean) => void;
  setPeriod: (period: Period) => void;
}

const PERIODS: Period[] = ['day', 'month', 'year'];
const PERIOD_SUFFIX: Record<Period, 'Day' | 'Month' | 'Year'> = {
  day: 'Day',
  month: 'Month',
  year: 'Year',
};

/**
 * Keeps the shown values equivalent when a switch changes: `apply` hands every affected
 * field to `convert` ('money': per kWh/m³, 'rate': money over time, 'reduction': over time only).
 */
function useEntry(
  rate: number,
  defaultPeriod: Period,
  apply: (convert: (value: string, kind: FieldKind) => string) => void,
): Entry {
  const [vatIncl, setVatIncl] = useState(false);
  const [period, setPeriod] = useState(defaultPeriod);
  return {
    vatIncl,
    period,
    rate,
    setVatIncl: (incl) => {
      if (incl === vatIncl) return;
      setVatIncl(incl);
      apply((value, kind) =>
        kind === 'reduction' ? value : convertVat(value, rate, incl ? 'incl' : 'excl'),
      );
    },
    setPeriod: (next) => {
      if (next === period) return;
      setPeriod(next);
      apply((value, kind) =>
        kind === 'money' ? value : convertPeriod(value, PERIOD_DAYS[period], PERIOD_DAYS[next]),
      );
    },
  };
}

/** The VAT rate of the form's year, or the default while that year has no national values. */
function useYearVat(year: string) {
  const { nationalValues } = usePresets();
  return nationalValues(Number(year))?.vatPercent ?? DEFAULT_VAT_PERCENT;
}

const asRate = (vat: string) => {
  const parsed = parseAmount(vat);
  return Number.isFinite(parsed) && parsed > -100 ? parsed : DEFAULT_VAT_PERCENT;
};

function Field({
  label,
  value,
  onChange,
  error,
  unit,
  decimal,
  type,
  readOnly,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  unit?: string;
  decimal?: boolean;
  type?: 'text' | 'date' | 'url';
  readOnly?: boolean;
}) {
  return (
    <IonItem>
      <IonInput
        label={label}
        labelPlacement="stacked"
        inputmode={decimal ? 'decimal' : undefined}
        type={type}
        readonly={readOnly}
        value={value}
        errorText={error}
        className={error ? 'ion-invalid ion-touched' : undefined}
        onIonInput={(event) => onChange(String(event.detail.value ?? ''))}
      >
        {unit && <span slot="end">{unit}</span>}
      </IonInput>
    </IonItem>
  );
}

function ReferenceFields({
  url,
  date,
  errors,
  onUrl,
  onDate,
}: {
  url: string;
  date: string;
  errors: Errors;
  onUrl: (value: string) => void;
  onDate: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t('admin.fields.sourceUrl')}
        type="url"
        value={url}
        error={errors['reference.url']}
        onChange={onUrl}
      />
      <Field
        label={t('admin.fields.checkedOn')}
        type="date"
        value={date}
        error={errors['reference.date']}
        onChange={onDate}
      />
    </>
  );
}

/** Header, VAT note, general error and save button around the fields of one form. */
function FormShell({
  title,
  errors,
  busy,
  entry,
  onCancel,
  onSubmit,
  children,
}: {
  title: string;
  errors: Errors;
  busy: boolean;
  entry: Entry;
  onCancel: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={onCancel}>{t('common.cancel')}</IonButton>
          </IonButtons>
          <IonTitle>{title}</IonTitle>
          <IonButtons slot="end">
            <IonButton strong disabled={busy} onClick={onSubmit}>
              {t('tariffs.save')}
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <p className="tariffs__intro">
          {entry.vatIncl
            ? t('admin.inclVat', { vat: String(entry.rate).replace('.', ',') })
            : t('admin.exclVat')}
        </p>
        <div style={{ margin: '12px 16px 0' }}>
          <IonSegment
            value={entry.vatIncl ? 'incl' : 'excl'}
            onIonChange={(event) => entry.setVatIncl(event.detail.value === 'incl')}
          >
            <IonSegmentButton value="excl">
              <IonLabel>{t('admin.vatMode.excl')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="incl">
              <IonLabel>{t('admin.vatMode.incl')}</IonLabel>
            </IonSegmentButton>
          </IonSegment>
        </div>
        <IonList inset>
          <IonItem>
            <IonSelect
              label={t('admin.period.label')}
              value={entry.period}
              interface="popover"
              onIonChange={(event) => entry.setPeriod(event.detail.value as Period)}
            >
              {PERIODS.map((period) => (
                <IonSelectOption key={period} value={period}>
                  {t(`admin.units.${period}`)}
                </IonSelectOption>
              ))}
            </IonSelect>
          </IonItem>
        </IonList>
        {errors[''] && (
          <p className="live__error" role="alert">
            {errors['']}
          </p>
        )}
        {children}
      </IonContent>
    </>
  );
}

/** Local errors first; the API's field errors after the preset has been sent. */
function useForm<T>(onSave: SaveHandler<T>) {
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const submit = async (build: () => { preset: T; errors: Errors }) => {
    const { preset, errors: local } = build();
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    const remote = await onSave(preset);
    setBusy(false);
    setErrors(Object.fromEntries((remote ?? []).map((e) => [e.path, e.message])));
  };
  return { errors, busy, submit };
}

export function GridForm({ initial, onCancel, onSave }: FormProps<GridPreset>) {
  const { t } = useTranslation();
  const { errors, busy, submit } = useForm(onSave);
  const [operator, setOperator] = useState(initial?.operator ?? '');
  const [year, setYear] = useState(String(initial?.year ?? new Date().getFullYear()));
  const [url, setUrl] = useState(initial?.reference.url ?? '');
  const [date, setDate] = useState(initial?.reference.date ?? formatPlainDate(today()));
  const [electricity, setElectricity] = useState(
    (initial?.electricity ?? [{ connection: '', perDay: 0 }]).map((e) => ({
      connection: e.connection,
      perDay: e.perDay ? show(e.perDay) : '',
    })),
  );
  const [gas, setGas] = useState(
    (initial?.gas ?? []).map((g) => ({ sjv: g.sjv, perDay: show(g.perDay) })),
  );

  const entry = useEntry(useYearVat(year), 'day', (convert) => {
    setElectricity(electricity.map((row) => ({ ...row, perDay: convert(row.perDay, 'rate') })));
    setGas(gas.map((row) => ({ ...row, perDay: convert(row.perDay, 'rate') })));
  });
  const perPeriod = t(`admin.fields.per${PERIOD_SUFFIX[entry.period]}`);
  const unit = t(`admin.units.${entry.period}`);
  const rate = { vat: true, native: 'day' as const };

  const build = () => {
    const c = createConverter(t, entry);
    const preset: GridPreset = {
      id: initial?.id ?? `${slug(operator)}-${year}`,
      operator: c.text('operator', operator),
      year: c.year('year', year),
      electricity: electricity.map((row, i) => ({
        connection: c.text(`electricity.${i}.connection`, row.connection),
        perDay: c.amount(`electricity.${i}.perDay`, row.perDay, rate) as number,
      })),
      ...(gas.length > 0 && {
        gas: gas.map((row, i) => ({
          sjv: row.sjv,
          perDay: c.amount(`gas.${i}.perDay`, row.perDay, rate) as number,
        })),
      }),
      reference: c.reference(url, date),
    };
    return { preset, errors: c.errors };
  };

  const update = <R,>(rows: R[], i: number, patch: Partial<R>) =>
    rows.map((row, index) => (index === i ? { ...row, ...patch } : row));

  return (
    <FormShell
      title={initial ? t('admin.editGrid') : t('admin.addGrid')}
      errors={errors}
      busy={busy}
      entry={entry}
      onCancel={onCancel}
      onSubmit={() => void submit(build)}
    >
      <IonList inset>
        <Field
          label={t('admin.fields.operator')}
          value={operator}
          error={errors.operator}
          onChange={setOperator}
        />
        <Field label={t('admin.fields.year')} value={year} error={errors.year} onChange={setYear} />
        <ReferenceFields url={url} date={date} errors={errors} onUrl={setUrl} onDate={setDate} />
      </IonList>

      <IonList inset>
        <IonListHeader>{t('admin.connections')}</IonListHeader>
        {electricity.map((row, i) => (
          <div key={i}>
            <Field
              label={t('admin.fields.connection')}
              value={row.connection}
              error={errors[`electricity.${i}.connection`]}
              onChange={(connection) => setElectricity(update(electricity, i, { connection }))}
            />
            <Field
              label={perPeriod}
              decimal
              unit={unit}
              value={row.perDay}
              error={errors[`electricity.${i}.perDay`]}
              onChange={(perDay) => setElectricity(update(electricity, i, { perDay }))}
            />
            {electricity.length > 1 && (
              <RemoveRow
                label={t('admin.removeRow')}
                onClick={() => setElectricity(electricity.filter((_, index) => index !== i))}
              />
            )}
          </div>
        ))}
        <IonItem
          button
          detail={false}
          onClick={() => setElectricity([...electricity, { connection: '', perDay: '' }])}
        >
          <IonLabel color="primary">{t('admin.addConnection')}</IonLabel>
        </IonItem>
      </IonList>

      <IonList inset>
        <IonListHeader>{t('admin.gasBands')}</IonListHeader>
        {gas.map((row, i) => (
          <div key={i}>
            <IonItem>
              <IonSelect
                label={t('admin.fields.band')}
                labelPlacement="stacked"
                value={row.sjv}
                onIonChange={(event) =>
                  setGas(update(gas, i, { sjv: event.detail.value as GasSjv }))
                }
              >
                {GAS_SJV_BANDS.map((band) => (
                  <IonSelectOption key={band} value={band}>
                    {t(`tariffs.presets.sjvBands.${band}`)}
                  </IonSelectOption>
                ))}
              </IonSelect>
            </IonItem>
            <Field
              label={perPeriod}
              decimal
              unit={unit}
              value={row.perDay}
              error={errors[`gas.${i}.perDay`]}
              onChange={(perDay) => setGas(update(gas, i, { perDay }))}
            />
            <RemoveRow
              label={t('admin.removeRow')}
              onClick={() => setGas(gas.filter((_, index) => index !== i))}
            />
          </div>
        ))}
        <IonItem
          button
          detail={false}
          onClick={() => setGas([...gas, { sjv: GAS_SJV_BANDS[0], perDay: '' }])}
        >
          <IonLabel color="primary">{t('admin.addBand')}</IonLabel>
        </IonItem>
        {gas.length === 0 && (
          <IonItem>
            <IonLabel className="ion-text-wrap">
              <IonNote>{t('admin.gasOptional')}</IonNote>
            </IonLabel>
          </IonItem>
        )}
      </IonList>
    </FormShell>
  );
}

function RemoveRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IonItem lines="none">
      <IonButton slot="end" fill="clear" color="medium" aria-label={label} onClick={onClick}>
        <IonIcon icon={trashOutline} slot="icon-only" aria-hidden="true" />
      </IonButton>
    </IonItem>
  );
}

export function NationalForm({ initial, onCancel, onSave }: FormProps<NationalValues>) {
  const { t } = useTranslation();
  const { errors, busy, submit } = useForm(onSave);
  const [year, setYear] = useState(String(initial?.year ?? new Date().getFullYear()));
  const [electricity, setElectricity] = useState(show(initial?.electricityEnergyTaxPerKwh));
  const [gas, setGas] = useState(show(initial?.gasEnergyTaxPerM3));
  const [vat, setVat] = useState(show(initial?.vatPercent ?? 21));
  const [reduction, setReduction] = useState(show(initial?.taxReductionPerYear));
  const [url, setUrl] = useState(initial?.reference.url ?? '');
  const [date, setDate] = useState(initial?.reference.date ?? formatPlainDate(today()));

  const entry = useEntry(asRate(vat), 'year', (convert) => {
    setElectricity(convert(electricity, 'money'));
    setGas(convert(gas, 'money'));
    setReduction(convert(reduction, 'reduction'));
  });
  const money = { vat: true };

  const build = () => {
    const c = createConverter(t, entry);
    const preset: NationalValues = {
      year: c.year('year', year),
      electricityEnergyTaxPerKwh: c.amount(
        'electricityEnergyTaxPerKwh',
        electricity,
        money,
      ) as number,
      gasEnergyTaxPerM3: c.amount('gasEnergyTaxPerM3', gas, money) as number,
      vatPercent: c.amount('vatPercent', vat) as number,
      taxReductionPerYear: c.amount('taxReductionPerYear', reduction, { native: 'year' }) as number,
      reference: c.reference(url, date),
    };
    return { preset, errors: c.errors };
  };

  return (
    <FormShell
      title={initial ? t('admin.editNational') : t('admin.addNational')}
      errors={errors}
      busy={busy}
      entry={entry}
      onCancel={onCancel}
      onSubmit={() => void submit(build)}
    >
      <IonList inset>
        {/* The year is the key of the record: it cannot change once saved. */}
        <Field
          label={t('admin.fields.year')}
          readOnly={initial !== undefined}
          value={year}
          error={errors.year}
          onChange={setYear}
        />
        <Field
          label={t('admin.fields.electricityEnergyTax')}
          decimal
          unit="€/kWh"
          value={electricity}
          error={errors.electricityEnergyTaxPerKwh}
          onChange={setElectricity}
        />
        <Field
          label={t('admin.fields.gasEnergyTax')}
          decimal
          unit="€/m³"
          value={gas}
          error={errors.gasEnergyTaxPerM3}
          onChange={setGas}
        />
        <Field
          label={t('admin.fields.vat')}
          decimal
          unit="%"
          value={vat}
          error={errors.vatPercent}
          onChange={setVat}
        />
        <Field
          label={t(`admin.fields.taxReductionPer${PERIOD_SUFFIX[entry.period]}`)}
          decimal
          unit={t(`admin.units.${entry.period}`)}
          value={reduction}
          error={errors.taxReductionPerYear}
          onChange={setReduction}
        />
        <ReferenceFields url={url} date={date} errors={errors} onUrl={setUrl} onDate={setDate} />
      </IonList>
    </FormShell>
  );
}

export function SupplierForm({ initial, onCancel, onSave }: FormProps<SupplierPreset>) {
  const { t } = useTranslation();
  const { errors, busy, submit } = useForm(onSave);
  const [supplier, setSupplier] = useState(initial?.supplier ?? '');
  const [year, setYear] = useState(String(initial?.year ?? new Date().getFullYear()));
  const [name, setName] = useState(initial?.name ?? '');
  const [markup, setMarkup] = useState(show(initial?.markupPerKwh));
  const [markupGas, setMarkupGas] = useState(show(initial?.markupPerM3));
  const [monthly, setMonthly] = useState(show(initial?.supplierPerMonth));
  const [monthlyGas, setMonthlyGas] = useState(show(initial?.supplierGasPerMonth));
  const [exportFee, setExportFee] = useState(show(initial?.exportFeePerKwh));
  const [refund, setRefund] = useState(initial?.refundMarkupOnExport ?? false);
  const [url, setUrl] = useState(initial?.reference.url ?? '');
  const [date, setDate] = useState(initial?.reference.date ?? formatPlainDate(today()));

  const entry = useEntry(useYearVat(year), 'month', (convert) => {
    setMarkup(convert(markup, 'money'));
    setMarkupGas(convert(markupGas, 'money'));
    setMonthly(convert(monthly, 'rate'));
    setMonthlyGas(convert(monthlyGas, 'rate'));
    setExportFee(convert(exportFee, 'money'));
  });
  const money = { vat: true };

  const build = () => {
    const c = createConverter(t, entry);
    const markupPerM3 = c.amount('markupPerM3', markupGas, { ...money, optional: true });
    const supplierGasPerMonth = c.amount('supplierGasPerMonth', monthlyGas, {
      ...money,
      native: 'month',
      optional: true,
    });
    const preset: SupplierPreset = {
      id: initial?.id ?? `${slug(supplier)}-${year}`,
      supplier: c.text('supplier', supplier),
      year: c.year('year', year),
      name: c.text('name', name),
      markupPerKwh: c.amount('markupPerKwh', markup, money) as number,
      ...(markupPerM3 !== undefined && { markupPerM3 }),
      supplierPerMonth: c.amount('supplierPerMonth', monthly, {
        ...money,
        native: 'month',
      }) as number,
      ...(supplierGasPerMonth !== undefined && { supplierGasPerMonth }),
      exportFeePerKwh: c.amount('exportFeePerKwh', exportFee, money) as number,
      refundMarkupOnExport: refund,
      reference: c.reference(url, date),
    };
    return { preset, errors: c.errors };
  };

  return (
    <FormShell
      title={initial ? t('admin.editSupplier') : t('admin.addSupplier')}
      errors={errors}
      busy={busy}
      entry={entry}
      onCancel={onCancel}
      onSubmit={() => void submit(build)}
    >
      <IonList inset>
        <Field
          label={t('admin.fields.supplier')}
          value={supplier}
          error={errors.supplier}
          onChange={setSupplier}
        />
        <Field label={t('admin.fields.year')} value={year} error={errors.year} onChange={setYear} />
        <Field label={t('admin.fields.name')} value={name} error={errors.name} onChange={setName} />
        <Field
          label={t('admin.fields.markupPerKwh')}
          decimal
          unit="€/kWh"
          value={markup}
          error={errors.markupPerKwh}
          onChange={setMarkup}
        />
        <Field
          label={t('admin.fields.markupPerM3')}
          decimal
          unit="€/m³"
          value={markupGas}
          error={errors.markupPerM3}
          onChange={setMarkupGas}
        />
        <Field
          label={t(`admin.fields.supplierPer${PERIOD_SUFFIX[entry.period]}`)}
          decimal
          unit={t(`admin.units.${entry.period}`)}
          value={monthly}
          error={errors.supplierPerMonth}
          onChange={setMonthly}
        />
        <Field
          label={t(`admin.fields.supplierGasPer${PERIOD_SUFFIX[entry.period]}`)}
          decimal
          unit={t(`admin.units.${entry.period}`)}
          value={monthlyGas}
          error={errors.supplierGasPerMonth}
          onChange={setMonthlyGas}
        />
        <Field
          label={t('admin.fields.exportFee')}
          decimal
          unit="€/kWh"
          value={exportFee}
          error={errors.exportFeePerKwh}
          onChange={setExportFee}
        />
        <IonItem>
          <IonToggle checked={refund} onIonChange={(event) => setRefund(event.detail.checked)}>
            {t('admin.fields.refund')}
          </IonToggle>
        </IonItem>
        <ReferenceFields url={url} date={date} errors={errors} onUrl={setUrl} onDate={setDate} />
      </IonList>
    </FormShell>
  );
}
