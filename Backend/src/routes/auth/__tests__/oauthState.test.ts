import { signOauthState, verifyOauthState } from '../shared';

describe('OAuth state', () => {
  it('carries the role and the standalone return origin, signed', () => {
    const state = signOauthState('Client', 'https://dxf.cdc.org.ge');
    expect(verifyOauthState(state)).toEqual({ role: 'Client', returnOrigin: 'https://dxf.cdc.org.ge' });
  });

  it('still works without a return origin (main site sign-in)', () => {
    expect(verifyOauthState(signOauthState(undefined)).returnOrigin).toBeUndefined();
  });

  it('rejects a tampered state', () => {
    const state = signOauthState('Student', 'https://dxf.cdc.org.ge');
    expect(() => verifyOauthState(`${state.slice(0, -2)}xx`)).toThrow();
  });
});
