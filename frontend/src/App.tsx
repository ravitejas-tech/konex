import { lazy, Suspense, useEffect, type ComponentType } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import ErrorBoundary from './components/ErrorBoundary'
import DocumentTitle from './components/DocumentTitle'
import AppShell from './components/layout/AppShell'
import { refreshAuthenticatedUser } from './api/auth'
import { supabase } from './lib/supabase'
import { useAuthStore } from './store/auth'

const appPages: Array<() => Promise<unknown>> = []
function appPage<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  appPages.push(load)
  return lazy(load)
}

function preloadAppPages(): () => void {
  const run = () => appPages.forEach((load) => void load().catch(() => undefined))
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(run, { timeout: 4000 })
    return () => window.cancelIdleCallback(handle)
  }
  const handle = window.setTimeout(run, 2000)
  return () => window.clearTimeout(handle)
}

const Landing = lazy(() => import('./pages/landing/Landing'))
const Login = lazy(() => import('./pages/Login'))
const Privacy = lazy(() => import('./pages/legal/Privacy'))
const Terms = lazy(() => import('./pages/legal/Terms'))
const NotFound = appPage(() => import('./pages/NotFound'))
const Overview = appPage(() => import('./pages/overview/Overview'))
const Campaigns = appPage(() => import('./pages/campaigns/Campaigns'))
const NewCampaign = appPage(() => import('./pages/campaigns/NewCampaign'))
const CampaignDetail = appPage(() => import('./pages/campaigns/CampaignDetail'))
const Contacts = appPage(() => import('./pages/contacts/Contacts'))
const ContactForm = appPage(() => import('./pages/contacts/ContactForm'))
const ImportContacts = appPage(() => import('./pages/contacts/ImportContacts'))
const Sharing = appPage(() => import('./pages/contacts/Sharing'))
const ShareContacts = appPage(() => import('./pages/contacts/ShareContacts'))
const ShareReview = appPage(() => import('./pages/contacts/ShareReview'))
const Templates = appPage(() => import('./pages/templates/Templates'))
const TemplateEditor = appPage(() => import('./pages/templates/TemplateEditor'))
const Settings = appPage(() => import('./pages/settings/Settings'))
const EmailAccounts = appPage(() => import('./pages/settings/EmailAccounts'))
const People = appPage(() => import('./pages/settings/People'))
const ChangePassword = appPage(() => import('./pages/settings/ChangePassword'))

function KeepQueryRedirect({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}

export function AppRoutes() {
  return (
    <>
      <DocumentTitle />
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route path="/overview" element={<Overview />} />

                <Route path="/campaigns" element={<Campaigns />} />
                <Route path="/campaigns/new" element={<NewCampaign />} />
                <Route path="/campaigns/:id" element={<CampaignDetail />} />

                <Route path="/contacts" element={<Contacts />} />
                <Route path="/contacts/new" element={<ContactForm />} />
                <Route path="/contacts/import" element={<ImportContacts />} />
                <Route path="/contacts/sharing" element={<Sharing />} />
                <Route path="/contacts/share" element={<ShareContacts />} />
                <Route path="/contacts/shared/:id" element={<ShareReview />} />
                <Route path="/contacts/:id" element={<ContactForm />} />

                <Route path="/templates" element={<Templates />} />
                <Route path="/templates/new" element={<TemplateEditor />} />
                <Route path="/templates/:id" element={<TemplateEditor />} />

                <Route path="/settings" element={<Settings />} />
                <Route path="/settings/accounts" element={<EmailAccounts />} />
                <Route path="/settings/people" element={<People />} />
                <Route path="/settings/password" element={<ChangePassword />} />

                <Route path="/senders" element={<KeepQueryRedirect to="/settings/accounts" />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </>
  )
}

export default function App() {
  const hasToken = useAuthStore((state) => !!state.token)
  const setAuth = useAuthStore((state) => state.setAuth)
  const setToken = useAuthStore((state) => state.setToken)
  const logout = useAuthStore((state) => state.logout)

  useEffect(() => (hasToken ? preloadAppPages() : undefined), [hasToken])

  useEffect(() => {
    if (!hasToken) return
    refreshAuthenticatedUser()
      .then(({ token, user }) => setAuth(token, user))
      .catch(() => logout())
  }, [hasToken, setAuth, logout])

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') useAuthStore.setState({ token: null, user: null })
      else if (session && event === 'TOKEN_REFRESHED') setToken(session.access_token)
    })
    return () => data.subscription.unsubscribe()
  }, [setToken])

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
