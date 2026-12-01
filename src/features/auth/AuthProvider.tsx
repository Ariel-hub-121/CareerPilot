import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { UserIdentity } from '../../types/domain'
import { NoticeDialog } from '../../shared/NoticeDialog'

interface AuthContextValue {
  status: 'unconfigured' | 'loading' | 'authenticated' | 'unauthenticated'
  user: UserIdentity | null
  pendingAction: 'sign-in' | 'sign-out' | null
  requestSignIn: () => void
  requestSignOut: () => void
}
const AuthContext = createContext<AuthContextValue | null>(null)

type AuthClient = typeof import('./auth')
const hasFirebaseConfig = [
  import.meta.env.VITE_FIREBASE_API_KEY,
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  import.meta.env.VITE_FIREBASE_PROJECT_ID,
  import.meta.env.VITE_FIREBASE_APP_ID,
].every(value => typeof value === 'string' && value.trim().length > 0)

function getAuthErrorMessage(error: unknown, action: 'sign-in' | 'sign-out' | 'initialize'): string | null {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null
    case 'auth/popup-blocked':
      return '登入視窗被瀏覽器擋住了，請允許此網站開啟彈出視窗後再試一次。'
    case 'auth/unauthorized-domain':
      return '目前網址尚未開放 Google 登入，請聯絡專案管理者完成設定。'
    case 'auth/operation-not-allowed':
      return 'Google 登入尚未啟用，請聯絡專案管理者完成設定。'
    case 'auth/network-request-failed':
      return '連線失敗，請確認網路後再試一次。'
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return '登入服務的設定有誤，請聯絡專案管理者。'
    default:
      if (action === 'sign-out') return '登出失敗，請稍後再試。'
      if (action === 'initialize') return '登入服務暫時無法使用，請重新整理頁面後再試。'
      return 'Google 登入失敗，請稍後再試。'
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthContextValue['status']>(hasFirebaseConfig ? 'loading' : 'unconfigured')
  const [user, setUser] = useState<UserIdentity | null>(null)
  const [pendingAction, setPendingAction] = useState<AuthContextValue['pendingAction']>(null)
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null)
  const authClient = useRef<AuthClient | null>(null)
  const actionInProgress = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    let disposed = false
    let unsubscribe: (() => void) | undefined

    // Load Firebase only when configured so the public pages can also run without credentials.
    if (hasFirebaseConfig) {
      void import('./auth').then(client => {
        if (disposed) return
        authClient.current = client
        unsubscribe = client.subscribeToAuth(firebaseUser => {
          if (disposed) return
          setUser(firebaseUser ? {
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName,
            photoURL: firebaseUser.photoURL,
          } : null)
          setStatus(firebaseUser ? 'authenticated' : 'unauthenticated')
        })
      }).catch(error => {
        if (disposed) return
        authClient.current = null
        setUser(null)
        setStatus('unconfigured')
        setNotice({ title: '登入服務無法使用', message: getAuthErrorMessage(error, 'initialize') ?? '請重新整理頁面後再試。' })
      })
    }

    return () => {
      disposed = true
      mounted.current = false
      unsubscribe?.()
      authClient.current = null
    }
  }, [])

  async function runAuthAction(action: 'sign-in' | 'sign-out') {
    if (actionInProgress.current || status === 'loading') return
    const client = authClient.current
    if (!client || status === 'unconfigured') {
      setNotice({ title: '登入服務尚未就緒', message: '目前可以繼續瀏覽網站，請聯絡專案管理者完成登入設定後再試。' })
      return
    }
    if ((action === 'sign-in' && user) || (action === 'sign-out' && !user)) return

    actionInProgress.current = true
    setPendingAction(action)
    setNotice(null)
    try {
      // Invoke immediately from the click handler so browsers allow the Google popup.
      if (action === 'sign-in') await client.loginWithGoogle()
      else await client.logout()
      // The subscription is the source of truth, including changes in another tab.
    } catch (error) {
      const message = getAuthErrorMessage(error, action)
      if (mounted.current && message) setNotice({ title: action === 'sign-in' ? '無法登入' : '無法登出', message })
    } finally {
      actionInProgress.current = false
      if (mounted.current) setPendingAction(null)
    }
  }

  return <AuthContext.Provider value={{
    status,
    user,
    pendingAction,
    requestSignIn: () => { void runAuthAction('sign-in') },
    requestSignOut: () => { void runAuthAction('sign-out') },
  }}>
    {children}
    <NoticeDialog open={notice !== null} onClose={() => setNotice(null)} title={notice?.title ?? '登入提示'}>
      <p role="alert">{notice?.message}</p>
    </NoticeDialog>
  </AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
