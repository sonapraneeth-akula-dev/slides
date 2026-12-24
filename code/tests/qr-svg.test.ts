import { describe, expect, test } from 'bun:test';
import { computeFormatBitsL, encodeQrMatrix, renderQrSvg } from '../src/qr-svg';

describe('offline ISO/IEC 18004 QR code matrix and SVG generator', () => {
  test('computes canonical Annex C BCH(15,5) format bits for ECC Level L', () => {
    expect(computeFormatBitsL(0)).toBe(0x77c4);
    expect(computeFormatBitsL(1)).toBe(0x72f3);
  });

  test('encodes LAN audience URLs with valid finder, timing, and dark modules', () => {
    const url = 'http://192.168.1.42:50000/audience/#a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0u1V';
    const matrix = encodeQrMatrix(url);
    // 79 bytes -> Version 5 (37x37)
    expect(matrix).toHaveLength(37);
    // Top-left finder corners and center (3,3) must be dark, separator (7,0..7) light
    expect(matrix[0][0]).toBe(true);
    expect(matrix[0][6]).toBe(true);
    expect(matrix[3][3]).toBe(true);
    expect(matrix[7][0]).toBe(false);
    // Timing pattern alternates along row 6
    expect(matrix[6][8]).toBe(true);
    expect(matrix[6][9]).toBe(false);
    expect(matrix[6][10]).toBe(true);
    // Dark module at (4*V + 9, 8) -> (29, 8)
    expect(matrix[29][8]).toBe(true);

    const svg = renderQrSvg(url);
    expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"');
    expect(svg).toContain('aria-label="QR code for LAN audience URL"');
    expect(svg).toContain('<path d="M');
  });

  test('rejects empty or oversized payloads cleanly', () => {
    expect(() => encodeQrMatrix('')).toThrow('empty');
    expect(() => encodeQrMatrix('x'.repeat(200))).toThrow('exceeds offline encoder limit');
  });
});
