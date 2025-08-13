import React, { ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

interface PrivateRouteProps {
  children: ReactElement;
  requiredTier?: 'free' | 'pro';
}

const PrivateRoute: React.FC<PrivateRouteProps> = ({ 
  children, 
  requiredTier 
}) => {
  const { isAuthenticated, isLoading, user } = useAuth();
  const location = useLocation();

  // Show loading while checking authentication
  if (isLoading) {
    return (
      <div className="loading-page">
        <div className="loading-container">
          <img src="/logo.svg" alt="Post2Clip" className="logo" />
          <div className="spinner" />
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  // Redirect to login if not authenticated
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Check subscription tier if required
  if (requiredTier && user && user.subscription.tier !== requiredTier) {
    if (requiredTier === 'pro' && user.subscription.tier !== 'pro') {
      // Redirect to upgrade page or show upgrade modal
      return <Navigate to="/upgrade" state={{ from: location }} replace />;
    }
  }

  return children;
};

export default PrivateRoute;