// Unit test for utils/postAuthRedirect.ts (where a visitor lands after signing in or registering).
// Run: node --test src/utils/postAuthRedirect.test.mts   (Node 22.6+ strips the types itself; .mts keeps it out of the app's tsc/Next build).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POST_AUTH_HOME, postAuthPath, safeRedirectPath } from './postAuthRedirect.ts';

test('home is the default destination', () => {
  assert.equal(POST_AUTH_HOME, '/');
  assert.equal(postAuthPath({}), '/');
  assert.equal(postAuthPath({ redirect: undefined }), '/');
});

test('safeRedirectPath keeps same-site paths, with query and hash', () => {
  assert.equal(safeRedirectPath('/courses'), '/courses');
  assert.equal(safeRedirectPath('/dashboard/my-learning?new=1'), '/dashboard/my-learning?new=1');
  assert.equal(safeRedirectPath('/skill-test#start'), '/skill-test#start');
});

test('safeRedirectPath drops anything that could leave the site or is not a path (open-redirect guard)', () => {
  for (const bad of ['https://evil.example', 'http://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'courses', '', ' /courses', '/a\nb', '/a\rb', '/a\u0000b']) {
    assert.equal(safeRedirectPath(bad), undefined, JSON.stringify(bad));
  }
  assert.equal(safeRedirectPath(undefined), undefined);
  assert.equal(safeRedirectPath(['/courses']), undefined);
  assert.equal(safeRedirectPath(42), undefined);
});

test('an explicit, safe ?redirect= beats the admin and onboarding defaults', () => {
  assert.equal(postAuthPath({ redirect: '/checkout/abc', adminTeam: true }), '/checkout/abc');
  assert.equal(postAuthPath({ redirect: '/skill-test', onboarding: true }), '/skill-test');
});

test('an unsafe ?redirect= is ignored and the normal rules apply', () => {
  assert.equal(postAuthPath({ redirect: 'https://evil.example' }), '/');
  assert.equal(postAuthPath({ redirect: '//evil.example', adminTeam: true }), '/admin');
});

test('the admin team lands in the admin workspace, employers on the company onboarding', () => {
  assert.equal(postAuthPath({ adminTeam: true }), '/admin');
  assert.equal(postAuthPath({ onboarding: true }), '/onboarding');
});

test('a pending-approval account always goes to the approval page', () => {
  assert.equal(postAuthPath({ pendingApproval: true, redirect: '/courses', adminTeam: true }), '/auth/pending-approval');
});
