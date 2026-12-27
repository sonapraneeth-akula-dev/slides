import { layouts } from './source-edit';
import type { Slide } from './render';
import samplesJson from './data/master-samples.json';
import { sampleImageReference } from './sample-image-reference';

type Layout = typeof layouts[number];
interface SampleDefinition {
  section: string;
  title: string;
  layout: Layout;
  body: string;
  slots?: Record<string, string>;
}

const fill = (text: string) => text.replaceAll('{{sampleImage}}', sampleImageReference);
const samples: SampleDefinition[] = (samplesJson as Array<Omit<SampleDefinition, 'layout'> & { layout: string }>).map(
  ({ body, slots, ...rest }) => ({
    ...rest,
    layout: rest.layout as Layout,
    body: fill(body),
    ...(slots && { slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, fill(v)])) }),
  }),
);
export const masterSamples: Array<{ section: string; title: string; slide: Slide & { layout: Layout } }> = samples.map(({ section, title, layout, body, slots }, index) => ({
  section, title,
  slide: { id: `master-sample-${index + 1}`, index, layout, body, slots: slots ?? {}, reveals: [] }
}));
