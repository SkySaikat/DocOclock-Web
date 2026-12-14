import React from 'react';
import { useAuth } from '../../AuthContext';
import { useRoleGuard } from '../../hooks/useRoleGuard';
import { UserRole } from '../../types';

interface ProtectedRouteProps {
  children: React.ReactNode;
  expectedRole: UserRole;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, expectedRole }) => {
  const { loading, userRole, profile } = useAuth();
  if (loading) return <p role="status">Checking your session…</p>;
  if (!profile || userRole !== expectedRole) return <p role="alert">This page is not available for your account.</p>;
  return <>{children}</>;
};
