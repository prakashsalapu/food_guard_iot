import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { accountMenuColors, accountSectionDestination, accountSettingsSections, donorProfileFieldErrors, visibleAccountSessions } from '../src/lib/account-settings.ts';
import { darkColor } from '../src/lib/theme-colors.ts';
import { rememberProfileOrigin, takeProfileReturn, clearProfileReturn } from '../src/lib/profile-return.ts';

test('saved location uses its own editor and sends only location fields', () => {
  const sheet = readFileSync(new URL('../src/components/foodguard/ProfileSheet.tsx', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../src/components/foodguard/AccountSettings.tsx', import.meta.url), 'utf8');
  const editor = readFileSync(new URL('../src/components/foodguard/SavedLocation.tsx', import.meta.url), 'utf8');
  assert.match(sheet, /row\('Saved Location','map-pin','location'\)/);
  assert.match(settings, /section === 'location' \? <SavedLocation \/>/);
  assert.match(editor, /JSON\.stringify\(\{ address: location\.address, servicePoint: location\.point \}\)/);
  assert.doesNotMatch(editor, /displayName|adultContact|available/);
});

test('account settings keeps website section order and routes security to its protected screen', () => {
  assert.deepEqual(accountSettingsSections.map(section => section.id), ['profile', 'security', 'notifications', 'privacy', 'appearance']);
  assert.equal(accountSectionDestination('security'), '/account/security');
  for (const section of ['profile', 'notifications', 'privacy', 'appearance'] as const) assert.equal(accountSectionDestination(section), null);
});

test('profile return is consumed only by the originating screen', () => {
  rememberProfileOrigin('/donor/history');
  assert.equal(takeProfileReturn('/donor/profile'), false);
  assert.equal(takeProfileReturn('/donor/history'), true);
  assert.equal(takeProfileReturn('/donor/history'), false);
  rememberProfileOrigin('/admin');
  clearProfileReturn();
  assert.equal(takeProfileReturn('/admin'), false);
});


test('Donor profile exposes its account email, pickup and operational donation history', () => {
  const source = readFileSync(new URL('../src/app/orphanage/profile.tsx', import.meta.url), 'utf8');
  assert.match(source, /user\?\.role === 'DONOR' \? <DonorProfileView/);
  assert.match(source, /request<\{ data: \{ email: string \} \}>\('\/v1\/me'\)/);
  assert.match(source, /card\('Pickup location'/);
  assert.match(source, /user\.approval !== 'SUSPENDED'.*<DonorActivity/);
  assert.match(source, /\/v1\/donations\/summary/);
});


test('Donor profile validates website name and Indian mobile rules', () => {
  assert.deepEqual(donorProfileFieldErrors('  ', '123'), { displayName: 'Enter a display name.', adultContact: 'Enter a valid 10-digit Indian mobile number, optionally prefixed with +91.' });
  assert.equal(donorProfileFieldErrors('x'.repeat(161), '9876543210').displayName, 'Enter a display name.');
  assert.deepEqual(donorProfileFieldErrors('Test donor', '+919876543210'), {});
});


test('Donor security shows the current session within five and expands all sessions', () => {
  const sessions = Array.from({ length: 7 }, (_, id) => ({ id, current: id === 6 }));
  const collapsed = visibleAccountSessions(sessions, true);
  assert.equal(collapsed.length, 5);
  assert.equal(collapsed[0].id, 6);
  assert.equal(visibleAccountSessions(sessions, false).length, 7);
  assert.equal(sessions[0].id, 0);
});


test('account menus use readable colors in dark mode for every role', () => {
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
    assert.deepEqual(accountMenuColors(true, role), { label: '#f0f4f1', icon: '#a6b2aa' });
    assert.equal(accountMenuColors(false, role).label, '#234d32');
  }
  assert.equal(darkColor('#f7f9f5', 'background'), '#20231f');
});

test('shared profile sheet retains the photo and initials fallback', () => {
  const source = readFileSync(new URL('../src/components/foodguard/ProfileSheet.tsx', import.meta.url), 'utf8');
  assert.match(source, /image \? <Image/);
  assert.match(source, /name\.charAt\(0\)\.toUpperCase\(\)/);
});

test('standalone account security uses a themed safe-area background', () => {
  const source = readFileSync(new URL('../src/app/account/security.tsx', import.meta.url), 'utf8');
  assert.match(source, /<SafeAreaView edges=\{\['top', 'bottom'\]\} style=\{\{ flex: 1, backgroundColor: '#f7f9f5' \}\}>/);
});


test('profile photo updates apply the server-returned profile immediately', () => {
  const picture = readFileSync(new URL('../src/components/foodguard/ProfilePicture.tsx', import.meta.url), 'utf8');
  const profile = readFileSync(new URL('../src/app/orphanage/profile.tsx', import.meta.url), 'utf8');
  assert.match(picture, /updated = await request<UpdatedProfile>\('\/v1\/me\/profile\/image'/);
  assert.match(picture, /onChanged\(updated\)/);
  assert.match(profile, /if \(updated\) profile\.replace\(updated\)/);
});
