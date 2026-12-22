const Svg = ({ children, size = 24 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">{children}</svg>
);
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' };

export const PlayIcon = () => <Svg><path d="M7 4.600v14.800a.9.9 0 0 0 1.400.7l11-7.400a.9.9 0 0 0 0-1.500l-11-7.300a.9.9 0 0 0-1.400.7z" fill="currentColor" /></Svg>;
export const PauseIcon = () => <Svg><rect x="5.500" y="4" width="4.500" height="16" rx="1.500" fill="currentColor" /><rect x="14" y="4" width="4.500" height="16" rx="1.500" fill="currentColor" /></Svg>;
export const SoundIcon = ({ off }) => (
  <Svg>
    <path d="M4 9.500v5h3.500l5 4.200V5.300l-5 4.200z" fill="currentColor" />
    {off ? <path d="m16 9.500 5 5m0-5-5 5" {...line} /> : <path d="M16 9a4.200 4.200 0 0 1 0 6m2.700-8.700a8 8 0 0 1 0 11.400" {...line} />}
  </Svg>
);
export const BeanIcon = ({ full }) => (
  <Svg size={30}>
    <g transform="rotate(35 12 12)">
      <ellipse cx="12" cy="12" rx="6.500" ry="9.200" fill={full ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.800" />
      <path d="M12 3.500c-3.200 4 3.200 9-0 17" fill="none" stroke={full ? '#fff6e3' : 'currentColor'} strokeWidth="1.800" />
    </g>
  </Svg>
);
export const Mark = () => (
  <svg viewBox="0 0 24 32" width="24" height="32" aria-hidden="true" focusable="false">
    <path d="M1 2h22l-3.200 28H4.200z" fill="#fff6e3" />
    <path d="M1.900 9.500h20.200l-.8 7H2.700z" fill="#d98a45" />
    <path d="M2.700 16.500h18.600l-.8 6.500h-17z" fill="#a81c3d" />
    <path d="M3.500 23h17l-.7 7H4.200z" fill="#36101c" />
  </svg>
);
