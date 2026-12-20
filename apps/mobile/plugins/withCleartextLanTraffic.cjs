const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

/**
 * Enables cleartext HTTP traffic in generated AndroidManifest.xml so standalone
 * APK builds can reach local Wi-Fi API servers (e.g. 192.168.x.x:4000) and
 * Windows Media Host streams (port 4747) during LAN watch parties.
 */
module.exports = function withCleartextLanTraffic(config) {
  return withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    app.$['android:usesCleartextTraffic'] = 'true';
    return mod;
  });
};
