import { describe, expect, test } from 'bun:test';
import { editableBlocks, editableLines, replaceEditableBlock } from '../src/source-edit';

describe('preview inline editing for headings and plain list items', () => {
  const deck = [
    '::slide{id="s1"}',
    '# Architecture Overview',
    '',
    'Plain lead paragraph',
    '',
    '- Fast local compile',
    '- **Formatted** bullet excluded',
    '1. First numbered step',
  ].join('\n');

  const slideBody = [
    '# Architecture Overview',
    '',
    'Plain lead paragraph',
    '',
    '- Fast local compile',
    '- **Formatted** bullet excluded',
    '1. First numbered step',
  ].join('\n');

  test('locates plain headings, paragraphs, and list items while keeping editableLines scoped to paragraphs', () => {
    const blocks = editableBlocks(deck, 's1', slideBody);
    expect(blocks.map(b => ({ kind: b.kind, prefix: b.prefix, display: b.display }))).toEqual([
      { kind: 'heading', prefix: '# ', display: 'Architecture Overview' },
      { kind: 'paragraph', prefix: '', display: 'Plain lead paragraph' },
      { kind: 'list-item', prefix: '- ', display: 'Fast local compile' },
      { kind: 'list-item', prefix: '1. ', display: 'First numbered step' },
    ]);

    expect(editableLines(deck, 's1', slideBody).map(l => l.display)).toEqual(['Plain lead paragraph']);
  });

  test('preserves Markdown prefixes (# , - , 1. ), escapes injection, and rejects empty headings/items', () => {
    const blocks = editableBlocks(deck, 's1', slideBody);
    const updatedHeading = replaceEditableBlock(deck, blocks[0]!, 'Updated *Heading*');
    expect(updatedHeading).toContain('# Updated \\*Heading\\*');

    const freshBlocks = editableBlocks(updatedHeading, 's1', slideBody.replace('# Architecture Overview', '# Updated \\*Heading\\*'));
    const updatedItem = replaceEditableBlock(updatedHeading, freshBlocks[2]!, 'Zero-cloud LAN');
    expect(updatedItem).toContain('- Zero-cloud LAN');

    expect(() => replaceEditableBlock(deck, blocks[0]!, '   ')).toThrow('cannot be empty');
  });
});
