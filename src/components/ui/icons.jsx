// Minimal stroke icon set (inline SVG, no dependency). 16px grid, currentColor.
const paths = {
  dashboard: 'M2 2h5v6H2zM9 2h5v3H9zM9 7h5v7H9zM2 10h5v4H2z',
  twin: 'M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5V14.5',
  simulate: 'M2 13 6 8l3 3 5-7M10 4h4v4',
  wrench: 'M10.5 2a3.5 3.5 0 0 0-3.2 4.9L2 12.2 3.8 14l5.3-5.3A3.5 3.5 0 0 0 14 5.5l-2 2-2-.5-.5-2 2-2z',
  advisor: 'M3 3h10v7H8l-3 3v-3H3z',
  bearing: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14',
  factory: 'M1.5 14V7l4 2.5V7l4 2.5V4h5v10z',
  line: 'M2 8h12M2 4h12M2 12h12',
  machine: 'M3 4h10v8H3zM6 12v2M10 12v2M5 7h2M9 7h2',
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  sidebar: 'M2 3h12v10H2zM6 3v10',
  single: 'M2 3h12v10H2z',
  dual: 'M2 3h12v10H2zM8 3v10',
  triple: 'M2 3h12v10H2zM6 3v10M10.5 3v10',
  focus: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
  expand: 'M9.5 2H14v4.5M14 2 9 7M6.5 14H2V9.5M2 14l5-5',
  collapse: 'M14 6.5H9.5V2M9.5 6.5 14 2M2 9.5h4.5V14M6.5 9.5 2 14',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  search: 'M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.5 10.5 14 14',
  bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 13.5a1.5 1.5 0 0 0 3 0',
  reset: 'M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5',
  target: 'M8 2v2.5M8 11.5V14M2 8h2.5M11.5 8H14M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  layers: 'M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3',
  user: 'M8 2.5a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5zM3 14c.6-2.6 2.6-4 5-4s4.4 1.4 5 4',
  logout: 'M6 2.5H3v11h3M10 5l3 3-3 3M13 8H6',
  info: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 7v4.5M8 4.8v.2',
  alert: 'M8 2 14.5 13.5h-13zM8 6.5v3.5M8 11.8v.2',
  check: 'M3 8.5 6.5 12 13 4.5',
  chat: 'M2.5 3h11v8h-6l-3 2.5V11h-2z',
  plus: 'M8 3v10M3 8h10',
  download: 'M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10',
  clock: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3.5l2.5 1.5',
};

export function Icon({ name, size = 16, strokeWidth = 1.5, title, ...rest }) {
  const d = paths[name];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} {...rest}>
      {title && <title>{title}</title>}
      {d && <path d={d} />}
    </svg>
  );
}

export const ICON_NAMES = Object.keys(paths);
