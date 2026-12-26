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
    apiKey: 'AIzaSyCJLCXGc4_b7xEtwGVbnmQXT1zLjsJpIl0',
    authDomain: 'reliable-stock-updates.firebaseapp.com',
    databaseURL: 'https://reliable-stock-updates-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'reliable-stock-updates',
    storageBucket: 'reliable-stock-updates.firebasestorage.app',
    messagingSenderId: '1064021891420',
    appId: '1:1064021891420:web:88f6bf4660850ad3b58999'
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
