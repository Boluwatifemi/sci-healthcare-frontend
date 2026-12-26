import { describe, expect, it } from 'vitest';

import { escapeHtml, safeExternalUrl, sanitisePlainText } from './sanitize';

describe('sanitize', () => {
  it('escapes HTML-significant characters', () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;',
    );
  });

  it('removes control and bidi characters and shortens display text', () => {
    expect(sanitisePlainText('  Ada\u0000\u202eLovelace  ', 50)).toBe(
      'Ada Lovelace',
    );
    expect(sanitisePlainText('abcdef', 3)).toBe('abc');
  });

  it('accepts only absolute HTTP(S) URLs without credentials', () => {
    expect(safeExternalUrl('https://clinic.example/path')?.hostname).toBe(
      'clinic.example',
    );
    expect(safeExternalUrl('http://clinic.example')).not.toBeNull();
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('data:text/html,hi')).toBeNull();
    expect(safeExternalUrl('https://user:pass@clinic.example')).toBeNull();
    expect(safeExternalUrl('/relative')).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
  });
});
