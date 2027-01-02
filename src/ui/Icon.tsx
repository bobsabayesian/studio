const PATHS = {
  undo: 'M8 5 4 9l4 4M4 9h9a5 5 0 0 1 0 10h-3', redo: 'm16 5 4 4-4 4M20 9h-9a5 5 0 0 0 0 10h3',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'm6 6 12 12M18 6 6 18', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5',
  eye: 'M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', eyeOff: 'M4 4l16 16M9.5 5.9A10 10 0 0 1 12 5.5C18 5.5 22 12 22 12a17 17 0 0 1-3 3.6M6 7.6A16 16 0 0 0 2 12s4 6.5 10 6.5c1.400 0 2.700-.3 3.800-.8',
  generator: 'M12 3c5 3 5 15 0 18M12 3c-5 3-5 15 0 18M3 12c3-5 15-5 18 0M3 12c3 5 15 5 18 0', modifier: 'M4 7h9M17 7h3M15 4.500v5M4 17h3M11 17h9M9 14.500v5', art: 'M5 19 9 7l6 8 4-10M5 19h.01M19 5h.01', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', page: 'M6 3h9l4 4v14H6ZM15 3v4h4',
  up: 'm6 14 6-6 6 6', down: 'm6 10 6 6 6-6', copy: 'M9 9h11v11H9ZM5 15H4V4h11v1', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', star: 'm12 4 2.500 5.200 5.700.7-4.200 3.900 1.100 5.600L12 16.700l-5.100 2.700L8 13.800 3.800 9.900l5.700-.7Z',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', warn: 'M12 4 2.500 20h19ZM12 10v4M12 17v.01', dice: 'M4 4h16v16H4ZM8.500 8.500v.01M15.500 8.500v.01M12 12v.01M8.500 15.500v.01M15.500 15.500v.01', lock: 'M6 11h12v9H6ZM8.500 11V8a3.500 3.500 0 0 1 7 0v3', chevron: 'm9 6 6 6-6 6',
  reference: 'M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15 9h.01', dimension: 'M4 7v10M20 7v10M4 12h16M7 9.500 4 12l3 2.500M17 9.500l3 2.500-3 2.500', cut: 'M8.500 8.500 20 18M8.500 15.500 20 6M4 6.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M4 17.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0', trim: 'M8 3v18M16 3v18M3 12h5M16 12h5M11 12h.01M13 12h.01',
  drawing: 'M4 20c4-1 3-7 7-8s3-7 9-8M4 20h.01M20 4h.01', hand: 'M8 12V6.500a1.500 1.500 0 0 1 3 0V11V4.500a1.500 1.500 0 0 1 3 0V11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 7-6 7-3 0-4.500-1.500-6-4l-2-3.500c-.8-1.500 1-2.500 2-1.500l3 3', select: 'm6 3 12 10-6 .8 3.500 6-2.500 1.400-3.400-6L6 19Z',
  points: 'M5 17C6 8 12 6 18 6M3 15h4v4H3ZM16 4h4v4h-4Z', pen: 'm4 20 2-7L14 5l5 5-8 8ZM4 20l6-6M12.500 11.500v.01', pencil: 'm4 20 1-5L16 4l4 4L9 19ZM14 6l4 4', line: 'M5 19 19 5M4 20h.01M20 4h.01', arc: 'M4 18C4 9 11 5 20 6', rect: 'M4 6h16v12H4Z', oval: 'M12 6c5 0 9 2.700 9 6s-4 6-9 6-9-2.700-9-6 4-6 9-6Z', polygon: 'm12 3 8 4.700v8.600L12 21l-8-4.700V7.700Z', text: 'M5 7V5h14v2M12 5v14M9 19h6', grid: 'M4 4h16v16H4ZM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16',
  turnLeft: 'M4 5v5h5M4.500 10a8 8 0 1 1-.5 4', turnRight: 'M20 5v5h-5M19.500 10a8 8 0 1 0 .5 4', flipAcross: 'M12 3v18M9 7 3 17h6ZM15 7l6 10h-6Z', flipDown: 'M3 12h18M7 9 17 3v6ZM7 15l10 6v-6Z',
  alignLeft: 'M4 3v18M8 6h12v4H8ZM8 14h7v4H8Z', alignCentre: 'M12 3v18M5 6h14v4H5ZM8 14h8v4H8Z', alignRight: 'M20 3v18M4 6h12v4H4ZM9 14h7v4H9Z', alignTop: 'M3 4h18M6 8h4v12H6ZM14 8h4v7h-4Z', alignMiddle: 'M3 12h18M6 5h4v14H6ZM14 8h4v8h-4Z', alignBottom: 'M3 20h18M6 4h4v12H6ZM14 9h4v7h-4Z',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
