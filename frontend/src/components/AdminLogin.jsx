import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { supabase } from '../utils/supabase';
import { api } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useAdmin } from '../context/AdminContext';

function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { loading: authLoading } = useAuth();
  const { isAdminUser, loading: adminLoading } = useAdmin();

  useEffect(() => {
    if (isAdminUser) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [isAdminUser, navigate]);

  if (authLoading || adminLoading || isAdminUser) {
    return null;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      if (!otpSent) {
        const response = await api.startAdminLogin(cleanEmail, password);
        setOtpSent(true);
        setMessage(response.message);
      } else {
        const response = await api.verifyAdminLogin(cleanEmail, password, otp.trim());
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: response.session.access_token,
          refresh_token: response.session.refresh_token,
        });
        if (sessionError) throw sessionError;
        navigate('/admin/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Failed to login as admin');
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const response = await api.startAdminLogin(email.trim().toLowerCase(), password);
      setMessage(response.message);
    } catch (err) {
      setError(err.message || 'Unable to resend the verification code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-login-page">
      <div className="admin-login-container">
        <div className="admin-login-card">
          <div className="admin-login-header">
            <i className="fas fa-shield-alt"></i>
            <h1>Admin Login</h1>
            <p>{otpSent ? 'Enter the verification code sent to your admin email' : 'Enter your credentials to access the admin panel'}</p>
          </div>

          {message && (
            <div className="alert alert-success">
              <i className="fas fa-check-circle"></i> {message}
            </div>
          )}

          {error && (
            <div className="alert alert-error">
              <i className="fas fa-exclamation-circle"></i> {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="admin-login-form">
            <div className="form-group">
              <label><i className="fas fa-envelope"></i> Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="igupyq@gmail.com"
                required
                disabled={loading || otpSent}
              />
            </div>

            {!otpSent && (
              <div className="form-group">
                <label><i className="fas fa-lock"></i> Password</label>
                <div className="password-input-wrapper">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    disabled={loading}
                  />
                  <button type="button" className="password-toggle" onClick={() => setShowPass(!showPass)}>
                    <i className={showPass ? 'fas fa-eye-slash' : 'fas fa-eye'}></i>
                  </button>
                </div>
              </div>
            )}

            {otpSent && (
              <>
                <div className="form-group">
                  <label><i className="fas fa-key"></i> 6-digit verification code</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter code"
                    required
                    disabled={loading}
                  />
                </div>
                <button type="button" className="admin-login-btn" onClick={handleResendCode} disabled={loading}>
                  Resend verification code
                </button>
              </>
            )}

            <button type="submit" className="admin-login-btn" disabled={loading}>
              {loading
                ? (<><span className="spinner"></span> {otpSent ? 'Verifying...' : 'Sending code...'}</>)
                : (<><i className={otpSent ? 'fas fa-check' : 'fas fa-sign-in-alt'}></i> {otpSent ? 'Verify code & login' : 'Continue'}</>)}
            </button>
          </form>

          <div className="admin-login-footer">
            <Link to="/login">Back to User Login</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminLogin;