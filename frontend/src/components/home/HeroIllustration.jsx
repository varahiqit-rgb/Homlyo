/**
 * Original hero illustration (drawn for HOMLYO, Phase 1): homes and
 * apartment buildings at dusk. Used instead of the existing hero photograph,
 * whose licence is not recorded (the photo files stay in src/assets, unused).
 */
const LIT = [
  [45, 230], [70, 230], [95, 230], [45, 262], [95, 262], [70, 294], [45, 326], [95, 326],
  [146, 180], [178, 180], [146, 214], [178, 248], [146, 282], [178, 316],
  [344, 250], [372, 250], [344, 284], [386, 318],
  [434, 210], [462, 244], [434, 278], [462, 312],
];

export default function HeroIllustration({ className }) {
  return (
    <svg
      className={className}
      viewBox="0 0 520 560"
      role="img"
      aria-label="Illustration of homes and apartment buildings at dusk"
      focusable="false"
    >
      <defs>
        <linearGradient id="hm-hero-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1446" />
          <stop offset=".6" stopColor="#3b2a86" />
          <stop offset="1" stopColor="#f2b33d" stopOpacity=".55" />
        </linearGradient>
        <linearGradient id="hm-hero-house" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#20294f" />
          <stop offset="1" stopColor="#0d1330" />
        </linearGradient>
        <linearGradient id="hm-hero-tower" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b3566" />
          <stop offset="1" stopColor="#141b3d" />
        </linearGradient>
      </defs>
      <rect width="520" height="560" rx="28" fill="url(#hm-hero-sky)" />
      <circle cx="400" cy="140" r="46" fill="#f2b33d" opacity=".9" />
      <g fill="url(#hm-hero-tower)">
        <rect x="30" y="210" width="90" height="300" />
        <rect x="132" y="160" width="74" height="350" />
        <rect x="330" y="230" width="80" height="280" />
        <rect x="420" y="190" width="70" height="320" />
      </g>
      <g fill="#f8d98a" opacity=".85">
        {LIT.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="12" height="10" />
        ))}
      </g>
      <path d="M0 470 C120 440 260 455 520 430 V560 H0 Z" fill="#0b1433" />
      <g transform="translate(190 300)">
        <path d="M0 110 L80 40 L160 110 Z" fill="#863bff" />
        <rect x="18" y="105" width="124" height="110" fill="url(#hm-hero-house)" />
        <rect x="66" y="150" width="28" height="65" rx="3" fill="#f2b33d" />
        <rect x="34" y="128" width="24" height="22" rx="3" fill="#f8d98a" />
        <rect x="102" y="128" width="24" height="22" rx="3" fill="#f8d98a" />
      </g>
      <path d="M0 520 C140 495 330 505 520 488 V560 H0 Z" fill="#070b1f" />
    </svg>
  );
}
