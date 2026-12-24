import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import logo from '../assets/logo.png';

function Header({ theme, toggleTheme }) {
  const { isLoggedIn, user, userProfile, logout } = useAuth();
  const hasUserSession = isLoggedIn || Boolean(user?.id || userProfile?.id);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationToast, setNotificationToast] = useState(null);
  const [notificationsError, setNotificationsError] = useState('');
  const [siteVisitError, setSiteVisitError] = useState('');
  const seenNotificationIds = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
    setDropdownOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!notificationToast) return undefined;
    const timeoutId = window.setTimeout(() => setNotificationToast(null), 7000);
    return () => window.clearTimeout(timeoutId);
  }, [notificationToast]);

  useEffect(() => {
    if (!hasUserSession || !user?.id) {
      setUnreadCount(0);
      setNotificationToast(null);
      seenNotificationIds.current = null;
      setNotificationsError('');
      return undefined;
    }

    let active = true;
    const refresh = async () => {
      try {
        const response = await api.getNotifications();
        if (active) {
          const currentNotifications = response.notifications || [];
          const previousIds = seenNotificationIds.current;
          if (previousIds) {
            const newestUnread = currentNotifications.find((notification) => (
              !notification.is_read && !previousIds.has(notification.id)
            ));
            if (newestUnread) setNotificationToast(newestUnread);
          }
          seenNotificationIds.current = new Set(currentNotifications.map((notification) => notification.id));
          setUnreadCount(response.unreadCount ?? 0);
          setNotificationsError('');
        }
      } catch (error) {
        if (active) setNotificationsError(error.message || 'Unable to load notifications.');
      }
    };

    void refresh();
    const intervalId = window.setInterval(() => { void refresh(); }, 30_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasUserSession, user?.id, location.pathname]);

  useEffect(() => {
    if (!hasUserSession || !user?.id) {
      setSiteVisitError('');
      return undefined;
    }

    let active = true;
    const recordSiteVisit = async () => {
      if (document.visibilityState !== 'visible') return;

      try {
        await api.recordSiteVisit();
        if (active) setSiteVisitError('');
      } catch (error) {
        if (active) setSiteVisitError(error.message || 'Unable to update site visit activity.');
      }
    };

    void recordSiteVisit();
    document.addEventListener('visibilitychange', recordSiteVisit);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', recordSiteVisit);
    };
  }, [hasUserSession, user?.id, location.pathname]);

  const handleLogout = async () => {
    await logout();
    setDropdownOpen(false);
    setMobileOpen(false);
    navigate('/');
  };

  const displayName =
    userProfile?.name ||
    user?.name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'User';

  const avatarUrl =
    userProfile?.avatar_url ||
    user?.avatar_url ||
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    null;

  const initial = displayName.charAt(0).toUpperCase();

  const isActive = (path) => location.pathname === path;

  const getMarqueeMessage = () => {
    const path = location.pathname;

    if (path === '/') return 'Welcome to Exam Saarthi — Your gateway to previous year question papers for all universities!';
    if (path === '/university') return '🎓 All Universities PYQ at one place — Search your university and download papers for free!';
    if (path === '/igu') return '📚 Indira Gandhi University (IGU) Previous Year Papers — Choose your course and semester.';
    if (path.startsWith('/igu-')) return '📝 IGU Previous Year Papers — Search by subject, semester or year and download after login.';
    if (path === '/about') return '💡 Learn more about Exam Saarthi — Making previous year papers simple and accessible.';
    if (path === '/contact') return '📩 Need help? Contact the Exam Saarthi team for support and suggestions.';
    if (path === '/resume-builder') return 'Create a student resume with the Exam Saarthi resume builder.';
    if (path === '/ai-study-assistant') return 'Need a question paper? The Exam Saarthi Paper Assistant can guide you.';
    if (path === '/login' || path === '/register') return '🔐 Login or register to access and download previous year question papers.';
    if (path === '/dashboard') return '📊 Your Exam Saarthi dashboard — Track your profile and downloaded papers.';
    if (path === '/profile') return '👤 Manage your Exam Saarthi profile and account details.';
    return 'Exam Saarthi — Free previous year question papers for all students.';
  };

  return (
    <header>
      <div className="header-content">
        {/* LOGO */}
        <Link to="/" className="logo-area">
          <img
            src={logo}
            alt="Exam Saarthi"
            className="logo-img"
            onError={(e) => (e.target.style.display = 'none')}
          />
          <h1 className="header-title">Exam Saarthi</h1>
        </Link>

        {/* DESKTOP NAV */}
        <nav className="desktop-nav">
          <ul>
            <li>
              <Link to="/" className={isActive('/') ? 'active-nav-link' : ''}>
                Home
              </Link>
            </li>
            <li>
              <Link
                to="/university"
                className={isActive('/university') ? 'active-nav-link' : ''}
              >
                Universities
              </Link>
            </li>
            <li>
              <Link
                to="/about"
                className={isActive('/about') ? 'active-nav-link' : ''}
              >
                About
              </Link>
            </li>
            <li>
              <Link
                to="/contact"
                className={isActive('/contact') ? 'active-nav-link' : ''}
              >
                Contact
              </Link>
            </li>
            <li>
              <Link
                to="/resume-builder"
                className={isActive('/resume-builder') ? 'active-nav-link' : ''}
              >
                Resume Builder
              </Link>
            </li>
          </ul>

          {/* ====== YE HAI MAIN PART ====== */}
          {hasUserSession && (
            <div className="notification-center">
              <Link
                to="/notifications"
                className="notification-bell"
                aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
                title="Open all notifications"
              >
                <i className="fas fa-bell"></i>
                {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </Link>
            </div>
          )}

          {hasUserSession ? (
            // LOGGED IN - show profile
            <div
              className="user-info"
              onClick={(e) => {
                e.stopPropagation();
                setDropdownOpen(!dropdownOpen);
              }}
            >
              <div className="user-avatar">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    className="user-avatar-img"
                    onError={(e) => {
                      e.target.style.display = 'none';
                    }}
                  />
                ) : (
                  <span className="user-avatar-initial">{initial}</span>
                )}
              </div>
              <span className="user-name">{displayName}</span>
              <i
                className="fas fa-chevron-down"
                style={{ fontSize: '0.7rem' }}
              ></i>

              {dropdownOpen && (
                <div
                  className="dropdown-menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="dropdown-user-header">
                    <div className="dropdown-avatar">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={displayName}
                          className="dropdown-avatar-img"
                        />
                      ) : (
                        <span className="dropdown-avatar-initial">
                          {initial}
                        </span>
                      )}
                    </div>
                    <div className="dropdown-user-info">
                      <span className="dropdown-user-name">{displayName}</span>
                      <span className="dropdown-user-email">{user?.email}</span>
                    </div>
                  </div>

                  <hr className="dropdown-divider" />

                  <Link
                    to="/profile"
                    className="dropdown-item"
                    onClick={() => setDropdownOpen(false)}
                  >
                    <i className="fas fa-user"></i> My Profile
                  </Link>
                  <Link
                    to="/dashboard"
                    className="dropdown-item"
                    onClick={() => setDropdownOpen(false)}
                  >
                    <i className="fas fa-tachometer-alt"></i> Dashboard
                  </Link>

                  <hr className="dropdown-divider" />

                  <button
                    onClick={handleLogout}
                    className="dropdown-item danger"
                  >
                    <i className="fas fa-sign-out-alt"></i> Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            // NOT LOGGED IN - show login button
            <Link to="/login" className="login-btn">
              <i className="fas fa-sign-in-alt"></i> Login
            </Link>
          )}

          <div className="theme-toggle" onClick={toggleTheme}>
            <i className={theme === 'light' ? 'fas fa-moon' : 'fas fa-sun'}></i>
          </div>
        </nav>

        {hasUserSession && (
          <div className="notification-center mobile-header-notification">
            <Link
              to="/notifications"
              className="notification-bell"
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              title="Open all notifications"
            >
              <i className="fas fa-bell"></i>
              {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
            </Link>
          </div>
        )}

        {/* MOBILE MENU BUTTON */}
        <button
          className="mobile-menu-btn"
          onClick={() => setMobileOpen(!mobileOpen)}
        >
          <i className={mobileOpen ? 'fas fa-times' : 'fas fa-bars'}></i>
        </button>
      </div>

      {(notificationsError || siteVisitError) && (
        <p className="header-notification-error" role="alert">
          {siteVisitError || notificationsError}
        </p>
      )}

      {notificationToast && (
        <aside className="notification-toast" role="status" aria-live="polite">
          <div className="notification-toast-content">
            <span>New notification</span>
            <strong>{notificationToast.title}</strong>
            <p>{notificationToast.message}</p>
            <Link to="/notifications" onClick={() => setNotificationToast(null)}>
              Open inbox
            </Link>
          </div>
          <button
            type="button"
            className="notification-toast-dismiss"
            aria-label="Dismiss notification"
            onClick={() => setNotificationToast(null)}
          >
            <i className="fas fa-times"></i>
          </button>
        </aside>
      )}

      {/* MARQUEE */}
      <marquee behavior="scroll" direction="left" scrollamount="6">
        <i className="fas fa-bullhorn"></i> {getMarqueeMessage()}
      </marquee>

      {/* MOBILE NAV */}
      {mobileOpen && (
        <nav className="mobile-nav" style={{ display: 'block' }}>
          {hasUserSession && (
            <div className="mobile-user-card">
              <div className="mobile-user-avatar">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    className="mobile-avatar-img"
                  />
                ) : (
                  <span className="mobile-avatar-initial">{initial}</span>
                )}
              </div>
              <div className="mobile-user-details">
                <span className="mobile-user-name">{displayName}</span>
                <span className="mobile-user-email">{user?.email}</span>
              </div>
            </div>
          )}

          <ul>
            <li>
              <Link to="/">Home</Link>
            </li>
            <li>
              <Link to="/university">Universities</Link>
            </li>
            <li>
              <Link to="/about">About</Link>
            </li>
            <li>
              <Link to="/contact">Contact</Link>
            </li>
            <li>
              <Link to="/resume-builder">Resume Builder</Link>
            </li>
          </ul>

          {hasUserSession ? (
            <>
              <div style={{ padding: '8px 15px' }}>
                <Link to="/profile" className="mobile-login-btn">
                  <i className="fas fa-user"></i> Profile
                </Link>
              </div>
              <div style={{ padding: '8px 15px' }}>
                <button
                  onClick={handleLogout}
                  className="mobile-login-btn mobile-logout-btn"
                >
                  <i className="fas fa-sign-out-alt"></i> Logout
                </button>
              </div>
            </>
          ) : (
            <div style={{ padding: '15px' }}>
              <Link to="/login" className="mobile-login-btn">
                <i className="fas fa-sign-in-alt"></i> Login
              </Link>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}

export default Header;
