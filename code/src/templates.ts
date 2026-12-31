import { derived, getCatalog, live, type CatalogMap } from './runtime-data';

type TemplatesData = CatalogMap['templates'];
export type BuiltInTemplateId = keyof TemplatesData;

const templates = (): TemplatesData => getCatalog('templates');
const ids = derived(templates, (data) => Object.keys(data) as BuiltInTemplateId[]);
const options = derived(templates, (data): DeckTemplateOption[] =>
  (Object.keys(data) as BuiltInTemplateId[]).map((id) => ({ id, label: data[id].label, kind: 'builtin' })));

export const builtInTemplateIds: readonly BuiltInTemplateId[] = live(ids);

export interface DeckTemplateOption {
  readonly id: string;
  readonly label: string;
  readonly kind: 'builtin' | 'custom';
}

export const builtInTemplates: ReadonlyArray<DeckTemplateOption> = live(options);

export function isBuiltInTemplateId(value: string): value is BuiltInTemplateId {
  return Object.hasOwn(templates(), value);
}

/** Fills `{{title}}` (raw) and `{{jsonTitle}}` (YAML-safe) placeholders in data/templates.json lines. */
export function renderStarterTemplate(templateId: BuiltInTemplateId, title: string): string {
  const safeTitle = JSON.stringify(title);
  return templates()[templateId].lines
    .join('\n')
    .replace(/\{\{(jsonTitle|title)\}\}/g, (_, key: string) => (key === 'title' ? title : safeTitle));
}