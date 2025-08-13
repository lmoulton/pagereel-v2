import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Button from '../common/Button';
import './Header.css';

const Header: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();

  const handleLogout = () => {
    logout();
  };

  return (
    <header className="app-header">
      <div className="header-content">
        <Link to="/" className="header-logo">
          <img src="/logo.svg" alt="Post2Clip" className="logo" />
        </Link>

        <div className="header-actions">
          {isAuthenticated && user ? (
            <div className="header-user-menu">
              <Link to="/dashboard" className="user-info">
                <div className="user-details">
                  <span className="user-name">{user.name}</span>
                  <span className="user-plan">{user.subscription.tier} plan</span>
                </div>
                <div className="user-avatar">
                  {user.name.charAt(0).toUpperCase()}
                </div>
              </Link>
              <Button 
                variant="secondary" 
                size="small" 
                onClick={handleLogout}
                className="logout-btn"
              >
                Logout
              </Button>
            </div>
          ) : (
            <div className="header-auth-buttons">
              <Link to="/login">
                <Button variant="secondary" size="small">
                  Sign In
                </Button>
              </Link>
              <Link to="/register">
                <Button size="small">
                  Sign Up
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;