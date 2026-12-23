import { IonSpinner } from '@ionic/react';

/** A spinner with a message, for work that takes a few seconds. */
export default function Busy({ message }: { message: string }) {
  return (
    <p className="battery-busy" role="status">
      <IonSpinner name="crescent" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}
