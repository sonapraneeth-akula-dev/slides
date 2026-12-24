export interface MorphBinding {
  readonly element: HTMLElement;
  readonly transitionName: string;
}

export function sanitizeMorphToken(prefix: string, raw: string): string | null {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  if (!slug) return null;
  return `morph-${prefix}-${slug}`;
}

export function resolveMorphCandidatePairs(
  fromKeys: readonly string[],
  toKeys: readonly string[],
): string[] {
  const toSet = new Set(toKeys);
  const seen = new Set<string>();
  const matched: string[] = [];
  for (const key of fromKeys) {
    if (toSet.has(key) && !seen.has(key)) {
      seen.add(key);
      matched.push(key);
    }
  }
  return matched;
}

export function collectStageMorphTargets(stage: HTMLElement): MorphBinding[] {
  if (stage.classList.contains('up-next-stage') || stage.classList.contains('slide-zoom-mini-stage')) {
    return [];
  }
  const used = new Set<string>();
  const boundElements = new Set<HTMLElement>();
  const bindings: MorphBinding[] = [];

  const addBinding = (el: HTMLElement, prefix: string, rawKey: string): void => {
    if (boundElements.has(el) || el.closest('.slide-zoom-mini-stage')) return;
    const name = sanitizeMorphToken(prefix, rawKey);
    if (!name || used.has(name)) return;
    used.add(name);
    boundElements.add(el);
    bindings.push({ element: el, transitionName: name });
  };

  for (const el of stage.querySelectorAll<HTMLElement>('[data-morph-id]')) {
    const id = el.dataset.morphId;
    if (id) addBinding(el, 'id', id);
  }
  for (const el of stage.querySelectorAll<HTMLElement>('[data-step-id]')) {
    const id = el.dataset.stepId;
    if (id) addBinding(el, 'step', id);
  }
  const heading = stage.querySelector<HTMLElement>(
    '.slide-content > .slide-markdown > :is(h1, h2):first-of-type, .slide-cover-text > :is(h1, h2):first-of-type',
  );
  if (heading?.textContent?.trim()) {
    addBinding(heading, 'heading', heading.textContent);
  }
  return bindings;
}

export function assignStageMorphNames(stage: HTMLElement): () => void {
  const bindings = collectStageMorphTargets(stage);
  for (const { element, transitionName } of bindings) {
    element.style.setProperty('view-transition-name', transitionName);
  }
  return () => {
    for (const { element } of bindings) {
      element.style.removeProperty('view-transition-name');
    }
  };
}
