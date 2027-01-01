const { withAppBuildGradle, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const roomConstructorRule = '-keep class * extends androidx.room.RoomDatabase { void <init>(); }';
function configureReleaseRules(source) {
  if (source.includes(roomConstructorRule)) return source;
  return source + '\n# Room databases are instantiated by reflection during WorkManager startup.\n' + roomConstructorRule + '\n';
}

function configureBundleWorkers(source) {
  if (source.includes('// FoodGuard bounded Metro workers')) return source;
  if (!source.includes('react {') || /^\s*extraPackagerArgs\s*=/m.test(source)) throw new Error('Review the existing React Native bundling configuration before setting worker limits.');
  return source.replace('react {', 'react {\n    // FoodGuard bounded Metro workers\n    extraPackagerArgs = ["--max-workers", "2"]');
}

const signing = `
        // FoodGuard release signing: credentials remain in the build process.
        release {
            def keystore = System.getenv('FOODGUARD_ANDROID_KEYSTORE')
            if (keystore) {
                storeFile file(keystore)
                storePassword System.getenv('FOODGUARD_ANDROID_STORE_PASSWORD')
                keyAlias System.getenv('FOODGUARD_ANDROID_KEY_ALIAS')
                keyPassword System.getenv('FOODGUARD_ANDROID_KEY_PASSWORD')
            }
        }
`;
const guard = `
// FoodGuard release credential guard
gradle.taskGraph.whenReady { graph ->
    if (graph.allTasks.any { it.project == project && it.name.toLowerCase().contains('release') }) {
        ['FOODGUARD_ANDROID_KEYSTORE', 'FOODGUARD_ANDROID_STORE_PASSWORD', 'FOODGUARD_ANDROID_KEY_ALIAS', 'FOODGUARD_ANDROID_KEY_PASSWORD'].each { name ->
            if (!System.getenv(name)) throw new GradleException('FoodGuard release signing is not configured: ' + name)
        }
    }
}
`;
function configureReleaseSigning(source) {
  if (source.includes('// FoodGuard release credential guard')) return source;
  if (!source.includes('signingConfigs {') || !source.includes('signingConfig signingConfigs.debug')) throw new Error('Review the Android signing template before creating a release.');
  const configured = source.replace('signingConfigs {', 'signingConfigs {' + signing)
    .replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
  return configured + guard;
}
module.exports = function withReleaseSigning(config) {
  config = withDangerousMod(config, ['android', async mod => {
    const file = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
    const source = fs.readFileSync(file, 'utf8');
    const configured = configureReleaseRules(source);
    if (configured !== source) fs.writeFileSync(file, configured);
    return mod;
  }]);
  config = withAndroidManifest(config, mod => {
    const application = mod.modResults.manifest.application?.[0]?.$;
    if (application) application['android:usesCleartextTraffic'] = 'false';
    return mod;
  });
  return withAppBuildGradle(config, mod => {
    mod.modResults.contents = configureBundleWorkers(configureReleaseSigning(mod.modResults.contents));
    return mod;
  });
};
module.exports.configureReleaseSigning = configureReleaseSigning;
module.exports.configureReleaseRules = configureReleaseRules;
module.exports.configureBundleWorkers = configureBundleWorkers;
