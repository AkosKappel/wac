import { warrantyStatus } from './utils';

describe('warrantyStatus', () => {
  const now = new Date('2026-10-14T12:00:00Z');

  it('is expired after the warranty date', () => {
    expect(warrantyStatus('2026-10-13T00:00:00Z', now)).toEqual('expired');
  });

  it('is valid through its last day', () => {
    expect(warrantyStatus('2026-10-14T00:00:00Z', now)).toEqual('expiring');
  });

  it('is expiring within 90 days', () => {
    expect(warrantyStatus('2026-10-15T00:00:00Z', now)).toEqual('expiring');
    expect(warrantyStatus('2027-01-12T00:00:00Z', now)).toEqual('expiring');
  });

  it('is ok later than 90 days', () => {
    expect(warrantyStatus('2027-01-13T00:00:00Z', now)).toEqual('ok');
  });
});
