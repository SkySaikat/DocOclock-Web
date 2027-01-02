import React, { useEffect, useRef } from 'react';
import { useAuth } from '../../AuthContext';
import { useRoleGuard } from '../../hooks/useRoleGuard';
import { UserRole } from '../../types';

interface ProtectedRouteProps {
  children: React.ReactNode;
  expectedRole: UserRole;
  /** Called once when the server profile belongs to another role (or none). */
  onRedirect?: (path: string, message: string) => void;
}

/**
 * Role gate for every role route. The decision comes from the server
 * profile via useRoleGuard; wrong-role users are redirected to their own
 * dashboard with a message instead of seeing the page or being logged out.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, expectedRole, onRedirect }) => {
  const { loading, userRole, profile } = useAuth();
  const guard = useRoleGuard(expectedRole);
  const redirected = useRef(false);

  useEffect(() => {
    if (guard.status === 'denied' && guard.decision.redirectTo && onRedirect && !redirected.current) {
      redirected.current = true;
      onRedirect(guard.decision.redirectTo, guard.decision.message || 'That page is not available for your account.');
    }
  }, [guard, onRedirect]);

  if (loading || guard.status === 'checking') return <p role="status">Checking your session…</p>;
  if (guard.status === 'denied') {
    return (
      <p role="alert">
        {guard.decision.message || 'This page is not available for your account.'}{' '}
        {guard.decision.redirectTo && !onRedirect && (
          <a href={guard.decision.redirectTo}>Go to your dashboard</a>
        )}
      </p>
    );
  }
  // Server guard passed; client profile must also be present and consistent.
  if (!profile || userRole !== expectedRole) return <p role="status">Checking your session…</p>;
  return <>{children}</>;
};
