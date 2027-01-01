const fs = require('node:fs/promises');
const path = require('node:path');
const { X509Certificate } = require('node:crypto');
const { withDangerousMod, XML } = require('expo/config-plugins');

const verificationNetwork = '<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n  <base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system" /></trust-anchors></base-config>\n  <domain-config cleartextTrafficPermitted="false">\n    <domain includeSubdomains="false">localhost</domain>\n    <trust-anchors><certificates src="@raw/foodguard_verification_ca" /></trust-anchors>\n  </domain-config>\n</network-security-config>\n';
function localVerificationEnabled(settings = process.env) {
  if (settings.FOODGUARD_LOCAL_VERIFICATION !== '1') return false;
  if (settings.FOODGUARD_RELEASE === '1' || settings.FG_MOBILE_TEST_CONFIRM !== 'yes' || settings.EXPO_PUBLIC_API_URL !== 'https://localhost:5443/api' || !settings.FOODGUARD_LOCAL_TLS_CERT) throw new Error('Local TLS verification is restricted to an explicitly confirmed loopback build.');
  return true;
}
function verificationApplication(overlay) {
  let node = overlay.manifest.application?.[0];
  if (!node || typeof node !== 'object') { node = { $: {} }; overlay.manifest.application = [node]; }
  return node.$ ??= {};
}

// Local trust is scoped to localhost. Production removes verification overlays.
module.exports = function withLocalTls(config) {
  return withDangerousMod(config, ['android', async (mod) => {
    const verification = localVerificationEnabled();
    const debug = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'debug');
    const manifestPath = path.join(debug, 'AndroidManifest.xml');
    const xmlPath = path.join(debug, 'res', 'xml', 'foodguard_local_network.xml');
    const certPath = path.join(debug, 'res', 'raw', 'foodguard_local_ca.pem');
    const manifest = await XML.readXMLAsync({ path: manifestPath });
    const application = manifest.manifest.application?.[0]?.$;
    if (!application) throw new Error('Android debug application manifest is missing.');
    const certFile = process.env.FOODGUARD_LOCAL_TLS_CERT;
    let certificate;
    if (certFile) {
      const cert = await fs.readFile(certFile);
      const parsed = new X509Certificate(cert);
      if (!parsed.ca || !parsed.checkHost('localhost') || Date.now() >= Date.parse(parsed.validTo)) throw new Error('The local development certificate is invalid or expired.');
      certificate = cert;
      if (application['android:networkSecurityConfig'] && application['android:networkSecurityConfig'] !== '@xml/foodguard_local_network') throw new Error('Android debug network security config already exists.');
      application['android:networkSecurityConfig'] = '@xml/foodguard_local_network';
      await fs.mkdir(path.dirname(xmlPath), { recursive: true });
      await fs.mkdir(path.dirname(certPath), { recursive: true });
      await fs.writeFile(certPath, cert);
      await fs.writeFile(xmlPath, '<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n  <base-config cleartextTrafficPermitted="true" />\n  <domain-config>\n    <domain includeSubdomains="false">localhost</domain>\n    <trust-anchors><certificates src="@raw/foodguard_local_ca" /></trust-anchors>\n  </domain-config>\n</network-security-config>\n');
    } else if (application['android:networkSecurityConfig'] === '@xml/foodguard_local_network') {
      delete application['android:networkSecurityConfig'];
      await Promise.all([fs.rm(xmlPath, { force: true }), fs.rm(certPath, { force: true })]);
    }
    await XML.writeXMLAsync({ path: manifestPath, xml: manifest });
    const release = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'release');
    const releaseManifestPath = path.join(release, 'AndroidManifest.xml');
    const releaseXml = path.join(release, 'res', 'xml', 'foodguard_verification_network.xml');
    const releaseCert = path.join(release, 'res', 'raw', 'foodguard_verification_ca.pem');
    const exists = await fs.access(releaseManifestPath).then(() => true, () => false);
    if (verification || exists) {
      const overlay = exists ? await XML.readXMLAsync({ path: releaseManifestPath }) : { manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, application: [{ $: {} }] } };
      const app = verificationApplication(overlay);
      if (verification) {
        if (app['android:networkSecurityConfig'] && app['android:networkSecurityConfig'] !== '@xml/foodguard_verification_network') throw new Error('Preserve the existing release network configuration.');
        app['android:networkSecurityConfig'] = '@xml/foodguard_verification_network';
        await fs.mkdir(path.dirname(releaseCert), { recursive: true });
        await fs.mkdir(path.dirname(releaseXml), { recursive: true });
        await fs.writeFile(releaseCert, certificate);
        await fs.writeFile(releaseXml, verificationNetwork);
      } else if (app['android:networkSecurityConfig'] === '@xml/foodguard_verification_network') delete app['android:networkSecurityConfig'];
      app['android:usesCleartextTraffic'] = 'false';
      await fs.mkdir(release, { recursive: true });
      await XML.writeXMLAsync({ path: releaseManifestPath, xml: overlay });
    }
    if (!verification) await Promise.all([fs.rm(releaseXml, { force: true }), fs.rm(releaseCert, { force: true })]);
    return mod;
  }]);
};
module.exports.localVerificationEnabled = localVerificationEnabled;
module.exports.verificationNetwork = verificationNetwork;
module.exports.verificationApplication = verificationApplication;
