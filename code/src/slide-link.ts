export type ParsedSlideLink =
  | { readonly kind: 'slide'; readonly slideId: string; readonly href: string }
  | { readonly kind: 'external'; readonly href: string }
  | { readonly kind: 'invalid' };

const SLIDE_ID_PATTERN = /^[A-Za-z][\w-]*$/;
const EXTERNAL_LINK_PATTERN = /^(?:https?:\/\/[^\s"<>{}]+|mailto:[^\s"<>{}]+)$/i;

export function parseSlideLink(rawHref: string): ParsedSlideLink {
  const trimmed = rawHref.trim();
  if (!trimmed) {
    return { kind: 'invalid' };
  }
  if (trimmed.startsWith('#')) {
    const target = trimmed.slice(1);
    return SLIDE_ID_PATTERN.test(target)
      ? { kind: 'slide', slideId: target, href: `#${target}` }
      : { kind: 'invalid' };
  }
  if (trimmed.toLowerCase().startsWith('slide:')) {
    const target = trimmed.slice(6);
    return SLIDE_ID_PATTERN.test(target)
      ? { kind: 'slide', slideId: target, href: `#${target}` }
      : { kind: 'invalid' };
  }
  if (EXTERNAL_LINK_PATTERN.test(trimmed)) {
    return { kind: 'external', href: trimmed };
  }
  return { kind: 'invalid' };
}
