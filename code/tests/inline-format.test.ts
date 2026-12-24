import { describe, expect, test } from 'bun:test';
import MarkdownIt from 'markdown-it';
import { matchSupOrSub } from '../src/inline-format';

describe('extended inline formatting: ~~strikethrough~~, ^superscript^, and ~subscript~', () => {
  test('matches Pandoc-style ^sup^ and ~sub~ while ignoring ~~strike~~ and spaced tildes', () => {
    expect(matchSupOrSub('H~2~O', 1)).toEqual({ tag: 'sub', content: '2', length: 3 });
    expect(matchSupOrSub('10^-6^s', 2)).toEqual({ tag: 'sup', content: '-6', length: 4 });
    expect(matchSupOrSub('~~deleted~~', 0)).toBeNull();
    expect(matchSupOrSub('~30 services and ~2 MB RAM', 0)).toBeNull();
  });

  test('integrates cleanly alongside markdown-it strikethrough', () => {
    const md = new MarkdownIt({ html: false, linkify: false, breaks: true });
    md.inline.ruler.before('strikethrough', 'sup_sub', (state, silent) => {
      const matched = matchSupOrSub(state.src, state.pos);
      if (!matched) return false;
      if (!silent) {
        const token = state.push('sup_sub', matched.tag, 0);
        token.content = matched.content;
        token.info = matched.tag;
      }
      state.pos += matched.length;
      return true;
    });
    md.renderer.rules.sup_sub = (tokens, index) => {
      const tag = tokens[index].info === 'sup' ? 'sup' : 'sub';
      return `<${tag}>${md.utils.escapeHtml(tokens[index].content)}</${tag}>`;
    };

    const html = md.renderInline('~~old~~ p~99~ = 10^2^ms (~30 hosts, ~2 MB)');
    expect(html).toBe('<s>old</s> p<sub>99</sub> = 10<sup>2</sup>ms (~30 hosts, ~2 MB)');
  });
});
