import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../utils/api';
import './AIStudyAssistant.css';

const starterPrompts = [
  'Help me find an IGU BCA semester 1 paper',
  'How do I search by course and semester?',
  'How do I download a paper from Exam Saarthi?',
];

const renderAssistantMessage = (content) => {
  const knownPaths = new Set(['/university', '/igu', '/du', '/login']);
  return content.split(/(\/university\b|\/igu\b|\/du\b|\/login\b)/g).map((part, index) => (
    knownPaths.has(part)
      ? <Link key={`${part}-${index}`} to={part}>{part}</Link>
      : part
  ));
};

function AIStudyAssistant() {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const submitQuestion = async (event) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || sending) return;

    const nextMessages = [...messages, { role: 'user', content: question }].slice(-11);
    setMessages(nextMessages);
    setSending(true);
    setError('');

    try {
      const response = await api.studyAssistant(nextMessages);
      setMessages((current) => [...current, { role: 'assistant', content: response.reply }]);
      setDraft('');
    } catch (requestError) {
      setMessages((current) => current.slice(0, -1));
      setError(requestError.message || 'The Exam Saarthi Paper Assistant could not respond. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="study-assistant-page">
      <section className="study-assistant-intro">
        <p className="study-assistant-eyebrow">Exam Saarthi student tools</p>
        <h1>Exam Saarthi Paper Assistant</h1>
        <p>
          Get help finding and accessing question papers available on Exam Saarthi.
          Share your university, course, semester and year so we can guide you to the right section.
        </p>
        <p className="study-assistant-related">
          Browse papers: <Link to="/university">all universities</Link>, <Link to="/igu">IGU</Link>, or <Link to="/du">Delhi University</Link>.
          Building your career profile? <Link to="/resume-builder">Create a student resume</Link>.
        </p>
      </section>

      <section className="study-assistant-chat" aria-label="Exam Saarthi paper assistant chat">
        <div className="study-assistant-transcript" aria-live="polite">
          {messages.length === 0 ? (
            <div className="study-assistant-welcome">
              <span className="study-assistant-avatar" aria-hidden="true">
                <i className="fas fa-lightbulb"></i>
              </span>
              <div>
                <h2>Which question paper are you looking for?</h2>
                <p>Tell us the university, course, semester and year, or ask how to use Exam Saarthi.</p>
              </div>
            </div>
          ) : (
            messages.map((message, index) => (
              <article className={`study-assistant-message ${message.role}`} key={`${message.role}-${index}`}>
                <strong>{message.role === 'assistant' ? 'Exam Saarthi Paper Assistant' : 'You'}</strong>
                <p>{message.role === 'assistant' ? renderAssistantMessage(message.content) : message.content}</p>
              </article>
            ))
          )}
          {sending && <p className="study-assistant-thinking" role="status">Thinking through your question…</p>}
          <div ref={transcriptEndRef} />
        </div>

        {error && <p className="study-assistant-error" role="alert">{error}</p>}

        {messages.length === 0 && (
          <div className="study-assistant-prompts" aria-label="Example questions">
            {starterPrompts.map((prompt) => (
              <button type="button" key={prompt} onClick={() => setDraft(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form className="study-assistant-form" onSubmit={submitQuestion}>
          <label className="sr-only" htmlFor="study-question">Your Exam Saarthi paper question</label>
          <textarea
            id="study-question"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask about finding or downloading an Exam Saarthi paper…"
            maxLength={1000}
            rows={3}
            required
          />
          <div className="study-assistant-form-footer">
            <span>{draft.length}/1000</span>
            <button type="submit" disabled={sending || !draft.trim()}>
              {sending ? 'Sending…' : 'Ask Exam Saarthi'}
              {!sending && <i className="fas fa-arrow-right" aria-hidden="true"></i>}
            </button>
          </div>
        </form>

        <p className="study-assistant-disclaimer">
          This assistant only helps with Exam Saarthi. It cannot check the live paper catalogue,
          so confirm paper availability on the linked Exam Saarthi pages. Don’t include personal information.
        </p>
      </section>
    </main>
  );
}

export default AIStudyAssistant;
