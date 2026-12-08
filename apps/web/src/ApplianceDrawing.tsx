const TEETH = Array.from({ length: 14 }, (_, index) => {
  const angle = Math.PI * (index / 13);
  return {
    x: 150 - 104 * Math.cos(angle),
    y: 205 - 165 * Math.sin(angle),
    rotation: 90 - (angle * 180) / Math.PI,
    width: index < 4 || index > 9 ? 30 : 21,
  };
});

/** A top view of the upper teeth. Each new version of an expander opens a little wider. */
export function ApplianceDrawing({ appliance, version }: { appliance: string; version: number }) {
  const gap = 8 + Math.min(version, 4) * 5;
  return (
    <svg
      className="drawing"
      viewBox="0 0 300 235"
      role="img"
      aria-label={`${appliance}, design version ${version}`}
    >
      {TEETH.map(({ x, y, rotation, width }) => (
        <rect
          key={x}
          className="tooth"
          x={-15}
          y={-width / 2}
          width={30}
          height={width}
          rx={9}
          transform={`translate(${x} ${y}) rotate(${-rotation - 90})`}
        />
      ))}
      {appliance.startsWith('Sleep') ? (
        <path className="splint" d="M46 205 C46 -15 254 -15 254 205" />
      ) : (
        <g className="metal">
          <path
            d={`M62 165 L${150 - gap} 140 M62 198 L${150 - gap} 165 M238 165 L${150 + gap} 140 M238 198 L${150 + gap} 165`}
          />
          <path className="screw" d={`M${150 - gap} 145 H${150 + gap} M${150 - gap} 160 H${150 + gap}`} />
          <rect x={138 - gap} y={132} width={20} height={41} rx={5} />
          <rect x={142 + gap} y={132} width={20} height={41} rx={5} />
        </g>
      )}
    </svg>
  );
}
