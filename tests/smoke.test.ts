import { describe, it, expect } from 'vitest';
import { VERSION } from '../src/version.js';

describe('version', () => {
  it('should export the correct version string', () => {
    expect(VERSION).toBe('0.1.0');
  });
});
