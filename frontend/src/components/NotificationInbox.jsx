import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';

function NotificationInbox() {
  const { isLoggedIn, loading: authLoading, user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (authLoading) return undefined;
    if (!isLoggedIn || !user?.id) {
      setNotifications([]);
      setLoading(false);
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError('');

    api.getNotifications({ all: true })
      .then((response) => {
        if (active) setNotifications(response.notifications || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Unable to load notifications.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, isLoggedIn, user?.id, refreshKey]);

  const markNotificationRead = async (notification) => {
    if (notification.is_read) return;

    try {
      await api.markNotificationRead(notification.id);
      setNotifications((current) => current.map((item) => (
        item.id === notification.id ? { ...item, is_read: true } : item
      )));
      setError('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to update notification.');
    }
  };

  const markAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setError('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to update notifications.');
    }
  };

  const unreadCount = notifications.filter((notification) => !notification.is_read).length;

  if (authLoading) {
    return (
      <section className="notification-inbox" aria-busy="true">
        <p className="notification-inbox-status">Loading your notifications...</p>
      </section>
    );
  }

  if (!isLoggedIn || !user?.id) {
    return (
      <section className="notification-inbox">
        <h1>Notifications</h1>
        <p>Log in to view your notifications.</p>
        <Link className="notification-inbox-action" to="/login">Log in</Link>
      </section>
    );
  }

  return (
    <section className="notification-inbox">
      <div className="notification-inbox-heading">
        <div>
          <h1>Notifications</h1>
          <p>{notifications.length} total · {unreadCount} unread</p>
        </div>
        <div className="notification-inbox-actions">
          <button type="button" onClick={() => setRefreshKey((current) => current + 1)} disabled={loading}>
            Refresh
          </button>
          {unreadCount > 0 && (
            <button type="button" onClick={markAllRead} disabled={loading}>
              Mark all read
            </button>
          )}
        </div>
      </div>

      {error && <p className="notification-inbox-error" role="alert">{error}</p>}

      {loading ? (
        <p className="notification-inbox-status">Loading your notifications...</p>
      ) : notifications.length > 0 ? (
        <div className="notification-inbox-list">
          {notifications.map((notification) => (
            <button
              type="button"
              key={notification.id}
              className={`notification-inbox-item ${notification.is_read ? 'read' : 'unread'}`}
              onClick={() => { void markNotificationRead(notification); }}
              aria-label={`${notification.is_read ? 'Read' : 'Unread'} notification: ${notification.title}`}
            >
              <span className="notification-inbox-item-heading">
                <strong>{notification.title}</strong>
                <time dateTime={notification.created_at}>
                  {notification.created_at ? new Date(notification.created_at).toLocaleString() : ''}
                </time>
              </span>
              <span className="notification-inbox-message">{notification.message}</span>
            </button>
          ))}
        </div>
      ) : !error ? (
        <p className="notification-inbox-status">You&apos;re all caught up.</p>
      ) : null}
    </section>
  );
}

export default NotificationInbox;
