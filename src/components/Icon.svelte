<script lang="ts" module>
  // Line icons on a 24px grid, drawn for this app.
  const PATHS = {
    plus: 'M12 5v14M5 12h14',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
    undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
    more: 'M12 6h.01M12 12h.01M12 18h.01',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    refresh: 'M20 11A8 8 0 0 0 6.3 6.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 13.7 4.7L20 15.5M20 20v-4.5h-4.5',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    play: 'M7 4.5v15l12-7.5z',
    check: 'm5 12.5 4.5 4.5L19 7.5',
    warning: 'M12 3 2 20h20L12 3zM12 10v4M12 17h.01',
    error: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
    fan: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c-1-3.5 0-6 2.5-6.5 2-.4 3 1.6 2 3.4-1 1.6-2.7 2.4-4.5 3.1M14 12c3.5-1 6 0 6.5 2.5.4 2-1.6 3-3.4 2-1.6-1-2.4-2.7-3.1-4.5M12 14c1 3.5 0 6-2.5 6.5-2 .4-3-1.6-2-3.4 1-1.6 2.7-2.4 4.5-3.1M10 12c-3.5 1-6 0-6.5-2.5-.4-2 1.6-3 3.4-2 1.6 1 2.4 2.7 3.1 4.5',
    thermometer: 'M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0zM12 11v6',
    curve: 'M3 20c6 0 7-14 18-16M3 4v16h18',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    x: 'M6 6l12 12M18 6 6 18',
    chevron: 'm8 10 4 4 4-4',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    combine: 'M4 6h6l4 6-4 6H4M14 12h6',
    save: 'M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 3v5h7V3M8 21v-7h8v7',
    chip: 'M7 7h10v10H7zM10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    back: 'M15 6l-6 6 6 6',
    layout: 'M4 5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM13 5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1zM4 14a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM13 14a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1z',
    flame: 'M12 21c3.6 0 6-2.5 6-5.8 0-2.7-1.4-4.6-2.6-6-.2 1.5-.9 2.6-1.9 3.1C13.9 9 13 5.6 10 3c.3 3.1-1.3 5.2-2.7 6.9C6.2 11.3 6 12.6 6 15.2 6 18.5 8.4 21 12 21zM12 21c-1.5 0-2.6-1.1-2.6-2.6 0-1.4 1-2.3 2.6-4 1.6 1.7 2.6 2.6 2.6 4 0 1.5-1.1 2.6-2.6 2.6z',
  } as const
  export type IconName = keyof typeof PATHS
</script>

<script lang="ts">
  let { name, size = 16, stroke }: { name: IconName; size?: number; stroke?: number } = $props()

  /** Icons drawn as dots, which need a heavier line to stand out. */
  const DOTS: IconName[] = ['more', 'grip']
  const width = $derived(stroke ?? (DOTS.includes(name) ? 3 : 1.8))
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={width}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  style="flex: none"
>
  <path d={PATHS[name]} />
</svg>
