import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import ErrorBoundary from './components/ErrorBoundary'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import ContactRequests from './pages/ContactRequests'
import Leads from './pages/Leads'
import Campaigns from './pages/Campaigns'
import CampaignWorkflow from './pages/CampaignWorkflow'
import EmailBlasts from './pages/EmailBlasts'
import NewEmailBlast from './pages/NewEmailBlast'
import EmailBlastDetail from './pages/EmailBlastDetail'
import Senders from './pages/Senders'
import Domains from './pages/Domains'
import Users from './pages/Users'
import MarketingCalendar from './pages/MarketingCalendar'
import Analytics from './pages/Analytics'
import SocialPostPage from './pages/SocialPostPage'
import EmailTemplates from './pages/EmailTemplates'
import Proposals from './pages/Proposals'
import NewProposal from './pages/NewProposal'
import ProposalDetail from './pages/ProposalDetail'
import Pipeline from './pages/Pipeline'
import NewPipelineDeal from './pages/NewPipelineDeal'
import PipelineDetail from './pages/PipelineDetail'
import NotFound from './pages/NotFound'
import DocumentTitle from './components/DocumentTitle'
import Roles from './pages/Roles'
import KnowledgeBase from './pages/KnowledgeBase'
import EmailLists from './pages/EmailLists'
import DesignSettings from './pages/DesignSettings'
import VPIManagement from './pages/VPIManagement'
import LeadVPIPage from './pages/LeadVPIPage'
import { refreshAuthenticatedUser } from './api/auth'
import { supabase } from './lib/supabase'
import { useAuthStore } from './store/auth'

export default function App() {
  const hasToken = useAuthStore((state) => !!state.token)
  const setAuth = useAuthStore((state) => state.setAuth)
  const setToken = useAuthStore((state) => state.setToken)
  const logout = useAuthStore((state) => state.logout)

  // Refresh user profile on every page load so module list stays current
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
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />

            <Route element={<ProtectedRoute requiredModule="contact_requests" />}>
              <Route path="/contact-requests" element={<ContactRequests />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="leads" />}>
              <Route path="/leads" element={<Leads />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="campaigns" />}>
              <Route path="/campaigns" element={<Campaigns />} />
              <Route path="/campaigns/:id/workflow" element={<CampaignWorkflow />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="email_blasts" />}>
              <Route path="/email-blasts" element={<EmailBlasts />} />
              <Route path="/email-blasts/new" element={<NewEmailBlast />} />
              <Route path="/email-blasts/lists" element={<EmailLists />} />
              <Route path="/email-blasts/:id" element={<EmailBlastDetail />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="email_templates" />}>
              <Route path="/email-templates" element={<EmailTemplates />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="proposals" />}>
              <Route path="/proposals" element={<Proposals />} />
              <Route path="/proposals/new" element={<NewProposal />} />
              <Route path="/proposals/:id" element={<ErrorBoundary><ProposalDetail /></ErrorBoundary>} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="pipeline" />}>
              <Route path="/pipeline" element={<Pipeline />} />
              <Route path="/pipeline/new" element={<NewPipelineDeal />} />
              <Route path="/pipeline/:id" element={<PipelineDetail />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="senders" />}>
              <Route path="/senders" element={<Senders />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="domains" />}>
              <Route path="/domains" element={<Domains />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="calendar" />}>
              <Route path="/calendar" element={<MarketingCalendar />} />
              <Route path="/posts/:postId" element={<SocialPostPage />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="analytics" />}>
              <Route path="/analytics" element={<Analytics />} />
            </Route>

            <Route element={<ProtectedRoute requiredModule="users" />}>
              <Route path="/users" element={<Users />} />
              <Route path="/vpi" element={<VPIManagement />} />
            </Route>

            <Route element={<ProtectedRoute requiredRole="admin" />}>
              <Route path="/roles" element={<Roles />} />
              <Route path="/knowledge" element={<KnowledgeBase />} />
              <Route path="/design" element={<DesignSettings />} />
            </Route>

            <Route path="/leads/:leadId/vpi" element={<LeadVPIPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
