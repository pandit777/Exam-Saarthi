const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const courseRoutes = [
  { name: 'IGU BTech', path: '/igu-btech', pattern: /\b(?:btech|b\s+tech|bachelor of technology)\b/ },
  { name: 'IGU MTech', path: '/igu-mtech', pattern: /\b(?:mtech|m\s+tech|master of technology)\b/ },
  { name: 'IGU BCA', path: '/igu-bca', pattern: /\b(?:bca|bachelor of computer applications)\b/ },
  { name: 'IGU BBA', path: '/igu-bba', pattern: /\b(?:bba|bachelor of business administration)\b/ },
  { name: 'IGU BSc', path: '/igu-bsc', pattern: /\b(?:bsc|b\s+sc|bachelor of science)\b/ },
  { name: 'IGU BA', path: '/igu-ba', pattern: /\b(?:ba|b\s+a|bachelor of arts)\b/ },
  { name: 'IGU MA', path: '/igu-ma', pattern: /\b(?:ma|m\s+a|master of arts)\b/ },
  { name: 'IGU BCom', path: '/igu-bcom', pattern: /\b(?:bcom|b\s+com|bachelor of commerce)\b/ },
  { name: 'IGU MCom', path: '/igu-mcom', pattern: /\b(?:mcom|m\s+com|master of commerce)\b/ },
];

const findCourseRoute = (normalizedQuestion) => {
  const isIGU = /\bigu\b/.test(normalizedQuestion)
    || normalizedQuestion.includes('indira gandhi university');
  if (!isIGU) return null;
  return courseRoutes.find((course) => course.pattern.test(normalizedQuestion)) || null;
};

const solutionUnavailableReply =
  'Main Exam Saarthi AI Assistant hoon. Question paper ka solution abhi dena mere liye possible nahi hai. Aapka question review ke liye 3 din tak save rahega; main paper ka sahi Exam Saarthi page dhoondhne mein madad kar sakta hoon.';

export const getManualAnswer = ({ question, file }) => {
  const normalizedQuestion = normalize(question);
  const courseRoute = findCourseRoute(normalizedQuestion);
  const solutionRequested = /\b(?:solution|solve|solved|answer|answers|answer key)\b|हल|समाधान|उत्तर/i.test(question);
  const pastedQuestion = question.length > 180
    || /\b(?:q(?:uestion)?\s*\d+|part\s+[a-d])\b/i.test(question);
  const paperHelpRequest = /\b(?:download|login|sign in|access|paper search|find paper|paper|pyq|semester|course)\b/i.test(question);

  if (file || solutionRequested || pastedQuestion) {
    return {
      intent: 'solution_unavailable',
      reply: solutionUnavailableReply,
      links: courseRoute ? [{ label: `${courseRoute.name} papers`, path: courseRoute.path }] : [],
    };
  }

  if (courseRoute) {
    return {
      intent: 'course_link',
      reply: `Exam Saarthi par ${courseRoute.name} papers ke liye yeh page kholiye:`,
      links: [{ label: `${courseRoute.name} papers`, path: courseRoute.path }],
    };
  }

  if (/\bigu\b|indira gandhi university/i.test(question)) {
    return {
      intent: 'university_link',
      reply: 'Exam Saarthi par IGU ke courses aur papers yahan milenge:',
      links: [{ label: 'IGU courses and papers', path: '/igu' }],
    };
  }

  if (/\b(?:du|delhi university)\b/i.test(question)) {
    return {
      intent: 'university_link',
      reply: 'Exam Saarthi par Delhi University papers ke liye yeh page kholiye:',
      links: [{ label: 'Delhi University papers', path: '/du' }],
    };
  }

  if (/\b(?:all universities|university list|universities|which university)\b/i.test(question)) {
    return {
      intent: 'university_link',
      reply: 'Exam Saarthi ki university list yahan dekhiye:',
      links: [{ label: 'Browse universities', path: '/university' }],
    };
  }

  if (paperHelpRequest) {
    return {
      intent: 'paper_help',
      reply: 'Exam Saarthi par university, course, semester aur year ke hisaab se paper dhoondhiye. Download karne ke liye login zaroori hai. IGU BTech jaise course ka naam bhejenge to main uska direct page link de dunga.',
      links: [
        { label: 'Browse universities', path: '/university' },
        { label: 'Login to download', path: '/login' },
      ],
    };
  }

  if (question.includes('?')) {
    return {
      intent: 'out_of_scope',
      reply: 'Main Exam Saarthi AI Assistant hoon. Main sirf Exam Saarthi ke papers aur website use mein madad karta hoon. University, course, semester ya year batayein.',
      links: [{ label: 'Browse Exam Saarthi universities', path: '/university' }],
    };
  }

  return {
    intent: 'out_of_scope',
    reply: 'Main Exam Saarthi AI Assistant hoon. Main sirf Exam Saarthi ke papers aur website use mein madad karta hoon. University, course, semester ya year batayein.',
    links: [{ label: 'Browse Exam Saarthi universities', path: '/university' }],
  };
};
