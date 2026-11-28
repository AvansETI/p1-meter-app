import {
  IonAlert,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonNote,
  IonPage,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToast,
  IonToolbar,
} from '@ionic/react';
import type { GridPreset, NationalValues, SupplierPreset } from '@p1/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createOutline, trashOutline } from 'ionicons/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { api, type FieldError, type PresetKind } from '../api/client';
import { useAdmin } from './context';
import { GridForm, NationalForm, SupplierForm, type SaveHandler } from './PresetForms';
import { PRESETS_KEY, usePresets } from './usePresets';

type Editing =
  | { kind: 'grids'; item?: GridPreset }
  | { kind: 'national'; item?: NationalValues }
  | { kind: 'suppliers'; item?: SupplierPreset };

interface Deleting {
  kind: PresetKind;
  id: string | number;
  label: string;
}

const byYearThenName = <T extends { year: number }>(items: T[], name: (item: T) => string) =>
  [...items].sort((a, b) => a.year - b.year || name(a).localeCompare(name(b)));

function Rows({
  rows,
  onAdd,
}: {
  rows: {
    key: string | number;
    title: string;
    note: string;
    edit: () => void;
    remove: () => void;
  }[];
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  return (
    <IonList inset>
      {rows.length === 0 && (
        <IonItem>
          <IonLabel className="ion-text-wrap">
            <IonNote>{t('admin.empty')}</IonNote>
          </IonLabel>
        </IonItem>
      )}
      {rows.map((row) => (
        <IonItem key={row.key}>
          <IonLabel className="ion-text-wrap">
            <h3>{row.title}</h3>
            <p>{row.note}</p>
          </IonLabel>
          <IonButton
            slot="end"
            fill="clear"
            aria-label={`${t('admin.edit')} ${row.title}`}
            onClick={row.edit}
          >
            <IonIcon icon={createOutline} slot="icon-only" aria-hidden="true" />
          </IonButton>
          <IonButton
            slot="end"
            fill="clear"
            color="medium"
            aria-label={`${t('admin.delete')} ${row.title}`}
            onClick={row.remove}
          >
            <IonIcon icon={trashOutline} slot="icon-only" aria-hidden="true" />
          </IonButton>
        </IonItem>
      ))}
      <IonItem button detail={false} onClick={onAdd}>
        <IonLabel color="primary">{t('admin.add')}</IonLabel>
      </IonItem>
    </IonList>
  );
}

/** Dashboard for the presets (docs/design/2026-11-28-admin-dashboard.md §6). */
export default function AdminPage() {
  const { t } = useTranslation();
  const { isAdmin, checked, logout } = useAdmin();
  const client = useQueryClient();
  const { table } = usePresets();
  const [kind, setKind] = useState<PresetKind>('grids');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (checked && !isAdmin) return <Navigate to="/" replace />;

  const saved = async (
    savedKind: PresetKind,
    id: string | number,
    preset: unknown,
  ): Promise<FieldError[] | undefined> => {
    const result = await api.savePreset(savedKind, id, preset);
    if (result.ok) {
      await client.invalidateQueries({ queryKey: PRESETS_KEY });
      setEditing(null);
      return undefined;
    }
    return result.fields?.length ? result.fields : [{ path: '', message: t('admin.saveError') }];
  };

  const remove = async (target: Deleting) => {
    const result = await api.deletePreset(target.kind, target.id);
    if (result.ok) {
      await client.invalidateQueries({ queryKey: PRESETS_KEY });
    } else if (result.error === 'conflict') {
      setNotice(t('admin.inUse', { ids: (result.usedBy ?? []).join(', ') }));
    } else {
      setNotice(t('admin.deleteError'));
    }
  };

  const saveGrid: SaveHandler<GridPreset> = (preset) => saved('grids', preset.id, preset);
  const saveNational: SaveHandler<NationalValues> = (preset) =>
    saved('national', preset.year, preset);
  const saveSupplier: SaveHandler<SupplierPreset> = (preset) =>
    saved('suppliers', preset.id, preset);

  const rowsOfGrids = byYearThenName(table.grids, (g) => g.operator).map((g) => ({
    key: g.id,
    title: `${g.year} · ${g.operator}`,
    note: g.electricity.map((e) => e.connection).join(', '),
    edit: () => setEditing({ kind: 'grids', item: g }),
    remove: () => setDeleting({ kind: 'grids', id: g.id, label: `${g.year} · ${g.operator}` }),
  }));
  const rowsOfNational = [...table.national]
    .sort((a, b) => a.year - b.year)
    .map((n) => ({
      key: n.year,
      title: String(n.year),
      note: t('admin.nationalNote', { vat: n.vatPercent }),
      edit: () => setEditing({ kind: 'national', item: n }),
      remove: () => setDeleting({ kind: 'national', id: n.year, label: String(n.year) }),
    }));
  const rowsOfSuppliers = byYearThenName(table.suppliers, (s) => s.supplier).map((s) => ({
    key: s.id,
    title: `${s.year} · ${s.name}`,
    note: s.supplier,
    edit: () => setEditing({ kind: 'suppliers', item: s }),
    remove: () => setDeleting({ kind: 'suppliers', id: s.id, label: `${s.year} · ${s.name}` }),
  }));

  const close = () => setEditing(null);

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('admin.title')}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={() => void logout()}>{t('admin.logout')}</IonButton>
          </IonButtons>
        </IonToolbar>
        <IonToolbar>
          <IonSegment
            value={kind}
            onIonChange={(event) => setKind(event.detail.value as PresetKind)}
          >
            <IonSegmentButton value="grids">
              <IonLabel>{t('admin.segments.grids')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="national">
              <IonLabel>{t('admin.segments.national')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="suppliers">
              <IonLabel>{t('admin.segments.suppliers')}</IonLabel>
            </IonSegmentButton>
          </IonSegment>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {kind === 'grids' && (
          <Rows rows={rowsOfGrids} onAdd={() => setEditing({ kind: 'grids' })} />
        )}
        {kind === 'national' && (
          <Rows rows={rowsOfNational} onAdd={() => setEditing({ kind: 'national' })} />
        )}
        {kind === 'suppliers' && (
          <Rows rows={rowsOfSuppliers} onAdd={() => setEditing({ kind: 'suppliers' })} />
        )}

        <IonModal isOpen={editing !== null} backdropDismiss={false} onDidDismiss={close}>
          {editing?.kind === 'grids' && (
            <GridForm initial={editing.item} onCancel={close} onSave={saveGrid} />
          )}
          {editing?.kind === 'national' && (
            <NationalForm initial={editing.item} onCancel={close} onSave={saveNational} />
          )}
          {editing?.kind === 'suppliers' && (
            <SupplierForm initial={editing.item} onCancel={close} onSave={saveSupplier} />
          )}
        </IonModal>

        <IonAlert
          isOpen={deleting !== null}
          header={t('admin.deleteTitle')}
          message={deleting ? t('admin.deleteText', { name: deleting.label }) : ''}
          buttons={[
            { text: t('common.cancel'), role: 'cancel' },
            {
              text: t('admin.delete'),
              role: 'destructive',
              handler: () => {
                if (deleting) void remove(deleting);
              },
            },
          ]}
          onDidDismiss={() => setDeleting(null)}
        />
        <IonToast
          isOpen={notice !== null}
          message={notice ?? ''}
          duration={6000}
          onDidDismiss={() => setNotice(null)}
        />
      </IonContent>
    </IonPage>
  );
}
