import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonList,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAdmin } from './context';

export default function LoginModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { login } = useAdmin();
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setPassword('');
    setFailed(false);
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    const ok = await login(password);
    setBusy(false);
    if (ok) close();
    else setFailed(true);
  };

  return (
    <IonModal isOpen={isOpen} onDidDismiss={close}>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('admin.login.title')}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={close}>{t('common.close')}</IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void submit();
          }}
        >
          <IonList inset>
            <IonItem>
              <IonInput
                label={t('admin.login.password')}
                labelPlacement="stacked"
                type="password"
                autocomplete="current-password"
                value={password}
                errorText={t('admin.login.failed')}
                className={failed ? 'ion-invalid ion-touched' : undefined}
                onIonInput={(event) => setPassword(String(event.detail.value ?? ''))}
              />
            </IonItem>
          </IonList>
          <IonButton
            expand="block"
            className="ion-margin"
            disabled={busy}
            onClick={() => void submit()}
          >
            {t('admin.login.submit')}
          </IonButton>
        </form>
      </IonContent>
    </IonModal>
  );
}
