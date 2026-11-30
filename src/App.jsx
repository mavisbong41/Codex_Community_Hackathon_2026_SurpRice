import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import LoginPage from './LoginPage';
import GlobalStyle from './styles/globalStyle';
import { SessionProvider, useSession } from './context/Session';

const MainLayout = lazy(() => import('./components/layout/MainLayout'));
const WelcomePage = lazy(() => import('./WelcomePage'));

function AppRoutes() {
  const { ready, signedIn } = useSession();
  if (!ready) return null; // Firebase restores a previous sign-in before routing

  return (
    <Suspense fallback={null}>
    <Routes>
      <Route path="/login" element={signedIn ? <Navigate to="/welcome" replace /> : <LoginPage />} />
      <Route path="/welcome" element={signedIn ? <WelcomePage /> : <Navigate to="/login" replace />} />
      <Route path="/:mId/*" element={signedIn ? <MainLayout /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to={signedIn ? '/welcome' : '/login'} replace />} />
    </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <GlobalStyle />
      <SessionProvider>
        <AppRoutes />
      </SessionProvider>
    </BrowserRouter>
  );
}
