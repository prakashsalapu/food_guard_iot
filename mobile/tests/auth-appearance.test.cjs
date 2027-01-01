/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('registration role tiles retain their web colors in dark mode', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthScreens.tsx'), 'utf8');
  assert.match(source, /dark&&s\.roleCardDark/);
  assert.match(source, /role===item\.role&&s\.roleIconSelected/);
  assert.match(source, /roleCardDark:\{backgroundColor:'#252a25'\}/);
  assert.match(source, /darkLink:\{color:'#a0e5b7'\}/);
});

test('signup displays the role and password guidance in the web order', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthScreens.tsx'), 'utf8');
  assert.match(source, /role\[0\] \+ role\.slice\(1\)\.toLowerCase\(\)/);
  assert.ok(source.indexOf('Create a strong, mixed-character password.</Text>') < source.indexOf("<Field label={reset?'New password':'Password'}"));
  assert.match(source, /<LinkButton left title="Start again"/);
  assert.match(source, /<NativeText style=\{s\.badge\}>/);
});

test('profile onboarding retains the web steps and requires consent', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthScreens.tsx'), 'utf8');
  assert.match(source, /\['Account','Details','Location','Review'\]/);
  assert.match(source, /A little about you/);
  assert.match(source, /Where you make a difference/);
  assert.match(source, /disabled=\{step===5&&!agreed\}/);
  assert.match(source, /<Field floating label="Display name"/);
  assert.match(source, /style=\{\[s\.floatingLabel,dark&&s\.floatingLabelDark\]\}>MOBILE NUMBER/);
});

test('OTP cells retain the web white surface and readable digits in dark mode', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthAppearance.tsx'), 'utf8');
  assert.match(source, /<NativeView key=\{i\} style=\{\[a\.codeCell/);
  assert.match(source, /backgroundColor:'#fff',alignItems:'center',justifyContent:'center'\},codeCellFocused/);
  assert.match(source, /<NativeText style=\{a\.codeDigit\}>/);
});

test('existing-account verification does not render password recovery', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/app/verify-email.tsx'), 'utf8');
  assert.match(source, /requiresEmailVerification\(user\)/);
  assert.match(source, /account\/email-verification\/send/);
  assert.match(source, /account\/email-verification\/verify/);
  assert.doesNotMatch(source, /AuthScreen\s+screen=['"]otp['"]/);
});

test('existing-account verification uses the shared themed authentication layout', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/app/verify-email.tsx'), 'utf8');
  const layout = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthAppearance.tsx'), 'utf8');
  assert.match(source, /from ['"]@\/components\/foodguard\/ThemedNative['"]/);
  assert.match(source, /<AuthLayout title="Verify your email"/);
  assert.match(layout, /<ScrollView screenBackground/);
  assert.match(layout, /dark\?darkTheme\.background:lightTheme\.background/);
  assert.match(layout, /dark\?darkTheme\.card:lightTheme\.card/);
  assert.match(layout, /dark\?darkTheme\.text:lightTheme\.text/);
});


 test('dark authentication headings and inputs remain readable', () => {
  const frame = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthAppearance.tsx'), 'utf8');
  const screens = fs.readFileSync(path.join(__dirname, '../src/components/foodguard/AuthScreens.tsx'), 'utf8');
  assert.match(frame, /appearance\?\.dark&&a\.titleDark/);
  assert.match(screens, /dark&&s\.inputWrapDark/);
  assert.match(screens, /dark&&s\.inputDark/);
  assert.match(screens, /dark&&s\.stepHeadingDark/);
});
