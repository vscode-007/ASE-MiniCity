import type { SVGProps } from 'react'

type IconName =
  | 'search' | 'home' | 'book' | 'settings' | 'chevronDown' | 'chevronLeft' | 'chevronRight'
  | 'plus' | 'minus' | 'tag' | 'bounds' | 'users' | 'live' | 'sun' | 'moon'
  | 'camera' | 'reset' | 'globe' | 'grid' | 'road' | 'bulb' | 'sliders'
  | 'close' | 'district' | 'spark' | 'evening' | 'car'
  | 'd-home' | 'd-civic' | 'd-chip' | 'd-shop' | 'd-tower' | 'd-cross'
  | 'd-book' | 'd-star' | 'd-transit' | 'd-factory'

const PATHS: Record<IconName, string> = {
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm4.8-1.7L20 20',
  home: 'M4 11 12 4l8 7v9H4v-9Zm5 9v-6h6v6',
  book: 'M12 6C10 4.6 7 4.4 4.5 5v13.5C7 18 10 18.2 12 19.6c2-1.4 5-1.6 7.5-1.1V5C17 4.4 14 4.6 12 6Zm0 0v13.6',
  settings: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm8-3.2-.1-1.6l1.7-1.3-1.7-3-2 .8a8 8 0 0 0-1.4-.8L16 3.6h-3.4l-.5 2.1a8 8 0 0 0-1.4.8l-2-.8-1.7 3 1.7 1.3-.1 1.6.1 1.6-1.7 1.3 1.7 3 2-.8c.4.3.9.6 1.4.8l.5 2.1H16l.5-2.1c.5-.2 1-.5 1.4-.8l2 .8 1.7-3-1.7-1.3.1-1.6Z',
  chevronDown: 'm6 9 6 6 6-6',
  chevronLeft: 'm14 6-6 6 6 6',
  chevronRight: 'm10 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  tag: 'M4 11.5V5h6.5L20 14.5 14.5 20 4 11.5Zm3.5-3.2a.8.8 0 1 0 0-1.6.8.8 0 0 0 0 1.6Z',
  bounds: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  users: 'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11Zm7.5-.6a2.7 2.7 0 1 0 0-5.4M3.5 19c.4-3 2.7-4.8 5.5-4.8s5.1 1.8 5.5 4.8m2-4.6c2.2.3 3.8 1.9 4.2 4.6',
  live: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-15v2m0 18v2M2 12h2m18 0h-2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  evening: 'M12 6V3m0 18v-3M4 12H1m22 0h-3M6.3 6.3 4.2 4.2m15.6 15.6-2.1-2.1M6.3 17.7l-2.1 2.1M19.8 4.2l-2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM2 17h20',
  camera: 'M4 8h3l2-2.5h6L17 8h3v11H4V8Zm8 8.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  reset: 'M4 10a8 8 0 1 1 2 6m-2 4v-5h5',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.4 3.8 5.6 3.8 9S14.5 18.6 12 21c-2.5-2.4-3.8-5.6-3.8-9S9.5 5.4 12 3Z',
  grid: 'M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z',
  road: 'M9 4 7 20m10-16 2 16M12 5v2.5M12 11v2.5M12 17v2.5',
  bulb: 'M9.5 18h5m-4 3h3M12 3a6 6 0 0 0-3.5 10.8c.6.5 1 1.2 1 2h5c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z',
  sliders: 'M4 7h10m4 0h2M4 17h4m4 0h8M14 4.5v5M8 14.5v5',
  close: 'M6 6l12 12M18 6 6 18',
  district: 'M12 3 3 8v13h18V8l-9-5Zm0 0v18M3 13h18',
  spark: 'm12 3 2.2 6.8H21l-5.6 4 2.2 6.8L12 16.6 6.4 20.6l2.2-6.8L3 9.8h6.8L12 3Z',
  car: 'M5 11l1.5-4.2A2 2 0 0 1 8.4 5.5h7.2a2 2 0 0 1 1.9 1.3L19 11m-14 0h14m-14 0v5h2.2m11.8-5v5h-2.2M5 16h14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 16Zm3-2.2h.01M16 13.8h.01',
  // district glyphs
  'd-home': 'M4 11 12 4l8 7v9H4v-9Zm5 9v-6h6v6',
  'd-civic': 'M3 20h18M5 20v-8m4 8v-8m6 8v-8m4 8v-8M3 10 12 4l9 6H3Z',
  'd-chip': 'M8 8h8v8H8V8Zm0-3v3m8-3v3M8 16v3m8-3v3M3 8h3m-3 4h3m-3 4h3m12-8h3m-3 4h3m-3 4h3',
  'd-shop': 'M6 8h12l1 12H5L6 8Zm3 0a3 3 0 0 1 6 0',
  'd-tower': 'M8 21V5h8v16M5 21h14M11 8h2m-2 4h2m-2 4h2m-4-8h2',
  'd-cross': 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6V4Z',
  'd-book': 'M12 6C10 4.6 7 4.4 4.5 5v13.5C7 18 10 18.2 12 19.6c2-1.4 5-1.6 7.5-1.1V5C17 4.4 14 4.6 12 6Zm0 0v13.6',
  'd-star': 'm12 3 2.4 6.6H21l-5.4 4 2 6.4L12 16l-5.6 4 2-6.4L3 9.6h6.6L12 3Z',
  'd-transit': 'M7 4h10v11H7V4Zm0 8h10M9 19l-2 2m10-2 2 2M5 15h14M9.5 7.5h5',
  'd-factory': 'M3 21V10l6 4V10l6 4V6h6v15H3Z',
}

export function Icon({ name, size = 16, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  const fill = name === 'live'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke={fill ? 'none' : 'currentColor'}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

export type { IconName }
