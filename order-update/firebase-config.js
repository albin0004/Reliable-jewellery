/**
 * Firebase Realtime Database Live Configuration
 * =============================================
 * Hardcoded production credentials for Order.
 * Connects automatically to the live Firebase Realtime Database on any host
 * with zero manual setup or configuration prompts.
 */

(function () {
  'use strict';

  const LIVE_FIREBASE_CONFIG = Object.freeze({
    apiKey: 'AIzaSyDSWqrXU8zj8cgf5Hqz-lDQ1MgVFqfVKTk',
    authDomain: 'jewellery2026reliable.firebaseapp.com',
    databaseURL: 'https://jewellery2026reliable-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'jewellery2026reliable',
    storageBucket: 'jewellery2026reliable.firebasestorage.app',
    messagingSenderId: '942211910337',
    appId: '1:942211910337:web:66b9626444f200dfd4a240'
  });

  window.DEFAULT_FIREBASE_CONFIG = LIVE_FIREBASE_CONFIG;

  window.FirebaseConfigLoader = {
    async loadConfig() {
      return LIVE_FIREBASE_CONFIG;
    },
    getConfigSync() {
      return LIVE_FIREBASE_CONFIG;
    }
  };
})();
