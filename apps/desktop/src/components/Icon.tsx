const paths = {
  newSession: 'M13 3H5v18h14V9M13 3v6h6M9 15h6M12 12v6',
  archive: 'M3 4h18v5H3zM5 9v12h14V9M10 13h4',
  mark: 'M7 3.5H4v17h3M17 3.5h3v17h-3M9 8h6M9 12h6M9 16h3',
  file: 'M13 3H5v18h14V9zM13 3v6h6M9 13h6M9 17h4',
  url: 'm10 14 4-4M8 15l-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0M13 17a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1',
  text: 'M4 5h16M12 5v15M8 20h8M4 5v3M20 5v3',
  capture: 'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 8h10v8H7z',
  settings: 'M4 7h5M13 7h7M4 17h9M17 17h3M9 4v6M13 14v6',
  expand: 'M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6',
  collapse: 'M20 4l-6 6M14 4v6h6M4 20l6-6M4 14h6v6',
  close: 'm6 6 12 12M18 6 6 18',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  arrow: 'M5 12h14M14 7l5 5-5 5',
  chevron: 'm9 6 6 6-6 6',
};

export default function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
