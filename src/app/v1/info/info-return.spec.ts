import { infoReturnUrl } from './info-return';

describe('Info return destinations', () => {
  it.each([
    '/v1/workspace/account/account-a/data/portfolio/meters?facility=facility-a#readings',
    '/v1/workspace/facility/facility-a/data/meters/meter-a/readings',
    '/v1/workspace/account/account-a/reports/workbench/report-a/setup'
  ])('preserves the complete owned destination %s', url => {
    expect(infoReturnUrl(url, 'account-a', ['facility-a'])).toBe(url);
  });

  it.each([
    null, '', 'https://example.com', '//example.com/v1/workspace/account/account-a/home',
    '/v1/workspace/account/account-b/home', '/v1/workspace/facility/foreign/home',
    '/v1/info/about', '/v1/workspace/account/account-a/info/about',
    '/v1/workspace/account/account-a/unknown',
    '/v1/workspace/account/account-a/home(aux:foreign)',
    '/v1/workspace/account/account-a;accountGuid=account-b/home',
    '/v1/workspace/account/account-a/home?broken=%E0%A4%A'
  ])('rejects an invalid, recursive, or foreign destination %s', url => {
    expect(infoReturnUrl(url, 'account-a', ['facility-a'])).toBeUndefined();
  });

  it('does not restore an origin before an account is committed', () => {
    expect(infoReturnUrl('/v1/workspace/account/account-a/home', undefined, [])).toBeUndefined();
  });
});
