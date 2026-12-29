import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.zirnegar.subtitles',
  appName: 'زیرنگار',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#0b0f19',
  },
};

export default config;
