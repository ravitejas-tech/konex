import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import ErrorBoundary from './components/ErrorBoundary'
import DocumentTitle from './components/DocumentTitle'
import AppShell from './components/layout/AppShell'
import { refreshAuthenticatedUser } from './api/auth'
import { supabase } from './lib/supabase'
import { useAuthStore } from './store/auth'

const Landing = lazy(() => import('./pages/landing/Landing'))
const Login = lazy(() => import('./pages/Login'))
const NotFound = lazy(() => import('./pages/NotFound'))
const Overview = lazy(() => import('./pages/overview/Overview'))
const Campaigns = lazy(() => import('./pages/campaigns/Campaigns'))
const NewCampaign = lazy(() => import('./pages/campaigns/NewCampaign'))
const CampaignDetail = lazy(() => import('./pages/campaigns/CampaignDetail'))
const Contacts = lazy(() => import('./pages/contacts/Contacts'))
const ContactForm = lazy(() => import('./pages/contacts/ContactForm'))
const ImportContacts = lazy(() => import('./pages/contacts/ImportContacts'))
const Sharing = lazy(() => import('./pages/contacts/Sharing'))
const ShareContacts = lazy(() => import('./pages/contacts/ShareContacts'))
const ShareReview = lazy(() => import('./pages/contacts/ShareReview'))
const Templates = lazy(() => import('./pages/templates/Templates'))
const TemplateEditor = lazy(() => import('./pages/templates/TemplateEditor'))
const Settings = lazy(() => import('./pages/settings/Settings'))
const EmailAccounts = lazy(() => import('./pages/settings/EmailAccounts'))
const People = lazy(() => import('./pages/settings/People'))
const ChangePassword = lazy(() => import('./pages/settings/ChangePassword'))

function KeepQueryRedirect({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}

export default function App() {
  const hasToken = useAuthStore((state) => !!state.token)
  const setAuth = useAuthStore((state) => state.setAuth)
  const setToken = useAuthStore((state) => state.setToken)
  const logout = useAuthStore((state) => state.logout)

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
      <DocumentTitle />
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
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
    </BrowserRouter>
  )
}
