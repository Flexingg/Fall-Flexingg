import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cc.randalls.gauntlet',
  appName: 'Gauntlet',
  webDir: 'dist',
  backgroundColor: '#0c0c0d',
  android: {
    // Health Connect requires API 26+; set in android/variables.gradle too.
    allowMixedContent: false,
  },
  plugins: {
    // Native HTTP bypasses CORS for self-hosted SparkyFitness direct mode, but its patched
    // fetch/XHR breaks Firebase Firestore's streaming connection in Android WebView.
    CapacitorHttp: { enabled: process.env.VITE_STORE_BUILD !== '1' },
    // Back is handled by our own PredictiveBackPlugin (so Android can animate it); the App plugin's
    // always-on callback would swallow every back press.
    App: { disableBackButtonHandler: true },
  },
};

export default config;
