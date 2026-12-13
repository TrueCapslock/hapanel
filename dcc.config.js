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
  ],
};
