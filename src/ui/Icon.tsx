const PATHS = {
  undo: 'M8 5 4 9l4 4M4 9h9a5 5 0 0 1 0 10h-3', redo: 'm16 5 4 4-4 4M20 9h-9a5 5 0 0 0 0 10h3',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'm6 6 12 12M18 6 6 18', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5',
  eye: 'M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', eyeOff: 'M4 4l16 16M9.5 5.9A10 10 0 0 1 12 5.5C18 5.5 22 12 22 12a17 17 0 0 1-3 3.6M6 7.6A16 16 0 0 0 2 12s4 6.5 10 6.5c1.400 0 2.700-.3 3.800-.8',
  generator: 'M12 3c5 3 5 15 0 18M12 3c-5 3-5 15 0 18M3 12c3-5 15-5 18 0M3 12c3 5 15 5 18 0', modifier: 'M4 7h9M17 7h3M15 4.500v5M4 17h3M11 17h9M9 14.500v5', art: 'M5 19 9 7l6 8 4-10M5 19h.01M19 5h.01', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', page: 'M6 3h9l4 4v14H6ZM15 3v4h4',
  up: 'm6 14 6-6 6 6', down: 'm6 10 6 6 6-6', copy: 'M9 9h11v11H9ZM5 15H4V4h11v1', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', star: 'm12 4 2.500 5.200 5.700.7-4.200 3.900 1.100 5.600L12 16.700l-5.100 2.700L8 13.800 3.800 9.900l5.700-.7Z',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', warn: 'M12 4 2.500 20h19ZM12 10v4M12 17v.01', dice: 'M4 4h16v16H4ZM8.500 8.500v.01M15.500 8.500v.01M12 12v.01M8.500 15.500v.01M15.500 15.500v.01', lock: 'M6 11h12v9H6ZM8.500 11V8a3.500 3.500 0 0 1 7 0v3', chevron: 'm9 6 6 6-6 6',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
