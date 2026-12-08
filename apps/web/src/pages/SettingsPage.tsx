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
  IonListHeader,
  IonModal,
  IonNote,
  IonPage,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonTitle,
  IonToggle,
  IonToolbar,
} from '@ionic/react';
import { checkmark } from 'ionicons/icons';
import { EMON_NAME_MAX, formatDynamicPart, kitGeneration, type Capabilities } from '@p1/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import EmonSelector from '../components/EmonSelector';
import ToolbarLogo from '../components/ToolbarLogo';
import FestiveDecoration from '../festive/FestiveDecoration';
import EmonIdForm from '../components/EmonIdForm';
import AboutSection from '../components/AboutSection';
import InstallSheet from '../install/InstallSheet';
import { OFFERABLE, useInstall } from '../install/useInstall';
import { useSession } from '../session/context';
import { useSettings } from '../settings/context';
import { LanguageSchema, ThemeSchema } from '../settings/storage';
import { api } from '../api/client';
import { dateFormat } from '../i18n/dates';

const dateTime = () => dateFormat({ dateStyle: 'medium', timeStyle: 'short' });

/** Shows only what this household actually has: no export row without export, etc. */
function MeterInfo({ capabilities }: { capabilities: Capabilities }) {
  const { t } = useTranslation();
  const measured = [
    t('settings.measuredElectricity'),
    ...(capabilities.hasExport ? [t('settings.export')] : []),
    ...(capabilities.hasGas ? [t('settings.gas')] : []),
  ];
  const counters = {
    'as-named': t('settings.countersAsNamed'),
    swapped: t('settings.countersSwapped'),
    unknown: t('settings.countersUnknown'),
  }[capabilities.counterOrientation];

  return (
    <>
      {/* Long values go under the label: next to it they squeezed the label to a sliver on
          narrow screens, making the card extremely tall (iPhone). */}
      <IonItem>
        <IonLabel className="ion-text-wrap">
          <h3>{t('settings.measured')}</h3>
          <p>{measured.join(', ')}</p>
        </IonLabel>
      </IonItem>
      <IonItem>
        <IonLabel className="ion-text-wrap">
          <h3>{t('settings.counters')}</h3>
          <p>{counters}</p>
          {capabilities.counterOrientation === 'swapped' && (
            <p>{t('settings.countersSwappedHelp')}</p>
          )}
        </IonLabel>
      </IonItem>
      <IonItem>
        <IonLabel>{t('settings.lastSeen')}</IonLabel>
        <IonNote slot="end">{dateTime().format(new Date(capabilities.lastSeen))}</IonNote>
      </IonItem>
    </>
  );
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const { settings, emons, activeEmon, setTheme, setLanguage, setFestive, setGas, setEmonName } =
    useSettings();
  const { state, clear, switchTo, remove } = useSession();
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renameId, setRenameId] = useState<string | undefined>();
  const [nameFailed, setNameFailed] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeId, setRemoveId] = useState<string | undefined>();
  const defaultName = t('settings.nameDefault');
  const activeName = emons.find((emon) => emon.id === activeEmon)?.name;

  async function saveName(id: string, raw: string): Promise<void> {
    const name = raw.trim();
    setNameFailed(false);
    const result = id === activeEmon ? await api.putName(name) : await api.putNameFor(id, name);
    if (result.ok) setEmonName(id, name || undefined);
    else setNameFailed(true);
  }
  const install = useInstall();

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('settings.title')}</IonTitle>
          <EmonSelector />
          <ToolbarLogo />
        </IonToolbar>
        <FestiveDecoration />
      </IonHeader>
      <IonContent>
        <IonList inset>
          <IonListHeader>{t('settings.meter')}</IonListHeader>
          <IonItem>
            <IonLabel>{t('settings.emonId')}</IonLabel>
            <IonNote slot="end" className="settings__emon-id">
              {settings.emonId ? formatDynamicPart(settings.emonId) : '—'}
            </IonNote>
          </IonItem>
          {settings.emonId && kitGeneration(settings.emonId) ? (
            <IonItem>
              <IonLabel>{t('settings.kit')}</IonLabel>
              <IonNote slot="end">
                {t('settings.kitGeneration', { year: kitGeneration(settings.emonId) })}
              </IonNote>
            </IonItem>
          ) : null}
          {settings.emonId && (
            <IonItem button detail={false} onClick={() => setRenameId(activeEmon)}>
              <IonLabel className="ion-text-wrap">
                <h3>{t('settings.name')}</h3>
                {nameFailed && <p>{t('settings.nameFailed')}</p>}
              </IonLabel>
              <IonNote slot="end">{activeName || defaultName}</IonNote>
            </IonItem>
          )}
          <IonItem button detail={false} onClick={() => setChanging(true)}>
            <IonLabel color="primary">{t('settings.change')}</IonLabel>
          </IonItem>
          <IonItem button detail={false} onClick={() => setAdding(true)}>
            <IonLabel color="primary">{t('settings.add')}</IonLabel>
          </IonItem>
          <IonItem button detail={false} onClick={() => setConfirmRemove(true)}>
            <IonLabel color="danger">{t('settings.remove')}</IonLabel>
          </IonItem>
        </IonList>

        {emons.length >= 2 && (
          <IonList inset>
            <IonListHeader>{t('settings.myEmons')}</IonListHeader>
            {emons.map((emon) => {
              const name = emon.name || defaultName;
              const isActive = emon.id === activeEmon;
              return (
                <IonItem key={emon.id}>
                  <IonLabel
                    onClick={isActive ? undefined : () => void switchTo(emon.id)}
                    role={isActive ? undefined : 'button'}
                    aria-label={isActive ? undefined : t('settings.switchTo', { name })}
                  >
                    <h3>{name}</h3>
                    <p>{formatDynamicPart(emon.id)}</p>
                  </IonLabel>
                  {isActive && (
                    <IonIcon icon={checkmark} slot="end" aria-label={t('settings.active')} />
                  )}
                  <IonButton
                    slot="end"
                    fill="clear"
                    aria-label={t('settings.renameEmon', { name })}
                    onClick={() => setRenameId(emon.id)}
                  >
                    {t('settings.renameShort')}
                  </IonButton>
                  <IonButton
                    slot="end"
                    fill="clear"
                    color="danger"
                    aria-label={t('settings.removeEmon', { name })}
                    onClick={() => setRemoveId(emon.id)}
                  >
                    {t('settings.remove')}
                  </IonButton>
                </IonItem>
              );
            })}
          </IonList>
        )}

        <IonList inset>
          <IonListHeader>{t('settings.meterInfo')}</IonListHeader>
          {state.status === 'ready' && <MeterInfo capabilities={state.capabilities} />}
          {state.status === 'loading' && (
            <IonItem>
              <IonSpinner name="dots" slot="start" aria-hidden="true" />
              <IonLabel>{t('settings.loading')}</IonLabel>
            </IonItem>
          )}
          {state.status === 'error' && (
            <IonItem>
              <IonLabel className="ion-text-wrap">{t('settings.unavailable')}</IonLabel>
            </IonItem>
          )}
        </IonList>

        <IonList inset>
          <IonListHeader>{t('settings.costs')}</IonListHeader>
          <IonItem routerLink="/settings/tariffs" detail>
            <IonLabel>{t('settings.tariffs')}</IonLabel>
          </IonItem>
        </IonList>

        {state.status === 'ready' && state.capabilities.hasGas && (
          <IonList inset>
            <IonListHeader>{t('settings.gasAnalysis')}</IonListHeader>
            <IonItem>
              <IonToggle
                checked={settings.gas.enabled}
                onIonChange={(event) => setGas({ enabled: event.detail.checked })}
              >
                {t('settings.gasEnabled')}
              </IonToggle>
            </IonItem>
            {settings.gas.enabled && (
              <IonItem routerLink="/settings/gas" detail>
                <IonLabel>{t('gas.settingsTitle')}</IonLabel>
              </IonItem>
            )}
          </IonList>
        )}

        <IonList inset>
          <IonListHeader>{t('settings.display')}</IonListHeader>
          <IonItem>
            <IonLabel>{t('settings.theme')}</IonLabel>
          </IonItem>
          <IonItem>
            <IonSegment
              value={settings.theme}
              onIonChange={(event) => {
                const theme = ThemeSchema.safeParse(event.detail.value);
                if (theme.success) setTheme(theme.data);
              }}
            >
              <IonSegmentButton value="system">
                <IonLabel>{t('settings.themeSystem')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="light">
                <IonLabel>{t('settings.themeLight')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="dark">
                <IonLabel>{t('settings.themeDark')}</IonLabel>
              </IonSegmentButton>
            </IonSegment>
          </IonItem>
          <IonItem>
            <IonLabel>{t('settings.language')}</IonLabel>
          </IonItem>
          <IonItem>
            {/* Language names in their own language, so they can be found in either. */}
            <IonSegment
              className="language-segment"
              value={settings.language}
              onIonChange={(event) => {
                const language = LanguageSchema.safeParse(event.detail.value);
                if (language.success) setLanguage(language.data);
              }}
            >
              <IonSegmentButton value="system">
                <IonLabel>{t('settings.languageSystem')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="nl" lang="nl">
                <IonLabel>{t('settings.languageNl')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="en" lang="en">
                <IonLabel>{t('settings.languageEn')}</IonLabel>
              </IonSegmentButton>
            </IonSegment>
          </IonItem>
          <IonItem>
            <IonToggle
              checked={settings.festive}
              onIonChange={(event) => setFestive(event.detail.checked)}
            >
              {t('settings.festive')}
            </IonToggle>
          </IonItem>
        </IonList>

        {install.method !== 'installed' && (
          <IonList inset>
            <IonListHeader>{t('settings.app')}</IonListHeader>
            {OFFERABLE.has(install.method) ? (
              <IonItem button detail={false} onClick={install.start}>
                <IonLabel color="primary">{t('settings.installApp')}</IonLabel>
              </IonItem>
            ) : (
              <IonItem>
                <IonLabel className="ion-text-wrap">
                  <IonNote>{t('settings.installUnsupported')}</IonNote>
                </IonLabel>
              </IonItem>
            )}
          </IonList>
        )}
        <InstallSheet
          method={install.method}
          isOpen={install.sheetOpen}
          onClose={install.closeSheet}
        />

        {/* On desktop About is its own item in the side menu. */}
        <AboutSection className="settings__about" />

        <IonModal isOpen={changing} onDidDismiss={() => setChanging(false)}>
          <IonHeader>
            <IonToolbar>
              <IonTitle>{t('settings.changeTitle')}</IonTitle>
              <IonButtons slot="end">
                <IonButton onClick={() => setChanging(false)}>{t('common.close')}</IonButton>
              </IonButtons>
            </IonToolbar>
          </IonHeader>
          <IonContent className="ion-padding">
            <EmonIdForm onDone={() => setChanging(false)} />
          </IonContent>
        </IonModal>

        <IonModal isOpen={adding} onDidDismiss={() => setAdding(false)}>
          <IonHeader>
            <IonToolbar>
              <IonTitle>{t('settings.addTitle')}</IonTitle>
              <IonButtons slot="end">
                <IonButton onClick={() => setAdding(false)}>{t('common.close')}</IonButton>
              </IonButtons>
            </IonToolbar>
          </IonHeader>
          <IonContent className="ion-padding">
            <EmonIdForm mode="add" onDone={() => setAdding(false)} />
          </IonContent>
        </IonModal>

        <IonAlert
          isOpen={renameId !== undefined}
          header={t('settings.nameTitle')}
          message={t('settings.nameHint')}
          inputs={[
            {
              name: 'name',
              type: 'text',
              value: emons.find((emon) => emon.id === renameId)?.name ?? '',
              placeholder: defaultName,
              attributes: { maxlength: EMON_NAME_MAX },
            },
          ]}
          buttons={[
            { text: t('common.cancel'), role: 'cancel' },
            {
              text: t('settings.save'),
              handler: (data: { name?: string }) => {
                if (renameId) void saveName(renameId, data.name ?? '');
              },
            },
          ]}
          onDidDismiss={() => setRenameId(undefined)}
        />

        <IonAlert
          isOpen={removeId !== undefined}
          header={t('settings.removeEmonConfirmTitle')}
          message={t('settings.removeEmonConfirmText')}
          buttons={[
            { text: t('common.cancel'), role: 'cancel' },
            {
              text: t('settings.remove'),
              role: 'destructive',
              handler: () => {
                if (removeId) void remove(removeId);
              },
            },
          ]}
          onDidDismiss={() => setRemoveId(undefined)}
        />

        <IonAlert
          isOpen={confirmRemove}
          header={t('settings.removeConfirmTitle')}
          message={t('settings.removeConfirmText')}
          buttons={[
            { text: t('common.cancel'), role: 'cancel' },
            { text: t('settings.remove'), role: 'destructive', handler: () => void clear() },
          ]}
          onDidDismiss={() => setConfirmRemove(false)}
        />
      </IonContent>
    </IonPage>
  );
}
