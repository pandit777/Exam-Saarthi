import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../utils/api';
import './AIStudyAssistant.css';

const acceptedFileTypes = ['application/pdf', 'image/jpeg', 'image/png'];
const maxFileSize = 5 * 1024 * 1024;

function AIStudyAssistant({ onClose }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);
  const questionInputRef = useRef(null);
  const panelRef = useRef(null);
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    questionInputRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;

      const focusable = panelRef.current?.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]'
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [onClose]);

  const handleFileSelection = (event) => {
    const file = event.target.files?.[0] || null;
    if (!file) return;

    if (!acceptedFileTypes.includes(file.type)) {
      setError('Upload a PDF, JPG or PNG question paper.');
      event.target.value = '';
      return;
    }
    if (file.size > maxFileSize) {
      setError('Question paper files must be 5 MB or smaller.');
      event.target.value = '';
      return;
    }

    setSelectedFile(file);
    setError('');
  };

  const submitQuestion = async (event) => {
    event.preventDefault();
    const question = draft.trim();
    const file = selectedFile;
    if ((!question && !file) || sending) return;

    const userMessage = {
      role: 'user',
      content: question || 'I uploaded a question paper.',
      attachmentName: file?.name || '',
    };
    setMessages((current) => [...current, userMessage].slice(-30));
    setSending(true);
    setError('');

    try {
      const response = await api.askPaperAssistant({ question, file });
      setMessages((current) => [...current, {
        role: 'assistant',
        content: response.reply,
        links: response.links || [],
      }]);
      setDraft('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (requestError) {
      setMessages((current) => current.slice(0, -1));
      setError(requestError.message || 'The Exam Saarthi Paper Assistant could not save your question.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="assistant-backdrop"
        aria-label="Close Exam Saarthi Assistant"
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        className="assistant-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assistant-panel-title"
      >
        <header className="assistant-panel-header">
          <span className="assistant-brand-mark" aria-hidden="true">
            <i className="fas fa-wand-magic-sparkles"></i>
          </span>
          <div className="assistant-brand-copy">
            <h2 id="assistant-panel-title">Exam Saarthi Assistant</h2>
            <span><i aria-hidden="true"></i> Ready to help</span>
          </div>
          <button type="button" className="assistant-close" onClick={onClose} aria-label="Close assistant">
            <i className="fas fa-times" aria-hidden="true"></i>
          </button>
        </header>

        <div className="study-assistant-transcript" aria-live="polite">
          {messages.map((message, index) => (
            <article
              className={`study-assistant-message ${message.role}`}
              key={`${message.role}-${index}`}
              aria-label={message.role === 'user' ? 'Your message' : 'Exam Saarthi response'}
            >
              <p>{message.content}</p>
              {message.attachmentName && <small>Attached: {message.attachmentName}</small>}
              {message.links?.length > 0 && (
                <div className="study-assistant-links">
                  {message.links.map((link) => (
                    <Link key={`${link.path}-${link.label}`} to={link.path}>
                      {link.label}
                    </Link>
                  ))}
                </div>
              )}
            </article>
          ))}
          {sending && <p className="study-assistant-thinking" role="status">Saving your question…</p>}
          <div ref={transcriptEndRef} />
        </div>

        {error && <p className="study-assistant-error" role="alert">{error}</p>}

        <form className="study-assistant-form" onSubmit={submitQuestion}>
          <label className="sr-only" htmlFor="study-question">Message Exam Saarthi Assistant</label>
          <textarea
            ref={questionInputRef}
            id="study-question"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Message Exam Saarthi Assistant…"
            maxLength={8000}
            rows={2}
          />
          <div className="study-assistant-form-footer">
            <span>{draft.length}/8000</span>
            <label className="study-assistant-upload">
              <i className="fas fa-paperclip" aria-hidden="true"></i>
              Add PDF or image
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={handleFileSelection}
              />
            </label>
          </div>

          {selectedFile && (
            <div className="study-assistant-selected-file">
              <span>{selectedFile.name}</span>
              <button
                type="button"
                aria-label="Remove attached question paper"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                Remove
              </button>
            </div>
          )}

          <p className="study-assistant-save-notice">
            When you send, your message and file are saved for admin review and deleted after 3 days.
            Do not include personal information.
          </p>

          <div className="study-assistant-submit-row">
            <button type="submit" disabled={sending || (!draft.trim() && !selectedFile)}>
              {sending ? 'Sending…' : <i className="fas fa-paper-plane" aria-hidden="true" />}
              <span className="sr-only">{sending ? 'Sending message' : 'Send message'}</span>
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}

export default AIStudyAssistant;
