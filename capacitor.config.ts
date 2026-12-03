import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.onlyg4bb0.eclipseprotocol',
  appName: 'Eclipse Protocol',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#05070f',
    allowMixedContent: false,
  },
};

export default config;
