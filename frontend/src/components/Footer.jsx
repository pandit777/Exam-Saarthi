import React from 'react';
import { Link } from 'react-router-dom';

function Footer() {
  return (
    <footer>
      <p><i className="fas fa-graduation-cap"></i> Exam Saarthi — Previous Year Papers Repository | Free for all students</p>
      <nav className="footer-links" aria-label="Student tools">
        <Link to="/resume-builder">Free Resume Builder for Students</Link>
        <Link to="/ai-study-assistant">Exam Saarthi Paper Assistant</Link>
      </nav>
    </footer>
  );
}

export default Footer;
