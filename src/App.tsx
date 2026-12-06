import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { AppProvider, useApp } from './context/AppContext'
import { ToastProvider } from './components/Toast'
import { BottomNav } from './components/BottomNav'
import { QuickAdd } from './components/QuickAdd'
import { Loading } from './components/States'
import { AuthPage } from './pages/AuthPage'
import { HomePage } from './pages/HomePage'
import { HistoryPage } from './pages/HistoryPage'
import { BudgetsPage } from './pages/BudgetsPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { SettingsPage } from './pages/SettingsPage'
import { ImportPage } from './pages/ImportPage'

function PrivateLayout() {
  const { user, loading } = useApp()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace />
  return (
    <div className="min-h-full pb-24 md:pb-0 md:pl-56">
      <main><Outlet /></main>
      <BottomNav />
      <QuickAdd />
    </div>
  )
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useApp()
  if (loading) return <Loading />
  return user ? <Navigate to="/" replace /> : <>{children}</>
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><AuthPage mode="login" /></PublicOnly>} />
      <Route path="/registro" element={<PublicOnly><AuthPage mode="register" /></PublicOnly>} />
      <Route element={<PrivateLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/movimientos" element={<HistoryPage />} />
        <Route path="/presupuestos" element={<BudgetsPage />} />
        <Route path="/analitica" element={<AnalyticsPage />} />
        <Route path="/ajustes" element={<SettingsPage />} />
        <Route path="/importar" element={<ImportPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </AppProvider>
    </BrowserRouter>
  )
}
