import { describe, expect, it } from 'vitest';
import { buildEmployeeRecordUrl, isFileProtocol } from './routes';

describe('protocol-aware routes', () => {
  it('detects file: protocol accurately', () => {
    expect(isFileProtocol('file:')).toBe(true);
    expect(isFileProtocol('https:')).toBe(false);
    expect(isFileProtocol('http:')).toBe(false);
  });

  it('builds employee record URLs for file:// and http(s):// origins', () => {
    expect(
      buildEmployeeRecordUrl({
        protocol: 'file:',
        origin: 'null',
        href: 'file:///C:/Users/albin/Downloads/OVERTIME/dist/index.html',
      }),
    ).toBe('file:///C:/Users/albin/Downloads/OVERTIME/dist/index.html#/record');

    expect(
      buildEmployeeRecordUrl({
        protocol: 'file:',
        origin: 'null',
        href: 'file:///C:/Users/albin/Downloads/OVERTIME/dist/index.html#/admin',
      }),
    ).toBe('file:///C:/Users/albin/Downloads/OVERTIME/dist/index.html#/record');

    expect(
      buildEmployeeRecordUrl({
        protocol: 'https:',
        origin: 'https://overtime.vercel.app',
        href: 'https://overtime.vercel.app/',
      }),
    ).toBe('https://overtime.vercel.app/record');
  });
});
