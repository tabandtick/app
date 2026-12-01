// Siri on iPhone: puts siri/AddTaskIntent.swift in the app's own target, where iOS finds
// App Intents (it doesn't look in the libraries the app is built with), and tells Siri
// the app can also be called "Tab and Tick".
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const FILE = 'AddTaskIntent.swift';

module.exports = function withSiri(config) {
  config = withInfoPlist(config, (c) => {
    c.modResults.INAlternativeAppNames = [{ INAlternativeAppName: 'Tab and Tick' }];
    return c;
  });
  config = withDangerousMod(config, ['ios', (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(path.join(c.modRequest.projectRoot, 'siri', FILE), path.join(c.modRequest.platformProjectRoot, name, FILE));
    return c;
  }]);
  return withXcodeProject(config, (c) => {
    const project = c.modResults, name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    if (!project.hasFile(name + '/' + FILE)) {
      const target = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project, projectName: name });
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: name + '/' + FILE, groupName: name, project, targetUuid: target.uuid });
    }
    return c;
  });
};
