const assert = require('node:assert/strict');
const { test } = require('node:test');
const { configureReleaseSigning, configureReleaseRules, configureBundleWorkers } = require('../plugins/withReleaseSigning');
const appConfig = require('../app.config');
const { expo: config } = require('../app.json');
const { localVerificationEnabled, verificationNetwork, verificationApplication } = require('../plugins/withLocalTls');

test('repeat production generation accepts the XML parser representation of an empty application', () => {
  for (const application of [undefined, [''], [{}], [{ $: { 'android:usesCleartextTraffic': 'false' } }]]) {
    const overlay = { manifest: { application } };
    const attributes = verificationApplication(overlay);
    attributes['android:usesCleartextTraffic'] = 'false';
    assert.equal(verificationApplication(overlay)['android:usesCleartextTraffic'], 'false');
  }
});

test('standalone local verification cannot introduce local trust into production', () => {
  const local = { FOODGUARD_LOCAL_VERIFICATION: '1', FG_MOBILE_TEST_CONFIRM: 'yes', EXPO_PUBLIC_API_URL: 'https://localhost:5443/api', FOODGUARD_LOCAL_TLS_CERT: 'external-test-ca.pem' };
  assert.equal(localVerificationEnabled({}), false);
  assert.equal(localVerificationEnabled(local), true);
  assert.throws(() => localVerificationEnabled({ ...local, FOODGUARD_RELEASE: '1' }), /restricted/);
  assert.throws(() => localVerificationEnabled({ ...local, EXPO_PUBLIC_API_URL: 'https://example.com/api' }), /restricted/);
  assert.throws(() => localVerificationEnabled({ ...local, FG_MOBILE_TEST_CONFIRM: undefined }), /restricted/);
  assert.match(verificationNetwork, /<domain includeSubdomains="false">localhost<\/domain>/);
  assert.doesNotMatch(verificationNetwork, /cleartextTrafficPermitted="true"|includeSubdomains="true"/);
});

test('release bundling bounds Metro workers without replacing existing configuration', () => {
  const source = 'react {\n    autolinkLibrariesWithApp()\n}\n';
  const bounded = configureBundleWorkers(source);
  assert.match(bounded, /extraPackagerArgs = \["--max-workers", "2"\]/);
  assert.equal(configureBundleWorkers(bounded), bounded);
  assert.throws(() => configureBundleWorkers('react {\n extraPackagerArgs = ["--verbose"]\n}'), /Review/);
});

test('release shrinker retains reflective Room database constructors across prebuilds', () => {
  const source = '# Existing application rules\n-keep class example.Existing { *; }\n';
  const configured = configureReleaseRules(source);
  assert.ok(configured.startsWith(source));
  assert.match(configured, /-keep class \* extends androidx\.room\.RoomDatabase \{ void <init>\(\); \}/);
  assert.equal(configureReleaseRules(configured), configured);
});

test('release signing preserves debug builds and requires external release credentials', () => {
  const template = `android {
    signingConfigs { debug { storeFile file('debug.keystore') } }
    buildTypes {
      debug { signingConfig signingConfigs.debug }
      release { signingConfig signingConfigs.debug }
    }
  }`;
  const configured = configureReleaseSigning(template);
  assert.match(configured, /debug \{ signingConfig signingConfigs.debug \}/);
  assert.match(configured, /release \{ signingConfig signingConfigs.release \}/);
  assert.match(configured, /System.getenv\('FOODGUARD_ANDROID_KEYSTORE'\)/);
  assert.match(configured, /throw new GradleException/);
  assert.equal(configureReleaseSigning(configured), configured);
});

test('standalone Android release uses Render and excludes unused Expo server export', () => {
  const values = { FOODGUARD_RELEASE: '1', EXPO_PUBLIC_API_URL: 'https://food-guard-iot-temp.onrender.com/api', FOODGUARD_ANDROID_MAPS_API_KEY: 'synthetic-restricted-key', FOODGUARD_GOOGLE_SERVICES_FILE: 'synthetic-google-services.json' };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    const release = appConfig({ config });
    const router = release.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-router');
    assert.equal(router[1].apiRoutes, false);
    assert.ok(release.android.blockedPermissions.includes('android.permission.SYSTEM_ALERT_WINDOW'));
    process.env.EXPO_PUBLIC_API_URL = 'https://localhost:5443/api';
    assert.throws(() => appConfig({ config }), /production API URL/);
    process.env.FOODGUARD_RELEASE = '0';
    assert.ok(appConfig({ config }).plugins.includes('expo-router'), 'development router configuration is preserved');
  } finally {
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
