import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../utils/api';
import './AIStudyAssistant.css';

const starterPrompts = [
  'IGU BTech',
  'IGU BCA semester 1 paper',
  'How do I download a paper?',
  'Can you solve this question paper?',
];

const acceptedFileTypes = ['application/pdf', 'image/jpeg', 'image/png'];
const maxFileSize = 5 * 1024 * 1024;

function AIStudyAssistant() {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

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
    if ((!question && !file) || !consent || sending) return;

    const userMessage = {
      role: 'user',
      content: question || 'I uploaded a question paper.',
      attachmentName: file?.name || '',
    };
    setMessages((current) => [...current, userMessage].slice(-30));
    setSending(true);
    setError('');

    try {
      const response = await api.askPaperAssistant({ question, file, consent });
      setMessages((current) => [...current, {
        role: 'assistant',
        content: response.reply,
        links: response.links || [],
      }]);
      setDraft('');
      setSelectedFile(null);
      setConsent(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (requestError) {
      setMessages((current) => current.slice(0, -1));
      setError(requestError.message || 'The Exam Saarthi Paper Assistant could not save your question.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="study-assistant-page">
      <section className="study-assistant-intro">
        <p className="study-assistant-eyebrow">Exam Saarthi student tools</p>
        <h1>Exam Saarthi AI Assistant</h1>
        <p>
          Type a course like IGU BTech to get its direct Exam Saarthi link. You can also
          ask how to find a paper or upload a question paper.
        </p>
        <p className="study-assistant-related">
          Browse papers: <Link to="/university">all universities</Link>, <Link to="/igu">IGU</Link>, or <Link to="/du">Delhi University</Link>.
        </p>
      </section>

      <section className="study-assistant-chat" aria-label="Exam Saarthi AI Assistant chat">
        <div className="study-assistant-transcript" aria-live="polite">
          {messages.length === 0 ? (
            <div className="study-assistant-welcome">
              <span className="study-assistant-avatar" aria-hidden="true">
                <i className="fas fa-comment-dots"></i>
              </span>
              <div>
                <h2>Ask Exam Saarthi</h2>
                <p>Get a course link, paper-finding help, or submit a question paper.</p>
              </div>
            </div>
          ) : (
            messages.map((message, index) => (
              <article className={`study-assistant-message ${message.role}`} key={`${message.role}-${index}`}>
                <strong>{message.role === 'assistant' ? 'Exam Saarthi AI Assistant' : 'You'}</strong>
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
            ))
          )}
          {sending && <p className="study-assistant-thinking" role="status">Saving your question…</p>}
          <div ref={transcriptEndRef} />
        </div>

        {error && <p className="study-assistant-error" role="alert">{error}</p>}

        {messages.length === 0 && (
          <div className="study-assistant-prompts" aria-label="Example requests">
            {starterPrompts.map((prompt) => (
              <button type="button" key={prompt} onClick={() => setDraft(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form className="study-assistant-form" onSubmit={submitQuestion}>
          <label className="sr-only" htmlFor="study-question">Your question for Exam Saarthi</label>
          <textarea
            id="study-question"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Type a course or ask about finding a paper…"
            maxLength={8000}
            rows={3}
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

          <label className="study-assistant-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>
              I agree that Exam Saarthi can save my question and uploaded file for admin review.
              They will be automatically deleted after 3 days. I will not include personal information.
            </span>
          </label>

          <div className="study-assistant-submit-row">
            <button type="submit" disabled={sending || (!draft.trim() && !selectedFile) || !consent}>
              {sending ? 'Saving…' : 'Ask'}
              {!sending && <i className="fas fa-arrow-right" aria-hidden="true"></i>}
            </button>
          </div>
        </form>

        <p className="study-assistant-disclaimer">
          Paper solutions are not available yet. Common course links and paper-help responses are handled by Exam Saarthi directly; no Gemini key is needed for them.
        </p>
      </section>
    </div>
  );
}

export default AIStudyAssistant;
