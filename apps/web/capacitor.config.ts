import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cor925.gauntlet',
  appName: 'Gauntlet',
  webDir: 'dist',
  backgroundColor: '#0c0c0d',
  android: {
    // Health Connect requires API 26+; set in android/variables.gradle too.
    allowMixedContent: false,
  },
  plugins: {
    // Capacitor's patched fetch/XHR breaks Firestore's streaming connection in Android WebView.
    CapacitorHttp: { enabled: false },
    // Back is handled by our own PredictiveBackPlugin (so Android can animate it); the App plugin's
    // always-on callback would swallow every back press.
    App: { disableBackButtonHandler: true },
  },
};

export default config;
