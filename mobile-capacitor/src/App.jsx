import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';
import IncomingRealCallManager from './components/IncomingRealCallManager';
import WelcomeScreen from './screens/WelcomeScreen';
import LoginScreen from './screens/LoginScreen';
import RegisterScreen from './screens/RegisterScreen';
import DashboardPreview from './screens/DashboardPreview';
import HomeScreen from './screens/HomeScreen';
import ProfileScreen from './screens/ProfileScreen';
import TrustedContactsScreen from './screens/TrustedContactsScreen';
import FakeCallScreen from './screens/FakeCallScreen';
import IncomingFakeCallScreen from './screens/IncomingFakeCallScreen';
import ActiveFakeCallScreen from './screens/ActiveFakeCallScreen';
import RealCallingScreen from './screens/RealCallingScreen';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<WelcomeScreen />} />
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/register" element={<RegisterScreen />} />

          <Route
            element={
              <ProtectedRoute>
                <IncomingRealCallManager>
                  <AppLayout />
                </IncomingRealCallManager>
              </ProtectedRoute>
            }
          >
            <Route path="/home" element={<DashboardPreview />} />
            <Route path="/home-old" element={<HomeScreen />} />
            <Route path="/profile" element={<ProfileScreen />} />
            <Route path="/contacts" element={<TrustedContactsScreen />} />
            <Route path="/fake-call" element={<FakeCallScreen />} />
            <Route path="/fake-call/incoming" element={<IncomingFakeCallScreen />} />
            <Route path="/fake-call/active" element={<ActiveFakeCallScreen />} />
            <Route path="/real-calling" element={<RealCallingScreen />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
