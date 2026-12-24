import { randomUUID } from 'node:crypto';
import express from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { supabaseAdmin } from '../utils/supabase.js';
import { getManualAnswer } from '../utils/assistantResponses.js';

const router = express.Router();
const uploadBucket = 'exam-saarthi-assistant-uploads';
const maxUploadBytes = 5 * 1024 * 1024;
const allowedTypes = new Map([
  ['application/pdf', { extension: 'pdf', label: 'PDF' }],
  ['image/jpeg', { extension: 'jpg', label: 'JPEG image' }],
  ['image/png', { extension: 'png', label: 'PNG image' }],
]);

const questionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please try again later.',
  },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      return callback(new Error('Upload a PDF, JPG or PNG question paper.'));
    }
    return callback(null, true);
  },
});

const parseUpload = (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ success: false, message: 'Files must be 5 MB or smaller.' });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ success: false, message: 'Upload one PDF, JPG or PNG file at a time.' });
    }
    return res.status(400).json({ success: false, message: error.message });
  });
};

const isValidUploadedFile = (file) => {
  if (file.mimetype === 'application/pdf') {
    return file.buffer.subarray(0, 5).toString() === '%PDF-';
  }
  if (file.mimetype === 'image/png') {
    return file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (file.mimetype === 'image/jpeg') {
    return file.buffer.length >= 3
      && file.buffer[0] === 0xff
      && file.buffer[1] === 0xd8
      && file.buffer[2] === 0xff;
  }
  return false;
};

const getMigrationMessage = () =>
  'Paper Assistant storage is not configured. Run backend/supabase/assistant_questions.sql in the Supabase SQL Editor.';

router.post('/ask', questionLimiter, parseUpload, async (req, res) => {
  const question = String(req.body?.question || '').trim();
  const file = req.file || null;

  if (req.body?.consent !== 'true') {
    return res.status(400).json({ success: false, message: 'Consent is required before saving a question or file.' });
  }
  if (!question && !file) {
    return res.status(400).json({ success: false, message: 'Type a question or attach a paper.' });
  }
  if (question.length > 8000) {
    return res.status(400).json({ success: false, message: 'Questions must be 8,000 characters or fewer.' });
  }
  if (file && !isValidUploadedFile(file)) {
    return res.status(400).json({ success: false, message: 'The file content does not match its PDF, JPG or PNG type.' });
  }

  const answer = getManualAnswer({ question, file });
  const fileType = file ? allowedTypes.get(file.mimetype) : null;
  const safeFileName = file
    ? file.originalname.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180) || `question-paper.${fileType.extension}`
    : null;
  let attachmentPath = null;

  try {
    if (file) {
      attachmentPath = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${fileType.extension}`;
      const { error: uploadError } = await supabaseAdmin
        .storage
        .from(uploadBucket)
        .upload(attachmentPath, file.buffer, { contentType: file.mimetype, upsert: false });

      if (uploadError) {
        console.error('Exam Saarthi paper assistant upload failed:', uploadError.message);
        return res.status(503).json({
          success: false,
          message: 'Paper uploads are not configured yet. Please try again later.',
        });
      }
    }

    const { data, error } = await supabaseAdmin
      .from('assistant_questions')
      .insert({
        question_text: question || null,
        attachment_path: attachmentPath,
        attachment_name: safeFileName,
        attachment_content_type: file?.mimetype || null,
        assistant_reply: answer.reply,
        intent: answer.intent,
      })
      .select('id, created_at, expires_at')
      .single();

    if (error) {
      if (attachmentPath) {
        const { error: cleanupError } = await supabaseAdmin.storage.from(uploadBucket).remove([attachmentPath]);
        if (cleanupError) {
          console.error('Exam Saarthi paper assistant cleanup failed:', cleanupError.message);
        }
      }
      if (error.code === '42P01' || error.code === '42703') {
        return res.status(503).json({ success: false, message: getMigrationMessage() });
      }
      throw error;
    }

    return res.status(201).json({
      success: true,
      questionId: data.id,
      reply: answer.reply,
      links: answer.links,
      expiresAt: data.expires_at,
    });
  } catch (error) {
    console.error('Exam Saarthi paper assistant request failed:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to save this question right now. Please try again.',
    });
  }
});

export default router;
