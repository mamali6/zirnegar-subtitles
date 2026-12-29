import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.zirnegar.subtitles',
  appName: 'زیرنگار',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#f4f6fa',
  },
};

export default config;
