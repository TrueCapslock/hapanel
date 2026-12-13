export default {
  name: 'HAPanel',
  commands: [
    {
      id: 'dev',
      label: 'Dev server',
      // Shown as "Start Dev server" / "Stop Dev server"; stopping ends the whole process tree.
      toggle: { start: 'npm run dev' },
      group: 'Development',
    },
    {
      id: 'test',
      label: 'Test',
      command: 'npm test',
      group: 'Development',
    },
    {
      id: 'lint',
      label: 'Lint',
      command: 'npm run lint',
      group: 'Development',
    },
    {
      id: 'build',
      label: 'Build',
      command: 'npm run build',
      group: 'Build',
    },
    {
      id: 'deploy-homeassistant',
      label: 'Deploy to Home Assistant',
      command: 'npm run deploy:homeassistant',
      confirm: true,
      group: 'Deploy',
    },
    {
      id: 'create-release',
      label: 'Create release',
      description: 'Raises the version, commits, tags and pushes; GitHub Actions publishes the release',
      command: 'node scripts/release.mjs "{input}"',
      input: { message: 'Version: patch, minor, major or x.y.z', placeholder: 'patch', default: 'patch' },
      confirm: true,
      group: 'Release',
    },
  ],
};
