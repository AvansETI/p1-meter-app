import {
  IonAccordion,
  IonAlert,
  IonAccordionGroup,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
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
  GAS_SJV_BANDS,
  type GasSjv,
  type GridPreset,
  type Reference,
  type SupplierPreset,
  type TariffPeriod,
} from '@p1/shared';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePresets } from '../admin/usePresets';
import { openSectionsFrom } from './accordion';
import {
  applyGasSupplierPreset,
  applyGridPreset,
  applySupplierPreset,
  fromDraft,
  type AmountField,
  type DraftField,
  sectionSummary,
  type PeriodDraft,
  type SectionId,
} from './draft';

interface Props {
  initial: PeriodDraft;
  hasExport: boolean;
  hasGas: boolean;
  /** Dates already used by other periods of the same profile. */
  takenDates: string[];
  onCancel: () => void;
  onSave: (period: TariffPeriod) => void;
}

/** Add/edit form for one tariff period (docs/design/2026-11-09-costs.md §7). */
export default function PeriodEditor({
  initial,
  hasExport,
  hasGas,
  takenDates,
  onCancel,
  onSave,
}: Props) {
  const { t } = useTranslation();
  const { supplierPresets, gridPresets, nationalValues } = usePresets();
  const [draft, setDraft] = useState<PeriodDraft>(() => ({
    ...initial,
    // A household with gas always gets gas tariffs; one without never does.
    gasType: hasGas ? (initial.gasType === 'none' ? 'fixed' : initial.gasType) : 'none',
  }));
  const [invalid, setInvalid] = useState<Set<DraftField>>(new Set());
  const [open, setOpen] = useState<string[]>(['grid']);
  const [supplierId, setSupplierId] = useState('other');
  const [gasSupplierId, setGasSupplierId] = useState('other');
  const [checkNotice, setCheckNotice] = useState(false);
  const [grid, setGrid] = useState<{ id?: string; connection?: string; sjv?: GasSjv }>({});
  const [references, setReferences] = useState<{
    supplier?: Reference;
    gasSupplier?: Reference;
    grid?: Reference;
  }>({});

  const set = (field: DraftField, value: string | boolean) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const amount = (field: AmountField, unit: string, help?: string, label?: string) => (
    <IonItem key={field}>
      <IonInput
        label={label ?? t(`tariffs.fields.${field}`)}
        labelPlacement="stacked"
        inputmode="decimal"
        value={draft[field]}
        helperText={help}
        errorText={t('tariffs.invalidAmount')}
        className={invalid.has(field) ? 'ion-invalid ion-touched' : undefined}
        onIonInput={(event) => set(field, String(event.detail.value ?? ''))}
      >
        <span slot="end">{unit}</span>
      </IonInput>
    </IonItem>
  );

  const toggle = (field: 'refundMarkupOnExport' | 'fixedExclVat', help: string) => (
    <IonItem key={field}>
      {/* Label outside the toggle: the toggle's own label is cut off on one line. */}
      <IonLabel className="ion-text-wrap">
        <span className="tariffs__row-label">{t(`tariffs.fields.${field}`)}</span>
        <IonNote className="tariffs__help">{help}</IonNote>
      </IonLabel>
      <IonToggle
        slot="end"
        aria-label={t(`tariffs.fields.${field}`)}
        checked={draft[field]}
        onIonChange={(event) => set(field, event.detail.checked)}
      />
    </IonItem>
  );

  const dynamic = draft.electricityType === 'dynamic';

  // Presets of the year of "valid from" first, then the other years.
  const year = Number(draft.validFrom.slice(0, 4));
  const byYear = <T extends { year: number }>(items: T[]) => [
    ...items.filter((i) => i.year === year),
    ...items.filter((i) => i.year !== year),
  ];
  const suppliers = byYear(supplierPresets());
  const gasSuppliers = suppliers.filter((p) => p.markupPerM3 !== undefined);
  const grids = byYear(gridPresets());
  const chosenGrid = grids.find((g) => g.id === grid.id);

  const chooseSupplier = (id: string) => {
    if (id === supplierId) return;
    setSupplierId(id);
    const preset = suppliers.find((p: SupplierPreset) => p.id === id);
    const national = preset && nationalValues(preset.year);
    if (!preset || !national) return; // "Other": amounts are typed by hand
    setDraft((current) => applySupplierPreset(current, preset, national));
    setReferences((current) => ({ ...current, supplier: preset.reference }));
    setCheckNotice(true);
  };

  const chooseGasSupplier = (id: string) => {
    if (id === gasSupplierId) return;
    setGasSupplierId(id);
    const preset = gasSuppliers.find((p: SupplierPreset) => p.id === id);
    const national = preset && nationalValues(preset.year);
    if (!preset || !national) return; // "Other": amounts are typed by hand
    setDraft((current) => applyGasSupplierPreset(current, preset, national));
    setReferences((current) => ({ ...current, gasSupplier: preset.reference }));
    setCheckNotice(true);
  };

  const applyGrid = (preset: GridPreset, next: { connection?: string; sjv?: GasSjv }) => {
    setGrid({ id: preset.id, ...next });
    if (!next.connection) return;
    const connection = next.connection;
    setDraft((current) => applyGridPreset(current, preset, { connection, sjv: next.sjv, hasGas }));
    setReferences((current) => ({ ...current, grid: preset.reference }));
  };

  const chooseGrid = (id: string) => {
    const preset = grids.find((g) => g.id === id);
    if (!preset) {
      setGrid({});
      return;
    }
    const keep = preset.electricity.some((e) => e.connection === grid.connection);
    applyGrid(preset, { connection: keep ? grid.connection : undefined, sjv: grid.sjv });
  };

  const source = (reference?: Reference) =>
    reference && (
      <IonItem lines="none">
        <IonLabel className="ion-text-wrap">
          <IonNote className="tariffs__help">
            {t('tariffs.presets.source', { date: reference.date })}{' '}
            <a href={reference.url} target="_blank" rel="noreferrer noopener">
              {new URL(reference.url).hostname}
            </a>
          </IonNote>
        </IonLabel>
      </IonItem>
    );

  const sectionOf = (field: DraftField): SectionId => {
    if (['grid', 'gridGas', 'gridUnit'].includes(field)) return 'grid';
    if (
      [
        'gasType',
        'perM3',
        'markupPerM3',
        'energyTaxPerM3',
        'gasVatPercent',
        'supplierGasPerMonth',
      ].includes(field)
    )
      return 'gas';
    return 'electricity';
  };

  const section = (id: SectionId, title: string, children: ReactNode) => (
    <IonAccordion value={id} id={`section-${id}`}>
      <IonItem slot="header">
        <IonLabel className="ion-text-wrap">
          <h2>{title}</h2>
          <p>
            {sectionSummary(draft, id, (key, options) =>
              (t as (k: string, o?: unknown) => string)(key, options),
            )}
          </p>
        </IonLabel>
      </IonItem>
      <div slot="content">{children}</div>
    </IonAccordion>
  );

  const submit = () => {
    const result = fromDraft(draft);
    const duplicate = takenDates.includes(draft.validFrom);
    if (!result.ok || duplicate) {
      const fields = result.ok ? [] : result.fields;
      setInvalid(new Set([...fields, ...(duplicate ? ['validFrom' as const] : [])]));
      // Open the sections that contain an invalid field and scroll to the first one.
      const sections = [...new Set(fields.map(sectionOf))];
      setOpen((current) => [...new Set([...current, ...sections])]);
      if (sections[0]) {
        const first = sections[0];
        setTimeout(() => document.getElementById(`section-${first}`)?.scrollIntoView?.(), 0);
      }
      return;
    }
    onSave(result.period);
  };

  return (
    <>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={onCancel}>{t('common.cancel')}</IonButton>
          </IonButtons>
          <IonTitle>{t('tariffs.periodTitle')}</IonTitle>
          <IonButtons slot="end">
            <IonButton strong onClick={submit}>
              {t('tariffs.save')}
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {invalid.size > 0 && (
          <p className="tariffs__error" role="alert">
            {t('tariffs.formInvalid')}
          </p>
        )}
        <IonList inset>
          <IonItem>
            <IonInput
              label={t('tariffs.fields.name')}
              labelPlacement="stacked"
              value={draft.name}
              maxlength={40}
              placeholder={t('tariffs.namePeriodPlaceholder')}
              helperText={t('tariffs.namePeriodHelp')}
              onIonInput={(event) => set('name', String(event.detail.value ?? ''))}
            />
          </IonItem>
          <IonItem>
            <IonInput
              label={t('tariffs.fields.validFrom')}
              labelPlacement="stacked"
              type="date"
              value={draft.validFrom}
              helperText={t('tariffs.validFromHelp')}
              errorText={t('tariffs.invalidDate')}
              className={invalid.has('validFrom') ? 'ion-invalid ion-touched' : undefined}
              onIonInput={(event) => set('validFrom', String(event.detail.value ?? ''))}
            />
          </IonItem>
        </IonList>

        <IonAccordionGroup
          multiple
          value={open}
          onIonChange={(event) => {
            const next = openSectionsFrom(event);
            if (next) setOpen(next);
          }}
        >
          {section(
            'grid',
            t('tariffs.presets.grid'),
            <IonList>
              <IonItem>
                <IonSelect
                  label={t('tariffs.presets.grid')}
                  labelPlacement="stacked"
                  interface="popover"
                  value={grid.id ?? 'other'}
                  onIonChange={(event) => chooseGrid(String(event.detail.value))}
                >
                  <IonSelectOption value="other">{t('tariffs.presets.other')}</IonSelectOption>
                  {grids.map((g) => (
                    <IonSelectOption key={g.id} value={g.id}>
                      {g.operator} {g.year}
                    </IonSelectOption>
                  ))}
                </IonSelect>
              </IonItem>
              {chosenGrid && (
                <IonItem>
                  <IonSelect
                    label={t('tariffs.presets.connection')}
                    labelPlacement="stacked"
                    placeholder="—"
                    interface="popover"
                    value={grid.connection}
                    onIonChange={(event) =>
                      applyGrid(chosenGrid, {
                        connection: String(event.detail.value),
                        sjv: grid.sjv,
                      })
                    }
                  >
                    {chosenGrid.electricity.map((e) => (
                      <IonSelectOption key={e.connection} value={e.connection}>
                        {e.connection}
                      </IonSelectOption>
                    ))}
                  </IonSelect>
                </IonItem>
              )}
              {chosenGrid && hasGas && chosenGrid.gas && (
                <IonItem>
                  <IonSelect
                    label={t('tariffs.presets.sjv')}
                    labelPlacement="stacked"
                    placeholder="—"
                    interface="popover"
                    value={grid.sjv}
                    onIonChange={(event) =>
                      applyGrid(chosenGrid, {
                        connection: grid.connection,
                        sjv: String(event.detail.value) as GasSjv,
                      })
                    }
                  >
                    {GAS_SJV_BANDS.map((band) => (
                      <IonSelectOption key={band} value={band}>
                        {t(`tariffs.presets.sjvBands.${band}`)}
                      </IonSelectOption>
                    ))}
                  </IonSelect>
                </IonItem>
              )}
              {chosenGrid && source(references.grid)}
              <IonItem lines="none">
                <IonSegment
                  value={draft.gridUnit}
                  aria-label={t('tariffs.gridUnit')}
                  onIonChange={(event) => set('gridUnit', String(event.detail.value))}
                >
                  {(['day', 'month'] as const).map((unit) => (
                    <IonSegmentButton key={unit} value={unit}>
                      <IonLabel>{t(`tariffs.gridUnits.${unit}`)}</IonLabel>
                    </IonSegmentButton>
                  ))}
                </IonSegment>
              </IonItem>
              {amount(
                'grid',
                draft.gridUnit === 'day' ? '€/dag' : '€/mnd',
                t(hasGas ? 'tariffs.gridHelpGas' : 'tariffs.gridHelp'),
                hasGas ? t('tariffs.fields.gridElectricity') : undefined,
              )}
              {hasGas &&
                amount(
                  'gridGas',
                  draft.gridUnit === 'day' ? '€/dag' : '€/mnd',
                  t('tariffs.gridGasHelp'),
                )}
            </IonList>,
          )}
          {section(
            'electricity',
            t('tariffs.electricity'),
            <IonList>
              <IonItem>
                <IonSegment
                  value={draft.electricityType}
                  onIonChange={(event) => set('electricityType', String(event.detail.value))}
                >
                  {(['single', 'double', 'dynamic'] as const).map((type) => (
                    <IonSegmentButton key={type} value={type}>
                      <IonLabel>{t(`tariffs.types.${type}`)}</IonLabel>
                    </IonSegmentButton>
                  ))}
                </IonSegment>
              </IonItem>
              {dynamic && (
                <>
                  <IonItem>
                    <IonSelect
                      label={t('tariffs.presets.chooseSupplier')}
                      labelPlacement="stacked"
                      interface="popover"
                      value={supplierId}
                      onIonChange={(event) => chooseSupplier(String(event.detail.value))}
                    >
                      <IonSelectOption value="other">{t('tariffs.presets.other')}</IonSelectOption>
                      {suppliers.map((p) => (
                        <IonSelectOption key={p.id} value={p.id}>
                          {p.name}
                        </IonSelectOption>
                      ))}
                    </IonSelect>
                  </IonItem>
                  {supplierId !== 'other' && source(references.supplier)}
                </>
              )}
              {draft.electricityType === 'single' &&
                amount('perKwh', '€/kWh', t('tariffs.inclHelp'))}
              {draft.electricityType === 'double' && [
                amount('normalPerKwh', '€/kWh', t('tariffs.inclHelp')),
                amount('offPeakPerKwh', '€/kWh', t('tariffs.offPeakHelp')),
              ]}
              {dynamic && [
                amount('markupPerKwh', '€/kWh', t('tariffs.markupHelp')),
                amount('energyTaxPerKwh', '€/kWh', t('tariffs.energyTaxHelp')),
                amount('vatPercent', '%'),
              ]}
              {hasExport && (
                <>
                  <IonListHeader className="tariffs__subheader">
                    {t('tariffs.export')}
                  </IonListHeader>
                  {dynamic ? (
                    <>
                      <IonItem>
                        <IonLabel className="ion-text-wrap">
                          <span className="tariffs__row-label">{t('tariffs.exportPrice')}</span>
                          <IonNote className="tariffs__help">
                            {t('tariffs.exportPriceHelp')}
                          </IonNote>
                        </IonLabel>
                      </IonItem>
                      {amount(
                        'feePerKwh',
                        '€/kWh',
                        t('tariffs.dynamicFeeHelp'),
                        t('tariffs.fields.dynamicFeePerKwh'),
                      )}
                      {toggle('refundMarkupOnExport', t('tariffs.refundMarkupHelp'))}
                      {draft.dynamicMarkupPerKwh !== '' && (
                        <IonItem>
                          <IonLabel className="ion-text-wrap">
                            <span className="tariffs__row-label">
                              {t('tariffs.legacyMarkup', { amount: draft.dynamicMarkupPerKwh })}
                            </span>
                            <IonNote className="tariffs__help">
                              {t('tariffs.legacyMarkupHelp')}
                            </IonNote>
                          </IonLabel>
                          <IonButton
                            slot="end"
                            fill="clear"
                            onClick={() => set('dynamicMarkupPerKwh', '')}
                          >
                            {t('tariffs.legacyMarkupRemove')}
                          </IonButton>
                        </IonItem>
                      )}
                    </>
                  ) : (
                    [
                      amount('compensationPerKwh', '€/kWh', t('tariffs.compensationHelp')),
                      amount('feePerKwh', '€/kWh', t('tariffs.feeHelp')),
                    ]
                  )}
                </>
              )}
              <IonListHeader className="tariffs__subheader">{t('tariffs.fixed')}</IonListHeader>
              {toggle('fixedExclVat', t('tariffs.fixedExclVatHelp'))}
              {amount('supplierPerMonth', '€/mnd', t('tariffs.supplierHelp'))}
              {amount('taxReductionPerYear', '€/jaar', t('tariffs.taxReductionHelp'))}
            </IonList>,
          )}
          {hasGas &&
            section(
              'gas',
              t('tariffs.gas'),
              <IonList>
                <IonItem>
                  <IonSegment
                    value={draft.gasType}
                    onIonChange={(event) => set('gasType', String(event.detail.value))}
                  >
                    {(['fixed', 'dynamic'] as const).map((type) => (
                      <IonSegmentButton key={type} value={type}>
                        <IonLabel>{t(`tariffs.gasTypes.${type}`)}</IonLabel>
                      </IonSegmentButton>
                    ))}
                  </IonSegment>
                </IonItem>
                {draft.gasType === 'fixed' && amount('perM3', '€/m³', t('tariffs.inclHelp'))}
                {draft.gasType === 'dynamic' && (
                  <>
                    <IonItem>
                      <IonSelect
                        label={t('tariffs.presets.chooseGasSupplier')}
                        labelPlacement="stacked"
                        interface="popover"
                        value={gasSupplierId}
                        onIonChange={(event) => chooseGasSupplier(String(event.detail.value))}
                      >
                        <IonSelectOption value="other">
                          {t('tariffs.presets.other')}
                        </IonSelectOption>
                        {gasSuppliers.map((p) => (
                          <IonSelectOption key={p.id} value={p.id}>
                            {p.name}
                          </IonSelectOption>
                        ))}
                      </IonSelect>
                    </IonItem>
                    {gasSupplierId !== 'other' && source(references.gasSupplier)}
                  </>
                )}
                {draft.gasType === 'dynamic' && [
                  amount('markupPerM3', '€/m³', t('tariffs.markupHelp')),
                  amount('energyTaxPerM3', '€/m³', t('tariffs.energyTaxHelp')),
                  amount('gasVatPercent', '%'),
                ]}
                {amount('supplierGasPerMonth', '€/mnd')}
              </IonList>,
            )}
        </IonAccordionGroup>
        <IonAlert
          isOpen={checkNotice}
          header={t('tariffs.presets.checkTitle')}
          message={t('tariffs.presets.checkBody')}
          buttons={[t('tariffs.presets.ok')]}
          onDidDismiss={() => setCheckNotice(false)}
        />
        <IonNote className="tariffs__note">{t('tariffs.statementHint')}</IonNote>
      </IonContent>
    </>
  );
}
