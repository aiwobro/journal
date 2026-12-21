// The same mountain mark and line icons as the offline studio mockup.
const symbols = {
  focus: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  sliders: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z',
  undo: 'M4 5v6h6M4 11l5-5a8 8 0 1 1 0 13',
  list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  home: 'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  book: 'M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14',
  image:
    'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 4-5 5 5M16 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  music: 'M9 18V6l12-3v12M9 18a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0M21 15a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0',
  video: 'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M16 10l6-4v12l-6-4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  place: 'M20 10q0 5-8 12Q4 15 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  map: 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15M15 6v15',
  chat: 'M21 11a9 8 0 0 1-9 8q-2 0-4-.7L3 21l1.4-5.7A9 8 0 1 1 21 11M8 10h8M8 14h5',
  mail: 'M4 4.5h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2v-11q0-2 2-2M2 7l10 7L22 7',
  folder: 'M2 6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  disk: 'M2 14l3-9h14l3 9v5H2zM2 14h20M17 16.5h1M13 16.5h.4',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 6 0 0 1 16 0',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  write: 'M14 5H5a2 2 0 0 0-2 2v12q0 2 2 2h12q2 0 2-2v-9M9 12 19 2l3 3-10 10-4 1z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1',
  moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11z',
  right: 'M9 6l6 6-6 6',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
}

export type StudioSymbol = keyof typeof symbols

export function Glyph({ name, size = 19 }: { name: StudioSymbol; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={symbols[name]} />
    </svg>
  )
}

export function Mountain() {
  return (
    <svg className="sw-mountain" aria-hidden="true" viewBox="0 0 50 35" width="36" fill="none">
      <circle cx="33" cy="8" r="5.3" fill="#e39c50" />
      <path
        d="M2 29 19 5l17 24M12 29l9-13m3 13L36 15l12 14"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Brand() {
  return (
    <span className="sw-brand">
      <Mountain />
      山外手记
    </span>
  )
}

export function LoginIntro() {
  return (
    <div className="sw-login">
      <div className="sw-scene">
        <Brand />
        <div>
          <strong>山外有山，日子有迹。</strong>
          <p>把走过的路，写进自己的手记。</p>
        </div>
      </div>
      <small>山外手记　/　创作工作室</small>
      <h1>欢迎回来</h1>
    </div>
  )
}
