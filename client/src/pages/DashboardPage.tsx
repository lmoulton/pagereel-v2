import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Button from '../components/common/Button';
import Header from '../components/layout/Header';
import './DashboardPage.css';

const DashboardPage: React.FC = () => {
  const { user, logout } = useAuth();

  if (!user) {
    return null; // This should be handled by PrivateRoute
  }

  const handleLogout = () => {
    logout();
  };

  const usagePercentage = Math.round((user.usage.videosThisMonth / user.subscriptionLimits.videosPerMonth) * 100);

  return (
    <div className="dashboard-page">
      <Header />
      <div className="dashboard-container">
        {/* Dashboard Title */}
        <div className="dashboard-title-section">
          <h1>Dashboard</h1>
        </div>

        {/* Main Content */}
        <main className="dashboard-main">
          {/* Quick Actions */}
          <div className="actions-section">
            <h2>Quick Actions</h2>
            <div className="actions-grid">
              <Link to="/" className="action-card">
                <div className="action-icon">🎬</div>
                <div className="action-content">
                  <h3>Create New Video</h3>
                  <p>Turn images into videos</p>
                </div>
              </Link>

              <div className="action-card">
                <div className="action-icon">📊</div>
                <div className="action-content">
                  <h3>View Analytics</h3>
                  <p>Coming soon</p>
                </div>
              </div>

              <div className="action-card">
                <div className="action-icon">⚙️</div>
                <div className="action-content">
                  <h3>Account Settings</h3>
                  <p>Coming soon</p>
                </div>
              </div>
            </div>
          </div>

          {/* Status Section */}
          <div className="status-section">
            <h2>Status</h2>
            <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon">🎬</div>
              <div className="stat-content">
                <h3>Videos Created</h3>
                <div className="stat-number">{user.usage.videosThisMonth}</div>
                <div className="stat-subtitle">This month</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon">📊</div>
              <div className="stat-content">
                <h3>Usage</h3>
                <div className="stat-number">{usagePercentage}%</div>
                <div className="stat-subtitle">of monthly limit</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon">⭐</div>
              <div className="stat-content">
                <h3>Plan</h3>
                <div className="stat-number">{user.subscription.tier}</div>
                <div className="stat-subtitle">Current tier</div>
              </div>
            </div>
            </div>
          </div>

          {/* Usage Progress */}
          <div className="usage-section">
            <h2>Monthly Usage</h2>
            <div className="usage-card">
              <div className="usage-header">
                <span>Videos Created</span>
                <span>{user.usage.videosThisMonth} / {user.subscriptionLimits.videosPerMonth}</span>
              </div>
              <div className="usage-progress">
                <div 
                  className="usage-progress-fill" 
                  style={{ width: `${Math.min(usagePercentage, 100)}%` }}
                />
              </div>
              {usagePercentage >= 80 && (
                <div className="usage-warning">
                  {usagePercentage >= 100 ? (
                    <p>⚠️ You've reached your monthly limit. Upgrade to Pro for unlimited videos!</p>
                  ) : (
                    <p>📊 You're approaching your monthly limit. Consider upgrading to Pro.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Plan Features */}
          <div className="features-section">
            <h2>Your Plan Features</h2>
            <div className="features-card">
              <div className="features-grid">
                <div className="feature-item">
                  <span className="feature-icon">🎥</span>
                  <div>
                    <strong>{user.subscriptionLimits.videosPerMonth}</strong> videos per month
                  </div>
                </div>
                <div className="feature-item">
                  <span className="feature-icon">🖼️</span>
                  <div>
                    <strong>{user.subscriptionLimits.maxImagesPerVideo}</strong> images per video
                  </div>
                </div>
                <div className="feature-item">
                  <span className="feature-icon">📱</span>
                  <div>
                    <strong>{user.subscriptionLimits.videoFormats.join(', ')}</strong> video format{user.subscriptionLimits.videoFormats.length > 1 ? 's' : ''}
                  </div>
                </div>
                <div className="feature-item">
                  <span className="feature-icon">🎯</span>
                  <div>
                    <strong>{user.subscriptionLimits.priority ? 'Priority' : 'Standard'}</strong> support
                  </div>
                </div>
              </div>

              {user.subscription.tier === 'free' && (
                <div className="upgrade-section">
                  <h3>Upgrade to Pro</h3>
                  <ul>
                    <li>100 videos per month</li>
                    <li>50 images per video</li>
                    <li>All video formats (9:16, 1:1, 16:9)</li>
                    <li>Priority support</li>
                    <li>Advanced features</li>
                  </ul>
                  <Button>Upgrade to Pro - $19.99/month</Button>
                </div>
              )}
            </div>
          </div>

        </main>
      </div>
    </div>
  );
};

export default DashboardPage;