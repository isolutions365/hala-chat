/**
 * Shared Firebase configuration pointing to Hala Chat's authoritative cloud project.
 * Keeps existing users, Firestore database, rules, Cloud Functions, and Google Maps setup intact.
 */
export const HALA_FIREBASE_CONFIG = {
  projectId: 'gen-lang-client-0446181078',
  appId: '1:944184590586:web:52238107ee687e825f0943',
  authDomain: 'gen-lang-client-0446181078.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-hala-efac1993-f3c4-44ed-b676-ccb87cb486aa',
  storageBucket: 'gen-lang-client-0446181078.firebasestorage.app',
  messagingSenderId: '944184590586',
  cloudFunctionsRegion: 'europe-west1',
  androidApplicationId: 'com.halachat.app',
  iosBundleId: 'com.halachat.app',
} as const;

export const HALA_NOTIFICATION_CHANNELS = {
  messages: 'hala_messages_v5',
  calls: 'hala_calls_v5',
} as const;
