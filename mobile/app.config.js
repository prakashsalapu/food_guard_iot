module.exports = ({ config }) => {
  const key = process.env.FOODGUARD_ANDROID_MAPS_API_KEY;
  const googleServicesFile = process.env.FOODGUARD_GOOGLE_SERVICES_FILE;
  const release = process.env.FOODGUARD_RELEASE === '1';
  const localVerification = process.env.FOODGUARD_LOCAL_VERIFICATION === '1';
  if (localVerification && (release || process.env.FG_MOBILE_TEST_CONFIRM !== 'yes' || process.env.EXPO_PUBLIC_API_URL !== 'https://localhost:5443/api' || !process.env.FOODGUARD_LOCAL_TLS_CERT)) throw new Error('Local verification requires an explicitly confirmed loopback HTTPS test target and certificate, and cannot be a production release.');
  if (release) {
    const endpoint = process.env.EXPO_PUBLIC_API_URL;
    if (endpoint !== 'https://food-guard-iot-temp.onrender.com/api') throw new Error('Supply the website production API URL explicitly for a release.');
    if (!key || !googleServicesFile) throw new Error('Release maps and Firebase Android configuration must be supplied explicitly.');
  }
  return {
    ...config,
    android: {
      ...config.android,
      blockedPermissions: [...(config.android?.blockedPermissions ?? []), ...(release || localVerification ? ['android.permission.SYSTEM_ALERT_WINDOW'] : [])],
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    plugins: [
      ...(config.plugins ?? []).map(plugin => {
        if (!release && !localVerification) return plugin;
        const name = Array.isArray(plugin) ? plugin[0] : plugin;
        return name === 'expo-router' ? [name, { ...(Array.isArray(plugin) ? plugin[1] : {}), apiRoutes: false }] : plugin;
      }),
      './plugins/withReleaseSigning',
      ...(key ? [['react-native-maps', { androidGoogleMapsApiKey: key }]] : []),
    ],
  };
};
