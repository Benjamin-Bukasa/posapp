export default function RestaurantTableSymbol({ number = "+", capacity = 4 }) {
  const seats = Math.max(1, Math.min(8, Number(capacity) || 4));
  const positions = seats === 1 ? [[60, 6, 0]] : seats === 2 ? [[60, 6, 0], [60, 74, 0]] : seats <= 4
    ? [[60, 6, 0], [112, 40, 90], [60, 74, 0], [8, 40, 90]].slice(0, seats)
    : [
        ...Array.from({ length: Math.ceil((seats - 2) / 2) }, (_, i) => [36 + i * (48 / Math.max(1, Math.ceil((seats - 2) / 2) - 1)), 6, 0]),
        [112, 40, 90],
        ...Array.from({ length: Math.floor((seats - 2) / 2) }, (_, i) => [36 + i * (48 / Math.max(1, Math.floor((seats - 2) / 2) - 1)), 74, 0]),
        [8, 40, 90],
      ];
  return (
    <svg viewBox="0 0 120 80" width="90" height="60" className="pointer-events-none shrink-0" aria-hidden="true">
      {positions.map(([x, y, rotation], index) => <rect key={index} x={x - 9} y={y - 5} width="18" height="10" rx="3" transform={`rotate(${rotation} ${x} ${y})`} fill="rgb(var(--accent))" stroke="currentColor" strokeWidth="1.5" />)}
      <rect x="24" y="18" width="72" height="44" rx="10" fill="rgb(var(--surface))" stroke="currentColor" strokeWidth="2" />
      <text x="60" y="46" textAnchor="middle" fill="currentColor" fontSize="17" fontWeight="600">{number}</text>
    </svg>
  );
}
