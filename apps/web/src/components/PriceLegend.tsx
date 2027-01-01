/** Names the price series of a chart by their marks; nothing without prices. */
export default function PriceLegend({
  items,
}: {
  items: Array<{
    mark: 'buy' | 'sell' | 'gas' | 'buy-bar' | 'sell-bar' | 'average';
    label: string;
  }>;
}) {
  if (items.length === 0) return null;
  return (
    <p className="price-legend">
      {items.map(({ mark, label }) => (
        <span key={mark}>
          <span className={`price-legend__mark price-legend__mark--${mark}`} aria-hidden="true" />
          {label}
        </span>
      ))}
    </p>
  );
}
