import Hourglass from '../components/Hourglass';

/** The hourglass with a message, centred on the page, for work that takes a few seconds. */
export default function Busy({ message }: { message: string }) {
  return (
    <div className="battery-busy">
      <Hourglass label={message} />
    </div>
  );
}
