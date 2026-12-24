const ICON_SVG_INNER: Readonly<Record<string, string>> = {
  cpu: '<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  shield: '<path d="M12 2.5 4.5 5.8v5.7c0 5 3.2 8.7 7.5 10 4.3-1.3 7.5-5 7.5-10V5.8L12 2.5Z"/><path d="m9 12 2.1 2.1 4.2-4.2"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v13c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-13"/><path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3"/>',
  server: '<rect x="3" y="4" width="18" height="6" rx="1.2"/><rect x="3" y="14" width="18" height="6" rx="1.2"/><circle cx="7" cy="7" r="1"/><circle cx="7" cy="17" r="1"/><path d="M11 7h6M11 17h6"/>',
  cloud: '<path d="M6.5 18.5h11a4 4 0 0 0 .7-7.94A5.5 5.5 0 0 0 7.4 8.9 4.5 4.5 0 0 0 6.5 18.5Z"/>',
  network: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M10.7 7.1 6.3 16.9M13.3 7.1l4.4 9.8M7.5 19h9"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M14.5 8.5l2.5 2.5"/>',
  bolt: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 16v-5M12 16V8M17 16v-8"/>',
  code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 4l-4 16"/>',
  terminal: '<rect x="2.5" y="4" width="19" height="16" rx="1.5"/><path d="m6.5 9 3.5 3-3.5 3M12 15h5"/>',
  git: '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="8" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M6 8.2v7.6M18 10.2c0 4-3.5 5.8-10 5.8"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5.2-5.4"/>',
  warning: '<path d="M12 3.2 2.4 20h19.2L12 3.2Z"/><path d="M12 9.5v4.8M12 17.3h.01"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.2h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.4 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  layers: '<path d="m12 3 9 4.8-9 4.8-9-4.8L12 3Z"/><path d="m3 12.2 9 4.8 9-4.8M3 16.6l9 4.8 9-4.8"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>',
  rocket: '<path d="M14.5 4.5c3-.8 5 .2 5 5-1.4 3.5-4.2 6.3-7.7 7.7-2.2-.8-4.2-2.8-5-5 1.4-3.5 4.2-6.3 7.7-7.7Z"/><circle cx="14" cy="10" r="1.4"/><path d="M6.8 12.2 4 15l2.2.8L7 18l2.8-2.8"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.2 19.5a5.8 5.8 0 0 1 11.6 0"/><circle cx="16.8" cy="9.5" r="2.4"/><path d="M16.5 14.5a4.5 4.5 0 0 1 4.3 5"/>',
  wrench: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17l3 3 4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2-2 2.6-2.6Z"/>',
  spark: '<path d="m12 2.5 2.2 6.3 6.3 2.2-6.3 2.2L12 19.5 9.8 13.2 3.5 11l6.3-2.2L12 2.5Z"/>',
  bug: '<rect x="7.5" y="8" width="9" height="11" rx="4.5"/><path d="M9.5 8V6.5a2.5 2.5 0 0 1 5 0V8M4 10l3.5 1.2M20 10l-3.5 1.2M3.5 14h4M16.5 14h4M4.5 18.5l3.2-1.5M19.5 18.5 16.3 17"/>',
  file: '<path d="M6 2.5h8l4.5 4.5v14.5H6V2.5Z"/><path d="M14 2.5V7h4.5M9 12h6M9 16h6"/>',
  folder: '<path d="M3 5.5h6l2 2.5h10v11.5H3V5.5Z"/>',
};

export const iconNames: readonly string[] = Object.keys(ICON_SVG_INNER);

const VALID_ICON_TONES = new Set(['accent', 'muted', 'red', 'amber', 'blue', 'green', 'teal', 'purple']);
const VALID_ICON_SIZES = new Set(['sm', 'md', 'lg']);

export interface IconRenderOptions {
  readonly name: string;
  readonly tone?: string;
  readonly size?: string;
  readonly label?: string;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function isValidIconName(name: string): boolean {
  return Object.hasOwn(ICON_SVG_INNER, name);
}

export function renderIconHtml(options: IconRenderOptions): string {
  const cleanName = options.name.trim().toLowerCase();
  const inner = ICON_SVG_INNER[cleanName];
  if (!inner) {
    const safeUnknown = escapeAttr(options.name || 'unknown');
    return `<span class="ui-icon ui-icon-unknown" role="img" aria-label="Unknown icon: ${safeUnknown}">?</span>`;
  }
  const toneAttr = options.tone && VALID_ICON_TONES.has(options.tone) ? ` data-tone="${options.tone}"` : '';
  const sizeAttr = options.size && VALID_ICON_SIZES.has(options.size) ? ` data-size="${options.size}"` : '';
  const a11yAttr = options.label?.trim()
    ? ` role="img" aria-label="${escapeAttr(options.label.trim())}"`
    : ' aria-hidden="true"';
  return `<span class="ui-icon" data-icon="${cleanName}"${toneAttr}${sizeAttr}${a11yAttr}><svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg></span>`;
}
