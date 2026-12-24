import { supabaseAdmin } from '../utils/supabase.js';

const uploadBucket = 'exam-saarthi-assistant-uploads';
const batchSize = 100;

export const purgeExpiredAssistantQuestions = async () => {
  let deletedCount = 0;

  while (true) {
    const { data: expiredQuestions, error: selectError } = await supabaseAdmin
      .from('assistant_questions')
      .select('id, attachment_path')
      .lt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(batchSize);

    if (selectError) throw selectError;
    if (!expiredQuestions?.length) return deletedCount;

    const paths = expiredQuestions
      .map((question) => question.attachment_path)
      .filter(Boolean);

    if (paths.length) {
      const { error: storageError } = await supabaseAdmin.storage.from(uploadBucket).remove(paths);
      if (storageError) throw storageError;
    }

    const ids = expiredQuestions.map((question) => question.id);
    const { error: deleteError } = await supabaseAdmin
      .from('assistant_questions')
      .delete()
      .in('id', ids);

    if (deleteError) throw deleteError;
    deletedCount += expiredQuestions.length;
  }
};
