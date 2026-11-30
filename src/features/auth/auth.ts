import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signOut,
    onAuthStateChanged,
    type User,
} from "firebase/auth";

import { app } from "../../config/firebase-config";

export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
    prompt: "select_account",
});

export async function loginWithGoogle() {
    const result = await signInWithPopup(
        auth,
        googleProvider
    );

    return result.user;
}

export async function logout() {
    await signOut(auth);
}

export function subscribeToAuth(
    callback: (user: User | null) => void
) {
    return onAuthStateChanged(auth, callback);
}

export async function getIdToken() {
    const user = auth.currentUser;

    if (!user) {
        throw new Error("User is not authenticated");
  }

    return user.getIdToken();
}
