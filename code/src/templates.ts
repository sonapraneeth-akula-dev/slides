import data from './data/templates.json';

export type BuiltInTemplateId = keyof typeof data;
export const builtInTemplateIds = Object.keys(data) as readonly BuiltInTemplateId[];

export interface DeckTemplateOption {
  readonly id: string;
  readonly label: string;
  readonly kind: 'builtin' | 'custom';
}

export const builtInTemplates: ReadonlyArray<DeckTemplateOption> = builtInTemplateIds.map((id) => ({
  id,
  label: data[id].label,
  kind: 'builtin',
}));

export function isBuiltInTemplateId(value: string): value is BuiltInTemplateId {
  return Object.hasOwn(data, value);
}

/** Fills `{{title}}` (raw) and `{{jsonTitle}}` (YAML-safe) placeholders in data/templates.json lines. */
export function renderStarterTemplate(templateId: BuiltInTemplateId, title: string): string {
  const safeTitle = JSON.stringify(title);
  return data[templateId].lines
    .join('\n')
    .replace(/\{\{(jsonTitle|title)\}\}/g, (_, key: string) => (key === 'title' ? title : safeTitle));
}