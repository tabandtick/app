// The home-screen widget on iPhone and iPad: one of your lists, ticked off from there.
// @bacons/apple-targets makes it a target of its own (com.tabandtick.app.widget). It
// shares the app's App Group, where the app's key is kept in the keychain (see App.tsx).
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'widget',
  name: 'widget',
  displayName: 'Tab & Tick',
  bundleIdentifier: '.widget',
  deploymentTarget: '17.0', // interactive widgets, and choosing the list
  colors: {
    $accent: { color: '#6d4bd8', darkColor: '#bea8fa' },
    $widgetBackground: { color: '#ffffff', darkColor: '#1e1f20' },
  },
  entitlements: {
    'com.apple.security.application-groups': ['group.com.tabandtick.app'],
  },
});
