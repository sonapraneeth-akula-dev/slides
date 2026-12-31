import { layouts } from './source-edit';
import type { Slide } from './render';
import { derived, getCatalog, live } from './runtime-data';
import { sampleImageReference } from './sample-image-reference';

type Layout = typeof layouts[number];
interface SampleDefinition {
  section: string;
  title: string;
  layout: Layout;
  body: string;
  slots?: Record<string, string>;
}
type MasterSample = { section: string; title: string; slide: Slide & { layout: Layout } };

const fill = (text: string) => text.replaceAll('{{sampleImage}}', sampleImageReference);
const build = derived(() => getCatalog('master-samples'), (json): MasterSample[] => {
  const samples: SampleDefinition[] = (json as Array<Omit<SampleDefinition, 'layout'> & { layout: string }>).map(
    ({ body, slots, ...rest }) => ({
      ...rest,
      layout: rest.layout as Layout,
      body: fill(body),
      ...(slots && { slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, fill(v)])) }),
    }),
  );
  return samples.map(({ section, title, layout, body, slots }, index) => ({
    section, title,
    slide: { id: `master-sample-${index + 1}`, index, layout, body, slots: slots ?? {}, reveals: [] }
  }));
});
export const masterSamples: MasterSample[] = live(build);
