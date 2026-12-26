/**
 * Firebase Realtime Database Live Configuration
 * =============================================
 * Hardcoded production credentials for Manufacturing Stock.
 * Connects automatically to the live Firebase Realtime Database on any host
 * with zero manual setup or configuration prompts.
 */

(function () {
  'use strict';

  const LIVE_FIREBASE_CONFIG = Object.freeze({
    apiKey: 'AIzaSyB_4gOZF_joZrrkNDAYaET4bBf6e50ZjqU',
    authDomain: 'manufacturing-stocks.firebaseapp.com',
    databaseURL: 'https://manufacturing-stocks-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'manufacturing-stocks',
    storageBucket: 'manufacturing-stocks.firebasestorage.app',
    messagingSenderId: '791161079311',
    appId: '1:791161079311:web:9706832de1fb70231bc57a'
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
