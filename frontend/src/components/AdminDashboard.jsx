import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAdmin } from '../context/AdminContext';
import { supabase } from '../utils/supabase';
import { api } from '../utils/api';
import { adminCourseOptions, semesterOptions } from '../utils/coursePapers';

const initialPaperForm = {
  paper_id: '',
  paper_name: '',
  course_name: '',
  semester: '',
  year: '',
  google_drive_link: '',
};

function AdminDashboard() {
  const { user, logout } = useAuth();
  const { isAdminUser, loading } = useAdmin();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [stats, setStats] = useState({ totalUsers: 0, totalLoggedIn: 0, totalNotLoggedIn: 0, totalPapers: 0, recentDownloads: [] });
  const [users, setUsers] = useState([]);
  const [usersError, setUsersError] = useState('');
  const [papers, setPapers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState('');
  const [assistantQuestions, setAssistantQuestions] = useState([]);
  const [assistantQuestionsLoading, setAssistantQuestionsLoading] = useState(false);
  const [assistantQuestionsError, setAssistantQuestionsError] = useState('');
  const [assistantQuestionDeletingId, setAssistantQuestionDeletingId] = useState('');
  const [replyDrafts, setReplyDrafts] = useState({});
  const [replySendingId, setReplySendingId] = useState('');
  const [notificationMode, setNotificationMode] = useState('single');
  const [singleNotificationRecipientId, setSingleNotificationRecipientId] = useState('');
  const [selectedNotificationRecipientIds, setSelectedNotificationRecipientIds] = useState([]);
  const [notificationTitle, setNotificationTitle] = useState('');
  const [notificationMessage, setNotificationMessage] = useState('');
  const [notificationSending, setNotificationSending] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [paperForm, setPaperForm] = useState(initialPaperForm);
  const [paperSaving, setPaperSaving] = useState(false);
  const [formMessage, setFormMessage] = useState({ type: '', text: '' });

  useEffect(() => {
    if (!loading && !isAdminUser) navigate('/admin/login');
  }, [loading, isAdminUser, navigate]);

  useEffect(() => {
    if (isAdminUser) fetchData();
  }, [isAdminUser]);

  const fetchData = async () => {
    setLoadingData(true);
    try {
      const [usersResult, papersResult, logsResult, recentDownloadsResult] = await Promise.allSettled([
        api.getAdminUsers(),
        api.getAdminPapers(),
        api.getAdminLogs(),
        supabase.from('downloads').select('*').order('created_at', { ascending: false }).limit(10),
      ]);

      const usersData = usersResult.status === 'fulfilled' ? usersResult.value.users || [] : [];
      const papersData = papersResult.status === 'fulfilled' ? papersResult.value.papers || [] : [];
      const logsData = logsResult.status === 'fulfilled' ? logsResult.value.logs || [] : [];
      const recentDownloads = recentDownloadsResult.status === 'fulfilled' ? recentDownloadsResult.value.data || [] : [];

      const userCount = usersData.length;
      const paperCount = papersData.length;
      const loggedInUsers = usersData.filter((user) => user.last_login_at).length;
      const neverLoggedInUsers = Math.max(userCount - loggedInUsers, 0);

      setUsers(usersData);
      setUsersError(usersResult.status === 'rejected'
        ? usersResult.reason?.message || 'Unable to load users. Please try again.'
        : '');
      setPapers(papersData);
      setLogs(logsData);
      setStats({
        totalUsers: userCount,
        totalLoggedIn: loggedInUsers,
        totalNotLoggedIn: neverLoggedInUsers,
        totalPapers: paperCount,
        recentDownloads,
      });
    } catch (err) {
      setUsers([]);
      setUsersError('Unable to load admin data. Please try again.');
      setPapers([]);
      setLogs([]);
      setStats({
        totalUsers: 0,
        totalLoggedIn: 0,
        totalNotLoggedIn: 0,
        totalPapers: 0,
        recentDownloads: [],
      });
    } finally {
      setLoadingData(false);
    }
  };

  const fetchContacts = async () => {
    setContactsLoading(true);
    setContactsError('');
    try {
      const response = await api.getAdminContacts();
      setContacts(response.contacts || []);
    } catch (error) {
      setContactsError(error.message || 'Unable to load contact queries.');
    } finally {
      setContactsLoading(false);
    }
  };

  const fetchAssistantQuestions = async () => {
    setAssistantQuestionsLoading(true);
    setAssistantQuestionsError('');
    try {
      const response = await api.getAdminAssistantQuestions();
      setAssistantQuestions(response.questions || []);
    } catch (error) {
      setAssistantQuestionsError(error.message || 'Unable to load Paper Assistant questions.');
    } finally {
      setAssistantQuestionsLoading(false);
    }
  };

  useEffect(() => {
    if (isAdminUser && activeTab === 'queries') {
      void fetchContacts();
    }
  }, [isAdminUser, activeTab]);

  useEffect(() => {
    if (isAdminUser && activeTab === 'assistant-questions') {
      void fetchAssistantQuestions();
    }
  }, [isAdminUser, activeTab]);

  const handleDeleteAssistantQuestion = async (questionId) => {
    setAssistantQuestionDeletingId(questionId);
    setAssistantQuestionsError('');
    try {
      await api.deleteAdminAssistantQuestion(questionId);
      setAssistantQuestions((current) => current.filter((question) => question.id !== questionId));
    } catch (error) {
      setAssistantQuestionsError(error.message || 'Unable to delete this question.');
    } finally {
      setAssistantQuestionDeletingId('');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/admin/login');
  };

  const getLogSummary = (log) => {
    if (!log?.details) return 'No details';

    try {
      const parsed = JSON.parse(log.details);
      return parsed.source || parsed.reset_by || parsed.action || 'No details';
    } catch {
      return log.details;
    }
  };

  const normalizeYearInput = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    const match = raw.match(/\d{4}/);
    return match ? match[0] : raw.replace(/[^\d]/g, '');
  };

  const handlePaperChange = (e) => {
    const { name, value } = e.target;
    setPaperForm((prev) => ({ ...prev, [name]: value }));
  };

  const handlePaperSubmit = async (saveAndContinue = false) => {
    setPaperSaving(true);
    setFormMessage({ type: '', text: '' });

    try {
      const payload = {
        paper_id: paperForm.paper_id.trim(),
        paper_name: paperForm.paper_name.trim(),
        course_name: paperForm.course_name.trim(),
        semester: paperForm.semester.trim(),
        year: normalizeYearInput(paperForm.year),
        google_drive_link: paperForm.google_drive_link.trim(),
      };

      if (!payload.paper_id || !payload.paper_name || !payload.course_name || !payload.semester || !payload.year || !payload.google_drive_link) {
        throw new Error('Please fill all paper fields before saving.');
      }

      const response = await api.createPaper(payload);
      if (response.paper) {
        setPapers((prev) => [response.paper, ...prev]);
      }
      const notificationStatus = `In-app notifications created: ${response.notificationsCreated || 0}. Email accepted for ${response.emailsSent || 0} of ${(response.emailsSent || 0) + (response.emailsFailed || 0)} users.${response.notificationWarning ? ` ${response.notificationWarning}` : ''}`;
      const notificationStatusType = response.notificationWarning ? 'error' : 'success';

      if (saveAndContinue) {
        setPaperForm(initialPaperForm);
        setFormMessage({
          type: notificationStatusType,
          text: `Paper saved. You can add another paper. ${notificationStatus}`,
        });
      } else {
        setPaperForm(initialPaperForm);
        setActiveTab('papers');
        setFormMessage({
          type: notificationStatusType,
          text: `Paper saved successfully. ${notificationStatus}`,
        });
      }
    } catch (error) {
      setFormMessage({ type: 'error', text: error.message || 'Unable to save paper.' });
    } finally {
      setPaperSaving(false);
    }
  };

  const handleCancelPaper = () => {
    setPaperForm(initialPaperForm);
    setFormMessage({ type: '', text: '' });
    setActiveTab('papers');
  };

  const handlePasswordReset = async (targetUser) => {
    const newPassword = window.prompt(`Enter new password for ${targetUser.email}:`, '');
    if (!newPassword || newPassword.trim().length < 6) {
      if (newPassword !== null) {
        window.alert('Password must be at least 6 characters long.');
      }
      return;
    }

    try {
      await api.resetUserPassword(targetUser.id, newPassword.trim());
      setFormMessage({ type: 'success', text: `Password reset for ${targetUser.email} was successful.` });
      setActiveTab('users');
    } catch (error) {
      setFormMessage({ type: 'error', text: error.message || 'Password reset failed.' });
    }
  };

  const handleContactReply = async (event, contact) => {
    event.preventDefault();
    const response = String(replyDrafts[contact.id] || '').trim();
    if (!response) {
      setFormMessage({ type: 'error', text: 'Write a reply before sending.' });
      return;
    }

    setReplySendingId(contact.id);
    setFormMessage({ type: '', text: '' });
    try {
      const result = await api.replyToContact(contact.id, response);
      setContacts((currentContacts) => currentContacts.filter((currentContact) => (
        currentContact.id !== contact.id
      )));
      setReplyDrafts((currentDrafts) => ({ ...currentDrafts, [contact.id]: '' }));
      const notificationStatus = result.notificationCreated
        ? ' An in-app notification was also added.'
        : result.notificationWarning || ' No registered account matched that email, so no in-app notification was added.';
      setFormMessage({
        type: result.notificationWarning ? 'error' : 'success',
        text: `Reply emailed to ${contact.email}.${notificationStatus}`,
      });
    } catch (error) {
      setFormMessage({ type: 'error', text: error.message || 'Unable to send reply.' });
    } finally {
      setReplySendingId('');
    }
  };

  const notificationRecipients = users.filter((recipient) => (
    recipient.role !== 'admin' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email || '')
  ));

  const handleSendAdminNotification = async (event) => {
    event.preventDefault();
    const recipientIds = notificationMode === 'single'
      ? [singleNotificationRecipientId].filter(Boolean)
      : selectedNotificationRecipientIds;

    if (!recipientIds.length) {
      setFormMessage({ type: 'error', text: 'Select at least one user to receive this notification.' });
      return;
    }
    if (recipientIds.length > 500) {
      setFormMessage({ type: 'error', text: 'A single email can include up to 500 users. Select a smaller group.' });
      return;
    }
    if (!notificationTitle.trim() || !notificationMessage.trim()) {
      setFormMessage({ type: 'error', text: 'Enter both a notification title and message.' });
      return;
    }

    setNotificationSending(true);
    setFormMessage({ type: '', text: '' });
    try {
      const result = await api.sendAdminNotification({
        recipientIds,
        title: notificationTitle.trim(),
        message: notificationMessage.trim(),
      });
      const emailStatus = result.emailsFailed
        ? ` Email sent to ${result.emailsSent} of ${result.notificationsCreated} users.`
        : ` Email sent to all ${result.emailsSent} users.`;
      setFormMessage({
        type: result.emailsFailed || result.warning ? 'error' : 'success',
        text: `In-app notification added for ${result.notificationsCreated} users.${emailStatus}${result.warning ? ` ${result.warning}` : ''}`,
      });
      setNotificationTitle('');
      setNotificationMessage('');
    } catch (error) {
      setFormMessage({ type: 'error', text: error.message || 'Unable to send notifications.' });
    } finally {
      setNotificationSending(false);
    }
  };

  const handleToggleNotificationRecipient = (recipientId, checked) => {
    if (checked && selectedNotificationRecipientIds.length >= 500) {
      setFormMessage({ type: 'error', text: 'A single email can include up to 500 users.' });
      return;
    }

    setSelectedNotificationRecipientIds((currentIds) => (
      checked ? [...currentIds, recipientId] : currentIds.filter((id) => id !== recipientId)
    ));
  };

  if (loading || loadingData) {
    return (
      <div className="admin-loading">
        <div className="spinner"></div>
        <p>Loading admin dashboard...</p>
      </div>
    );
  }

  return (
    <div className="admin-dashboard">
      <div className="admin-sidebar">
        <div className="admin-sidebar-header">
          <i className="fas fa-shield-alt"></i>
          <h2>Admin Panel</h2>
        </div>
        <nav className="admin-nav">
          <button className={activeTab === 'dashboard' ? 'active' : ''} onClick={() => setActiveTab('dashboard')}>
            <i className="fas fa-chart-pie"></i> Dashboard
          </button>
          <button className={activeTab === 'users' ? 'active' : ''} onClick={() => setActiveTab('users')}>
            <i className="fas fa-users"></i> Users
          </button>
          <button className={activeTab === 'papers' ? 'active' : ''} onClick={() => setActiveTab('papers')}>
            <i className="fas fa-file-pdf"></i> Papers
          </button>
          <button className={activeTab === 'queries' ? 'active' : ''} onClick={() => setActiveTab('queries')}>
            <i className="fas fa-inbox"></i> Queries
          </button>
          <button className={activeTab === 'assistant-questions' ? 'active' : ''} onClick={() => setActiveTab('assistant-questions')}>
            <i className="fas fa-robot"></i> Assistant Inbox
          </button>
          <button className={activeTab === 'notifications' ? 'active' : ''} onClick={() => setActiveTab('notifications')}>
            <i className="fas fa-bell"></i> Notifications
          </button>
          <button className={activeTab === 'logs' ? 'active' : ''} onClick={() => setActiveTab('logs')}>
            <i className="fas fa-history"></i> User Logs
          </button>
        </nav>
        <div className="admin-sidebar-footer">
          <button onClick={handleLogout} className="logout-btn">
            <i className="fas fa-sign-out-alt"></i> Logout
          </button>
        </div>
      </div>

      <div className="admin-main">
        <div className="admin-topbar">
          <h1>{activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}</h1>
          <div className="admin-user-info">
            <i className="fas fa-user-circle"></i>
            <span>{user?.email}</span>
          </div>
        </div>

        <div className="admin-content">
          {usersError && (
            <div className="alert alert-error" role="alert">
              {usersError}{' '}
              <button type="button" onClick={fetchData}>Retry</button>
            </div>
          )}

          {formMessage.text && (
            <div className={`alert ${formMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}>
              {formMessage.text}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <>
              <div className="admin-stats-grid">
                <div className="admin-stat-card">
                  <div className="admin-stat-icon users"><i className="fas fa-users"></i></div>
                  <div className="admin-stat-info"><h3>{stats.totalUsers}</h3><p>Total Users</p></div>
                </div>
                <div className="admin-stat-card">
                  <div className="admin-stat-icon active"><i className="fas fa-user-check"></i></div>
                  <div className="admin-stat-info"><h3>{stats.totalLoggedIn}</h3><p>Logged In</p></div>
                </div>
                <div className="admin-stat-card">
                  <div className="admin-stat-icon downloads"><i className="fas fa-user-slash"></i></div>
                  <div className="admin-stat-info"><h3>{stats.totalNotLoggedIn}</h3><p>Not Logged In</p></div>
                </div>
                <div className="admin-stat-card">
                  <div className="admin-stat-icon papers"><i className="fas fa-file-pdf"></i></div>
                  <div className="admin-stat-info"><h3>{stats.totalPapers}</h3><p>Total Papers</p></div>
                </div>
              </div>

              <div className="admin-section">
                <h2>Recent Downloads</h2>
                <div className="admin-table-wrapper">
                  <table className="admin-table">
                    <thead><tr><th>User</th><th>Paper</th><th>Date</th></tr></thead>
                    <tbody>
                      {stats.recentDownloads.length > 0 ? stats.recentDownloads.map((d, i) => (
                        <tr key={i}>
                          <td>{d.user_email || 'Unknown'}</td>
                          <td>{d.paper_name}</td>
                          <td>{new Date(d.created_at).toLocaleDateString()}</td>
                        </tr>
                      )) : <tr><td colSpan="3" className="text-center">No recent downloads</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'users' && (
            <div className="admin-section">
              <h2>All Users ({users.length})</h2>
              <div className="admin-table-wrapper">
                <table className="admin-table">
                  <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last Login</th><th>Joined</th><th>Action</th></tr></thead>
                  <tbody>
                    {users.length > 0 ? users.map((u) => (
                      <tr key={u.id}>
                        <td>{u.name || 'N/A'}</td>
                        <td>{u.email}</td>
                        <td><span className={`badge-role ${u.role || 'user'}`}>{u.role || 'user'}</span></td>
                        <td>
                          {u.last_login_at ? (
                            <span className={`badge-status ${new Date(u.last_login_at).getTime() ? 'active' : 'inactive'}`}>
                              {new Date(u.last_login_at).toLocaleString()}
                            </span>
                          ) : (
                            <span className="badge-status inactive">Never</span>
                          )}
                        </td>
                        <td>{u.created_at ? new Date(u.created_at).toLocaleDateString() : 'N/A'}</td>
                        <td>
                          <button className="admin-action-btn" onClick={() => handlePasswordReset(u)}>
                            Reset Password
                          </button>
                        </td>
                      </tr>
                    )) : <tr><td colSpan="6" className="text-center">No users found</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'papers' && (
            <div className="admin-section admin-paper-layout">
              <div className="admin-paper-form-panel">
                <h2>Add New Paper</h2>
                <div className="admin-form-grid">
                  <label>
                    Paper ID
                    <input name="paper_id" value={paperForm.paper_id} onChange={handlePaperChange} placeholder="P-101" />
                  </label>
                  <label>
                    Paper Name
                    <input name="paper_name" value={paperForm.paper_name} onChange={handlePaperChange} placeholder="Database Management" />
                  </label>
                  <label>
                    Course Name
                    <select name="course_name" value={paperForm.course_name} onChange={handlePaperChange}>
                      <option value="">Select university course</option>
                      {adminCourseOptions.map((course) => (
                        <option key={course.value} value={course.value}>{course.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Semester
                    <select name="semester" value={paperForm.semester} onChange={handlePaperChange}>
                      <option value="">Select semester</option>
                      {semesterOptions.map((semester) => (
                        <option key={semester} value={semester}>{semester} Semester</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Paper Year
                    <input name="year" value={paperForm.year} onChange={handlePaperChange} placeholder="2025" inputMode="numeric" maxLength="4" />
                  </label>
                  <label className="full-width">
                    Google Drive Link
                    <input name="google_drive_link" value={paperForm.google_drive_link} onChange={handlePaperChange} placeholder="https://drive.google.com/..." />
                  </label>
                </div>

                <div className="admin-form-actions">
                  <button className="admin-primary-btn" onClick={() => handlePaperSubmit(false)} disabled={paperSaving}>
                    {paperSaving ? 'Saving...' : 'Save'}
                  </button>
                  <button className="admin-secondary-btn" onClick={() => handlePaperSubmit(true)} disabled={paperSaving}>
                    Save & Continue
                  </button>
                  <button className="admin-cancel-btn" onClick={handleCancelPaper} disabled={paperSaving}>
                    Cancel
                  </button>
                </div>
              </div>

              <div className="admin-paper-list-panel">
                <h2>All Papers ({papers.length})</h2>
                <div className="admin-table-wrapper">
                  <table className="admin-table">
                    <thead><tr><th>Paper ID</th><th>Name</th><th>Course</th><th>Semester</th><th>Year</th></tr></thead>
                    <tbody>
                      {papers.length > 0 ? papers.map((p) => (
                        <tr key={p.id || p.paper_id}>
                          <td>{p.paper_id}</td>
                          <td>{p.paper_name}</td>
                          <td>{p.course_name || p.course}</td>
                          <td>{p.semester}</td>
                          <td>{p.year || 'N/A'}</td>
                        </tr>
                      )) : <tr><td colSpan="5" className="text-center">No papers found</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'queries' && (
            <section className="admin-section admin-query-section">
              <div className="admin-query-toolbar">
                <div>
                  <h2>Contact Queries ({contacts.length})</h2>
                  <p>Read student messages and send a reply by email.</p>
                </div>
                <button type="button" className="admin-secondary-btn" onClick={fetchContacts} disabled={contactsLoading}>
                  <i className={`fas ${contactsLoading ? 'fa-spinner fa-spin' : 'fa-sync-alt'}`}></i>
                  {contactsLoading ? 'Loading...' : 'Refresh'}
                </button>
              </div>

              {contactsError && (
                <div className="alert alert-error" role="alert">
                  {contactsError}{' '}
                  <button type="button" onClick={fetchContacts} disabled={contactsLoading}>Retry</button>
                </div>
              )}

              {contactsLoading ? (
                <div className="admin-loading">
                  <div className="spinner"></div>
                  <p>Loading contact queries...</p>
                </div>
              ) : contacts.length > 0 ? (
                <div className="admin-query-list">
                  {contacts.map((contact) => (
                    <article className="admin-query-card" key={contact.id}>
                      <div className="admin-query-heading">
                        <div>
                          <h3>{contact.name}</h3>
                          <a href={`mailto:${contact.email}`}>{contact.email}</a>
                        </div>
                        <span className={`badge-status ${contact.status === 'responded' ? 'active' : 'inactive'}`}>
                          {contact.status === 'responded' ? 'Responded' : 'New'}
                        </span>
                      </div>

                      <div className="admin-query-meta">
                        <span>{contact.university}</span>
                        {contact.course && <span>{contact.course}</span>}
                        <time dateTime={contact.created_at}>
                          {contact.created_at ? new Date(contact.created_at).toLocaleString() : 'Date unavailable'}
                        </time>
                      </div>

                      <p className="admin-query-message">{contact.message}</p>

                      {contact.response && (
                        <div className="admin-query-sent-response">
                          <strong>Last emailed response</strong>
                          <p>{contact.response}</p>
                          {contact.responded_at && (
                            <time dateTime={contact.responded_at}>
                              Sent {new Date(contact.responded_at).toLocaleString()}
                            </time>
                          )}
                        </div>
                      )}

                      <form className="admin-query-reply" onSubmit={(event) => handleContactReply(event, contact)}>
                        <label htmlFor={`contact-reply-${contact.id}`}>
                          {contact.response ? 'Send another reply' : 'Write a reply'}
                        </label>
                        <textarea
                          id={`contact-reply-${contact.id}`}
                          value={replyDrafts[contact.id] || ''}
                          onChange={(event) => setReplyDrafts((currentDrafts) => ({
                            ...currentDrafts,
                            [contact.id]: event.target.value,
                          }))}
                          placeholder="Type your response to the student..."
                          rows={4}
                          maxLength={5000}
                          required
                          disabled={replySendingId === contact.id}
                        />
                        <button type="submit" className="admin-primary-btn" disabled={replySendingId === contact.id}>
                          {replySendingId === contact.id ? (
                            <><i className="fas fa-spinner fa-spin"></i> Sending...</>
                          ) : (
                            <><i className="fas fa-paper-plane"></i> Send email reply</>
                          )}
                        </button>
                      </form>
                    </article>
                  ))}
                </div>
              ) : !contactsError ? (
                <div className="empty-state">
                  <i className="fas fa-inbox"></i>
                  <p>No contact queries yet.</p>
                </div>
              ) : null}
            </section>
          )}

          {activeTab === 'assistant-questions' && (
            <section className="admin-section admin-query-section">
              <div className="admin-query-toolbar">
                <div>
                  <h2>Exam Saarthi Paper Assistant submissions ({assistantQuestions.length})</h2>
                  <p>Questions and uploaded files are automatically deleted after 3 days.</p>
                </div>
                <button type="button" className="admin-secondary-btn" onClick={fetchAssistantQuestions} disabled={assistantQuestionsLoading}>
                  <i className={`fas ${assistantQuestionsLoading ? 'fa-spinner fa-spin' : 'fa-sync-alt'}`}></i>
                  {assistantQuestionsLoading ? 'Loading...' : 'Refresh'}
                </button>
              </div>

              {assistantQuestionsError && (
                <div className="alert alert-error" role="alert">
                  {assistantQuestionsError}{' '}
                  <button type="button" onClick={fetchAssistantQuestions} disabled={assistantQuestionsLoading}>Retry</button>
                </div>
              )}

              {assistantQuestionsLoading ? (
                <div className="admin-loading">
                  <div className="spinner"></div>
                  <p>Loading assistant submissions...</p>
                </div>
              ) : assistantQuestions.length > 0 ? (
                <div className="admin-query-list">
                  {assistantQuestions.map((question) => (
                    <article className="admin-query-card" key={question.id}>
                      <div className="admin-query-heading">
                        <div>
                          <h3>{question.attachment_name || 'Student question'}</h3>
                          <span>{question.intent.replace(/_/g, ' ')}</span>
                        </div>
                        <button
                          type="button"
                          className="admin-secondary-btn"
                          onClick={() => handleDeleteAssistantQuestion(question.id)}
                          disabled={assistantQuestionDeletingId === question.id}
                        >
                          {assistantQuestionDeletingId === question.id ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>

                      <div className="admin-query-meta">
                        <time dateTime={question.created_at}>
                          Received {question.created_at ? new Date(question.created_at).toLocaleString() : 'date unavailable'}
                        </time>
                        <time dateTime={question.expires_at}>
                          Expires {question.expires_at ? new Date(question.expires_at).toLocaleString() : 'in 3 days'}
                        </time>
                      </div>

                      {question.question_text && <p className="admin-query-message">{question.question_text}</p>}
                      {question.attachment_url && (
                        <p className="admin-query-message">
                          <a href={question.attachment_url} target="_blank" rel="noreferrer">
                            Open uploaded question paper
                          </a>
                        </p>
                      )}
                      <div className="admin-query-sent-response">
                        <strong>Assistant response</strong>
                        <p>{question.assistant_reply}</p>
                      </div>
                    </article>
                  ))}
                </div>
              ) : !assistantQuestionsError ? (
                <div className="empty-state">
                  <i className="fas fa-inbox"></i>
                  <p>No Paper Assistant submissions in the last 3 days.</p>
                </div>
              ) : null}
            </section>
          )}

          {activeTab === 'notifications' && (
            <section className="admin-section admin-notification-section">
              <div className="admin-query-toolbar">
                <div>
                  <h2>Send a notification</h2>
                  <p>The message appears in recipients’ notification bell and is emailed to them.</p>
                </div>
              </div>

              {usersError ? (
                <div className="alert alert-error" role="alert">
                  Load the user list before sending a notification.
                </div>
              ) : notificationRecipients.length === 0 ? (
                <div className="empty-state">
                  <i className="fas fa-users"></i>
                  <p>No registered users with valid email addresses were found.</p>
                </div>
              ) : (
                <form className="admin-notification-form" onSubmit={handleSendAdminNotification}>
                  <div className="admin-notification-modes" role="radiogroup" aria-label="Recipient type">
                    <label>
                      <input
                        type="radio"
                        name="notificationMode"
                        value="single"
                        checked={notificationMode === 'single'}
                        onChange={() => setNotificationMode('single')}
                      />
                      One user
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="notificationMode"
                        value="multiple"
                        checked={notificationMode === 'multiple'}
                        onChange={() => setNotificationMode('multiple')}
                      />
                      Multiple users
                    </label>
                  </div>

                  {notificationMode === 'single' ? (
                    <label className="admin-notification-field">
                      Recipient
                      <select
                        value={singleNotificationRecipientId}
                        onChange={(event) => setSingleNotificationRecipientId(event.target.value)}
                        required
                      >
                        <option value="">Select a user</option>
                        {notificationRecipients.map((recipient) => (
                          <option key={recipient.id} value={recipient.id}>
                            {recipient.name || recipient.email} ({recipient.email})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <div className="admin-notification-recipient-picker">
                      <div className="admin-notification-recipient-heading">
                        <label>
                          <input
                            type="checkbox"
                            checked={notificationRecipients.length > 0 && selectedNotificationRecipientIds.length === notificationRecipients.length}
                            onChange={(event) => {
                              if (event.target.checked && notificationRecipients.length > 500) {
                                setFormMessage({ type: 'error', text: 'There are more than 500 users. Select up to 500 recipients per email.' });
                                return;
                              }
                              setSelectedNotificationRecipientIds(
                                event.target.checked ? notificationRecipients.map((recipient) => recipient.id) : []
                              );
                            }}
                          />
                          Select all ({notificationRecipients.length})
                        </label>
                        <span>{selectedNotificationRecipientIds.length} selected · max 500 per email</span>
                      </div>
                      <div className="admin-notification-recipient-list">
                        {notificationRecipients.map((recipient) => (
                          <label key={recipient.id} className="admin-notification-recipient">
                            <input
                              type="checkbox"
                              checked={selectedNotificationRecipientIds.includes(recipient.id)}
                              onChange={(event) => handleToggleNotificationRecipient(recipient.id, event.target.checked)}
                            />
                            <span>{recipient.name || recipient.email}</span>
                            <small>{recipient.email}</small>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="admin-notification-field">
                    Title
                    <input
                      type="text"
                      value={notificationTitle}
                      onChange={(event) => setNotificationTitle(event.target.value)}
                      maxLength={120}
                      placeholder="Important update"
                      required
                    />
                  </label>
                  <label className="admin-notification-field">
                    Message
                    <textarea
                      value={notificationMessage}
                      onChange={(event) => setNotificationMessage(event.target.value)}
                      maxLength={5000}
                      rows={5}
                      placeholder="Write the message to send to selected users..."
                      required
                    />
                  </label>
                  <p className="admin-notification-limit">Messages are delivered to up to 500 users per send. Recipients' email addresses are kept private.</p>
                  <button type="submit" className="admin-primary-btn" disabled={notificationSending}>
                    {notificationSending ? (
                      <><i className="fas fa-spinner fa-spin"></i> Sending...</>
                    ) : (
                      <><i className="fas fa-paper-plane"></i> Send notification and email</>
                    )}
                  </button>
                </form>
              )}
            </section>
          )}

          {activeTab === 'logs' && (
            <div className="admin-section">
              <h2>User Activity Logs</h2>
              <div className="admin-table-wrapper">
                <table className="admin-table">
                  <thead><tr><th>User</th><th>Email</th><th>IP Address</th><th>Action</th><th>Details</th><th>Time</th></tr></thead>
                  <tbody>
                    {logs.length > 0 ? logs.map((log) => (
                      <tr key={log.id || `${log.user_id}-${log.created_at}`}>
                        <td>{log.name || 'Unknown'}</td>
                        <td>{log.user_email || 'N/A'}</td>
                        <td>{log.ip_address || 'N/A'}</td>
                        <td><span className="badge-role admin">{log.action || 'activity'}</span></td>
                        <td>{getLogSummary(log)}</td>
                        <td>{log.created_at ? new Date(log.created_at).toLocaleString() : 'N/A'}</td>
                      </tr>
                    )) : <tr><td colSpan="6" className="text-center">No logs found</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;