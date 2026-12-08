import { getApps, initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: 'hyperoll-5a3a1.firebaseapp.com',
  projectId: 'hyperoll-5a3a1',
  storageBucket: 'hyperoll-5a3a1.firebasestorage.app',
  messagingSenderId: '476194039947',
  appId: '1:476194039947:web:4bbba298eaef23c9f50c8e',
  measurementId: 'G-90N1LB4STE',
}

const app = getApps().find((existingApp) => existingApp.name === '[DEFAULT]') ?? initializeApp(firebaseConfig)

export const auth = getAuth(app)
export const db = getFirestore(app)
