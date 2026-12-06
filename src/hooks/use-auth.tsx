'use client';

import { useUser, useAuth as useFirebaseAuth } from '@/firebase';
import { signOut as firebaseSignOut } from 'firebase/auth';

export const useAuth = () => {
  const { user, isUserLoading, userError } = useUser();
  const auth = useFirebaseAuth();

  const logout = async () => {
    if (auth) {
      await firebaseSignOut(auth);
    } else {
      console.error("Firebase auth instance not available for logout.");
    }
  };

  /** Fresh Firebase ID token to send with AI server actions (refreshed automatically when near expiry). */
  const getIdToken = async (): Promise<string> => {
    if (!user) {
      throw new Error('You must be signed in to use this feature.');
    }
    return user.getIdToken();
  };

  return { user, loading: isUserLoading, error: userError, logout, getIdToken };
};
