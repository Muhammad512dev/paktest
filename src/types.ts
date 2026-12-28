
export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  SCHOOL_ADMIN = 'SCHOOL_ADMIN',
  TEACHER = 'TEACHER',
  STUDENT = 'STUDENT',
}

export interface NotificationConfig {
  emailAlerts: boolean;
  systemUpdates: boolean;
  marketingMessages: boolean;
  securityAlerts: boolean;
}

export interface SecurityConfig {
  twoFactorEnabled: boolean;
  lastPasswordChange?: string;
  loginHistory?: { date: string, ip: string }[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  schoolId?: string;
  school?: { id: string; name: string; logo?: string; address?: string };
  avatar?: string;
  lastLogin?: string;
  assignedSyllabuses?: string[];
  assignedClasses?: string[];
  assignedSubjects?: string[];
  preferences?: any;
  notificationConfig?: NotificationConfig;
  securityConfig?: SecurityConfig;
}

export interface PlatformNotification {
  id: string;
  title: string;
  message: string;
  type: 'INFO' | 'WARNING' | 'UPDATE' | 'URGENT';
  timestamp: string;
  targetSchoolId: string | 'ALL';
  createdBy: string;
}

export interface Transaction {
  id: string;
  schoolId: string;
  schoolName: string;
  amount: number;
  currency: string;
  date: string;
  status: 'Completed' | 'Pending' | 'Failed';
  invoiceId: string;
  type: 'Subscription' | 'Add-on' | 'Service';
}

export enum QuestionType {
  // --- Objective ---
  MCQ            = 'MCQ',
  MATCH          = 'Match Columns',
  TRUE_FALSE     = 'True/False',
  FILL_BLANKS    = 'Fill in the Blanks',
  // --- Subjective ---
  SHORT          = 'Short Answer',
  LONG           = 'Long Answer',
  DIAGRAM        = 'Diagram Based',
  DEFINITIONS    = 'Definitions',
  NUMERICAL      = 'Numerical Problem',
  // --- Language Skills & Grammar ---
  SPELLING       = 'Spelling Check',
  MISSING_WORD   = 'Missing Word',
  COMPREHENSION  = 'Comprehension',
  COMPOSITION    = 'Composition / Essay',
  TRANSLATION    = 'Translation',
  LETTER_WRITING = 'Letter Writing',
  STORY_WRITING  = 'Story / Paragraph Writing',
  DIRECT_INDIRECT= 'Direct / Indirect Speech',
  ACTIVE_PASSIVE = 'Active / Passive Voice',
  FORMS_OF_VERBS = 'Forms of Verbs',
  WORDS_OPPOSITES= 'Words & Opposites',
  SINGULAR_PLURAL= 'Singular / Plural',
  WORDS_MEANINGS = 'Words / Meanings',
  WORDS_SENTENCES= 'Words / Sentences',
  MASCULINE_FEMININE = 'Masculine / Feminine',
  PAIR_OF_WORDS  = 'Pair of Words',
}

export enum Difficulty {
  EASY = 'Easy',
  MEDIUM = 'Medium',
  HARD = 'Hard',
}

export enum QuestionSource {
  TEXTBOOK_EXERCISE = 'Textbook Exercise',
  PAST_PAPER = 'Past Paper',
  ECAT = 'ECAT/Entry Test',
  CONCEPTUAL = 'Conceptual',
  MODEL_PAPER = 'Model Paper',
  BOARD_EXAM = 'Board Exam',
  GUESS_PAPER = 'Guess Paper',
  PRE_BOARD_EXAM = 'Pre-Board Exam',
  UNIT_TEST = 'Unit Test'
}

export interface MatchingPair {
  left: string;
  right: string;
  leftUrdu?: string;
  rightUrdu?: string;
}

export interface Question {
  id: string;
  text: string;
  textUrdu?: string;
  type: string;
  /** Links questions that are alternatives separated by OR / یا. */
  internalChoiceGroupId?: string;
  /** Marks the second (alternative) item in an internal-choice pair. */
  isInternalChoiceAlternative?: boolean;
  /** Part label supplied by a pairing scheme, e.g. a, b, c. */
  schemePartLabel?: string;
  subject: string;
  classLevel: string;
  topic: string;
  subtopic?: string;
  difficulty: Difficulty;
  marks: number;
  options?: string[];
  optionsUrdu?: string[];
  matchingPairs?: MatchingPair[];
  imageUrl?: string;
  correctAnswer?: string;
  correctAnswerUrdu?: string;
  chapter?: string;
  source: string;
  sources?: string[];
  year?: number;
  isCompulsory?: boolean;
  medium?: 'English' | 'Urdu' | 'Bilingual';
  isUrdu?: boolean;
  pageBreakAfter?: boolean;
  sectionId?: string;
  schoolId?: string;
}

export interface PaperHeaderConfig {
  schoolName: string;
  logoUrl: string;
  examTitle: string;
  showDate: boolean;
  showStudentName: boolean;
  showRollNo: boolean;
  showClass: boolean;
  showSection: boolean;
  instructions: string;
}

export type NumberingStyle = 'Numeric' | 'Alpha' | 'Roman' | 'AlphaUppercase' | 'RomanUppercase';
export type WatermarkType = 'None' | 'Monogram' | 'Confidential' | 'Draft';
export type PaperLayoutMode = 'Standard' | 'DoubleColumn';
export type SchemeVersion = 'OLD' | 'NEW';
export type SchemeSectionRole = 'OBJECTIVE' | 'SHORT_GROUP' | 'LONG_QUESTION';

export interface PaperSectionConfig {
  id: string;
  title: string;
  instruction?: string;
  instructionUrdu?: string;
  questionType: string;
  marksPerQuestion: number;
  totalCount: number; // Required questions
  selectCount: number; // Questions to actually select (for choice)
  blankLines: number;
  blankLineType: 'Line' | 'Box';
  questionsPerLine: boolean;
  languageMedium: 'English' | 'Urdu' | 'Bilingual';
  sourceFilter: string[];
  category: 'Objective' | 'Subjective';
  subQuestionNumbering: NumberingStyle;
  /** Number of sub-parts in each long question, e.g. 2 renders (a) and (b). */
  longPartCount?: number;
  /** Whether the long-question statement/instruction is printed for each question. */
  showQuestionStatement?: boolean;
  /** Explicit compulsory long-question number within this section. */
  compulsoryQuestionNumber?: number;
  /** Explicit hierarchy role. Legacy papers fall back to category/question type. */
  sectionRole?: SchemeSectionRole;
  /** Printed question number/label, independent of title parsing. */
  questionNumber?: number;
  hasParts?: boolean;
  parts?: SchemePart[];
  /** Generate one OR alternative question within this section. */
  hasInternalChoice?: boolean;
  internalChoiceType?: string;
  chapterDistribution?: SchemeChapterRule[];
  isCompulsory?: boolean;
}

export const getDefaultSectionInstruction = (type: string, selectCount: number, totalCount: number): string => {
  const isAll = selectCount >= totalCount;
  const normType = String(type || '').trim().toLowerCase();
  const chooseStr = isAll ? '' : ` (attempt any ${selectCount} out of ${totalCount})`;
  const chooseAny = isAll ? 'all' : `any ${selectCount} out of ${totalCount}`;

  if (normType.includes('mcq') || normType.includes('multiple choice')) {
    return `Choose the correct option.`;
  } else if (normType.includes('true') || normType.includes('false')) {
    return `Mark the following statements as True or False.`;
  } else if (normType.includes('blank') || normType.includes('fill')) {
    return `Fill in the blanks with appropriate words${chooseStr}.`;
  } else if (normType.includes('match') || normType.includes('column')) {
    return `Match the items in Column A with Column B.`;
  } else if (normType.includes('short')) {
    return isAll
      ? 'Write short answers to all of the following questions.'
      : `Write short answers to any ${selectCount} out of the following ${totalCount} questions.`;
  } else if (normType.includes('long') || normType.includes('detail')) {
    return isAll
      ? 'Answer all of the following questions in detail.'
      : `Answer any ${selectCount} out of the following ${totalCount} questions in detail.`;
  } else if (normType.includes('diagram')) {
    return `Draw and label the diagram${chooseStr}.`;
  } else if (normType.includes('defin')) {
    return `Define the following terms${chooseStr}.`;
  } else if (normType.includes('spelling') || normType.includes('dictation')) {
    return `Write the correct spellings of the following words${chooseStr}.`;
  } else if (normType.includes('missing') || normType === 'missing word') {
    return `Fill in the missing words in the following sentences${chooseStr}.`;
  } else if (normType.includes('comprehension') || normType.includes('passage')) {
    return isAll
      ? 'Read the passage and answer all of the following questions.'
      : `Read the passage and answer any ${selectCount} out of the following ${totalCount} questions.`;
  } else if (normType.includes('composition') || normType.includes('essay')) {
    return isAll
      ? 'Write a composition / essay on the following topic.'
      : `Write a composition / essay on any ${selectCount} of the following ${totalCount} topics.`;
  } else if (normType.includes('translat')) {
    return `Translate the following into English / Urdu${chooseStr}.`;
  } else if (normType.includes('letter') || normType.includes('application')) {
    return isAll
      ? 'Write a letter / application as directed.'
      : `Write a letter / application on any ${selectCount} of the following ${totalCount} topics.`;
  } else if (normType.includes('story') || normType.includes('paragraph')) {
    return isAll
      ? 'Write a story / paragraph as directed.'
      : `Write a story / paragraph on any ${selectCount} of the following ${totalCount} topics.`;
  } else if (normType.includes('direct') || normType.includes('indirect')) {
    return `Change the following sentences into Indirect / Direct Speech${chooseStr}.`;
  } else if (normType.includes('active') || normType.includes('passive')) {
    return `Change the following sentences into Active / Passive Voice${chooseStr}.`;
  } else if (normType.includes('verb') || normType.includes('اشکال')) {
    return `Write the 2nd and 3rd forms of the following verbs${chooseStr}.`;
  } else if (normType.includes('opposite') || normType.includes('antonym') || normType.includes('متضاد')) {
    return `Write the opposites / antonyms of the following words${chooseStr}.`;
  } else if (normType.includes('singular') || normType.includes('plural') || normType.includes('واحد') || normType.includes('جمع')) {
    return `Write the plurals of the following words${chooseStr}.`;
  } else if (normType.includes('masculine') || normType.includes('feminine') || normType.includes('gender') || normType.includes('مذکر') || normType.includes('مؤنث')) {
    return `Change the gender of the following words${chooseStr}.`;
  } else if (normType.includes('meaning') || normType.includes('synonym') || normType.includes('معنی') || normType.includes('مترادف')) {
    return `Write the meanings / synonyms of the following words${chooseStr}.`;
  } else if (normType.includes('poetry') || normType.includes('couplet') || normType.includes('stanza') || normType.includes('شعر') || normType.includes('اشعار') || normType.includes('نظم') || normType.includes('غزل') || normType.includes('بند')) {
    return `Explain the following verses / stanza with reference to the context${chooseStr}.`;
  } else if (normType.includes('نثر') || normType.includes('پیراگراف') || normType.includes('سیاق')) {
    return `Explain the following paragraph with reference to the context${chooseStr}.`;
  } else if (normType.includes('خلاصہ') || normType.includes('summary')) {
    return 'Write a comprehensive summary of the given lesson / poem.';
  } else if (normType.includes('مکالمہ') || normType.includes('dialogue')) {
    return 'Write a dialogue on the given topic.';
  } else if (normType.includes('آپ بیتی') || normType.includes('روزنامچہ') || normType.includes('autobiography')) {
    return 'Write an autobiography / diary on the given topic.';
  } else if (normType.includes('ضرب') || normType.includes('proverb')) {
    return `Complete the following proverbs${chooseStr}.`;
  } else if (normType.includes('درستی') || normType.includes('correct') || normType.includes('غلط')) {
    return `Correct the following sentences${chooseStr}.`;
  } else if (normType.includes('اعراب') || normType.includes('tashkeel') || normType.includes('diacritic')) {
    return `Put diacritical marks (A'raab) on the following words${chooseStr}.`;
  } else if (normType.includes('sentence') || normType.includes('pair') || normType.includes('جملے') || normType.includes('جوڑے')) {
    return `Use the following words in sentences${chooseStr}.`;
  } else {
    return isAll
      ? `Answer all of the following ${type} questions.`
      : `Attempt any ${selectCount} out of the following ${totalCount} questions.`;
  }
};

export const getDefaultSectionInstructionUrdu = (type: string, selectCount: number, totalCount: number): string => {
  const isAll = selectCount >= totalCount;
  const normType = String(type || '').trim().toLowerCase();
  const chooseAnyUrdu = isAll ? 'تمام' : `کوئی بھی ${selectCount} (کل ${totalCount} میں سے)`;

  if (normType.includes('mcq') || normType.includes('multiple choice')) {
    return 'درست آپشن کا انتخاب کریں۔';
  } else if (normType.includes('true') || normType.includes('false')) {
    return 'درج ذیل جملوں کو درست یا غلط لکھیں۔';
  } else if (normType.includes('blank') || normType.includes('fill')) {
    return `خالی جگہوں کو مناسب الفاظ سے پُر کریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('match') || normType.includes('column')) {
    return 'کالم الف کو کالم ب سے ملائیں۔';
  } else if (normType.includes('short')) {
    return isAll
      ? 'درج ذیل تمام سوالات کے مختصر جوابات لکھیں۔'
      : `درج ذیل میں سے ${selectCount} سوالات کے مختصر جوابات لکھیں (کل ${totalCount} میں سے)۔`;
  } else if (normType.includes('long') || normType.includes('detail')) {
    return isAll
      ? 'درج ذیل تمام سوالات کے تفصیلی جوابات دیں۔'
      : `درج ذیل میں سے ${selectCount} سوالات کے تفصیلی جوابات دیں (کل ${totalCount} میں سے)۔`;
  } else if (normType.includes('diagram')) {
    return `درج ذیل خاکہ بنائیں اور لیبل لگائیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('defin')) {
    return `درج ذیل اصطلاحات کی تعریف کریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('spelling') || normType.includes('dictation')) {
    return `درج ذیل الفاظ کی درست ہجے لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('missing')) {
    return `درج ذیل جملوں میں لاپتہ الفاظ بھریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('verb') || normType.includes('اشکال')) {
    return `درج ذیل افعال کی دوسری اور تیسری اشکال لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('opposite') || normType.includes('antonym') || normType.includes('متضاد')) {
    return `درج ذیل الفاظ کے متضاد لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('singular') || normType.includes('plural') || normType.includes('واحد') || normType.includes('جمع')) {
    return `درج ذیل واحد الفاظ کی جمع لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('masculine') || normType.includes('feminine') || normType.includes('gender') || normType.includes('مذکر') || normType.includes('مؤنث')) {
    return `درج ذیل الفاظ کی تذکیر و تانیث لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('meaning') || normType.includes('synonym') || normType.includes('معنی') || normType.includes('مترادف')) {
    return `درج ذیل الفاظ کے معانی لکھیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('sentence') || normType.includes('pair') || normType.includes('جملے') || normType.includes('جوڑے')) {
    return `درج ذیل الفاظ کو جملوں میں استعمال کریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('comprehension') || normType.includes('passage')) {
    return isAll
      ? 'عبارت پڑھیں اور درج ذیل تمام سوالات کے جوابات دیں۔'
      : `عبارت پڑھیں اور ${selectCount} سوالات کے جوابات دیں (کل ${totalCount} میں سے)۔`;
  } else if (normType.includes('composition') || normType.includes('essay')) {
    return isAll
      ? 'درج ذیل موضوع پر مضمون / تحریر لکھیں۔'
      : `درج ذیل ${totalCount} موضوعات میں سے ${selectCount} پر مضمون / تحریر لکھیں۔`;
  } else if (normType.includes('translat')) {
    return `درج ذیل کا انگریزی / اردو میں ترجمہ کریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('letter') || normType.includes('application')) {
    return isAll
      ? 'ہدایت کے مطابق خط / درخواست لکھیں۔'
      : `درج ذیل ${totalCount} موضوعات میں سے ${selectCount} پر خط / درخواست لکھیں۔`;
  } else if (normType.includes('story') || normType.includes('paragraph')) {
    return isAll
      ? 'ہدایت کے مطابق کہانی / پیراگراف لکھیں۔'
      : `درج ذیل ${totalCount} موضوعات میں سے ${selectCount} پر کہانی / پیراگراف لکھیں۔`;
  } else if (normType.includes('direct') || normType.includes('indirect')) {
    return `درج ذیل جملوں کو بالواسطہ / براہ راست کلام میں بدلیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('active') || normType.includes('passive')) {
    return `درج ذیل جملوں کو فاعلی / مفعولی فعل میں بدلیں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('poetry') || normType.includes('couplet') || normType.includes('stanza') || normType.includes('شعر') || normType.includes('اشعار') || normType.includes('نظم') || normType.includes('غزل') || normType.includes('بند')) {
    return `درج ذیل اشعار / بند کی تشریح نظم و شاعر کے حوالے سے کیجیے (${chooseAnyUrdu})۔`;
  } else if (normType.includes('نثر') || normType.includes('پیراگراف') || normType.includes('سیاق')) {
    return `درج ذیل پیراگراف کی تشریح سبق کے عنوان اور مصنف کے نام کے ساتھ کیجیے (${chooseAnyUrdu})۔`;
  } else if (normType.includes('خلاصہ') || normType.includes('summary')) {
    return 'درج ذیل سبق / نظم کا خلاصہ لکھیے۔';
  } else if (normType.includes('مکالمہ') || normType.includes('dialogue')) {
    return 'دیے گئے عنوان پر مکالمہ تحریر کریں۔';
  } else if (normType.includes('آپ بیتی') || normType.includes('روزنامچہ') || normType.includes('autobiography')) {
    return 'دیے گئے عنوان پر آپ بیتی / روزنامچہ تحریر کریں۔';
  } else if (normType.includes('ضرب') || normType.includes('proverb')) {
    return `درج ذیل ضرب الامثال کو مکمل کریں (${chooseAnyUrdu})۔`;
  } else if (normType.includes('درستی') || normType.includes('غلط') || (normType.includes('correct') && !normType.includes('verb'))) {
    return `درج ذیل غلط جملوں کی درستی کیجیے (${chooseAnyUrdu})۔`;
  } else if (normType.includes('اعراب') || normType.includes('tashkeel')) {
    return `درج ذیل الفاظ پر اعراب لگائیں (${chooseAnyUrdu})۔`;
  } else {
    return isAll
      ? `درج ذیل تمام سوالات حل کریں۔`
      : `کوئی بھی ${selectCount} سوالات حل کریں (کل ${totalCount} میں سے)۔`;
  }
};

export type PaperStructure = Record<string, PaperSectionConfig>;

export interface ExamPaper {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  totalMarks: number;
  durationMinutes: number;
  questions: Question[];
  headerConfig: PaperHeaderConfig;
  structure: PaperStructure;
  watermark: WatermarkType;
  layoutMode: PaperLayoutMode;
  /** Pairing-scheme metadata retained for editing and deterministic rendering. */
  selectedSchemeId?: string;
  schemeVersion?: SchemeVersion;
  attemptLongQuestions?: number;
  compulsoryQuestionNumber?: number;
  /** Whether marks are printed beside each question. Defaults to true for legacy papers. */
  showQuestionMarks?: boolean;
  /** Heading inserted immediately before the long/detailed-answer portion. */
  longQuestionHeading?: string;
  longQuestionHeadingUrdu?: string;
  /** Instruction inserted below the long-question heading. */
  longQuestionInstruction?: string;
  longQuestionInstructionUrdu?: string;
  createdAt: string;
  createdBy: string;
  status: 'Draft' | 'Finalized';
  schoolId?: string;
  examDate?: string;
  testType?: string;
  isOnline?: boolean;
  /** Paper language saved with the paper (English / Urdu / Bilingual). */
  languageMode?: 'English' | 'Urdu' | 'Bilingual';
  languageMedium?: 'English' | 'Urdu' | 'Bilingual';
}

export interface SavedPaper {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  dateCreated: string;
  status: 'Draft' | 'Finalized' | 'Printed';
  author: string;
  createdBy?: string;
  totalMarks: number;
  schoolId?: string;
  examDate?: string;
  testType?: string;
  durationMinutes?: number;
}

export interface Staff {
  id: string;
  name: string;
  email: string;
  role: string; // Relaxed type to allow string values
  subjects: string[];
  assignedSyllabuses?: string[];
  assignedClasses?: string[];
  assignedSubjects?: string[];
  status: 'Active' | 'Inactive';
  lastActive: string;
  avatar: string;
  schoolId?: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  price: number;
  currencySymbol: string;
  features: string[];
  limits: {
    papers: number;
    staff: number;
    storageGB: number;
    aiRequestsPerDay: number; // New field for AI Limit
  }
}

export interface SchoolBranding {
  themeColor: string;
  secondaryColor: string;
  lightColor: string;
  appFont: string;
  paperEnglishFont: string;
  paperUrduFont: string;
}

export interface School {
  id: string;
  name: string;
  logo: string;
  address: string;
  principalName: string;
  contactEmail: string;
  contactPhone: string;
  subscriptionPlan: string;
  status: 'Active' | 'Suspended' | 'Trial';
  validTill: string;
  subscriptionStartDate: string;
  discount?: number;
  totalPaid?: number;
  assignedSyllabuses?: string[];
  stats: {
    papersCount: number;
    teachersCount: number;
    studentCount: number;
    dailyAiCount?: number; // Track daily usage
    lastAiDate?: string; // Track date of usage
  };
  branding?: SchoolBranding;
  securityConfig?: any;
  notificationSettings?: any;
}

// ─── Pairing Scheme Types ──────────────────────────────────────────────────

/** Defines how questions are drawn from chapters for a non-parts section (MCQ/Short) */
export interface SchemeChapterRule {
  chapters: string[];           // Chapter names to pull from
  count: number;                // Number of questions from these chapters
  minCount?: number;            // Minimum from each chapter (for short answer distribution)
  topicSelections?: { chapter: string; topic: string }[];
}

/** A single part (a), (b) etc. inside a Long Answer question */
export interface SchemePart {
  label: string;                // 'a', 'b', 'c'
  chapter?: string;             // Source chapter name (single)
  chapters?: string[];          // OR list (student gets choice)
  count: number;                // Questions per part (usually 1)
  marks: number;                // Marks for this part
  instruction?: string;         // Optional printed instruction
}

/** One section in a pairing scheme */
export interface SchemeSectionDef {
  id: string;
  type: string;                 // 'MCQ', 'Short Answer', 'Long Answer'
  title: string;                // e.g. 'Q-1 Objective', 'Q-5'
  instruction?: string;         // Optional printed instruction
  totalCount: number;           // Total questions provided
  selectCount: number;          // Questions student must attempt
  marksPerQuestion: number;
  /** Explicit hierarchy role; optional so stored legacy schemes remain valid. */
  sectionRole?: SchemeSectionRole;
  /** Printed question number, independent of a title such as Q-9. */
  questionNumber?: number;
  hasParts: boolean;            // If true, uses `parts` field
  parts?: SchemePart[];         // For Long Answer with (a)(b)(c) breakdown
  /** Valid for non-part long questions and produces an OR / یا alternative. */
  hasInternalChoice?: boolean;
  internalChoiceType?: string;
  chapterDistribution?: SchemeChapterRule[];  // For MCQ / Short Answer
  isCompulsory?: boolean;       // If true, printed as compulsory and counted as required
  instructionUrdu?: string;     // Optional Urdu instruction for board templates
}

/** Full pairing scheme record */
export interface PairingScheme {
  id: string;
  name: string;
  syllabusId: string;
  classId: string;
  subjectId: string;
  /** Optional for compatibility: legacy records are treated as OLD. */
  schemeVersion?: SchemeVersion;
  totalMarks: number;
  durationMin: number;
  /** Overall long-question attempt rule shared by Part II. */
  attemptLongQuestions?: number;
  /** Explicit compulsory number used in bilingual Part II instructions. */
  compulsoryQuestionNumber?: number;
  structure: SchemeSectionDef[];
  isGlobal: boolean;            // true = Board / Super Admin scheme
  createdBy: string;
  schoolId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WizardState {
  step: 'METHOD_SELECT' | 'METHOD2' | 'SYLLABUS' | 'CLASS' | 'SUBJECT' | 'SCHEME' | 'CHAPTERS' | 'SETUP' | 'EDITOR' | 'AI_AGENT';

  selectedSyllabus?: string;
  selectedClass?: string;
  selectedSubject?: string;
  selectedSchemeVersion?: SchemeVersion;
  selectedSchemeId?: string;
  selectedChapters: string[];
  selectedTopics: string[];
  selectedQuestions: Question[];
  configMode: 'MANUAL' | 'AUTO';
  paperStructure: PaperStructure;
  paperLayout: PaperLayoutMode;
  watermark: WatermarkType;
  isOnline: boolean;
  languageMedium?: 'English' | 'Urdu' | 'Bilingual';
}

export interface Syllabus {
  id: string;
  name: string;
  description: string;
  logo?: string;
}

export interface ClassLevel {
  id: string;
  name: string;
  syllabusId: string;
  logo?: string;
}

export interface Subject {
  id: string;
  name: string;
  classId: string;
  syllabusId: string;
  icon: any;
  logo?: string;
}

export interface Chapter {
  id: string;
  name: string;
  subjectId?: string;
  classId?: string;
  syllabusId?: string;
}

export interface Topic {
  id: string;
  name: string;
  chapterId: string;
  isSmart?: boolean;
}

export interface Source {
  id: string;
  name: string;
}

export interface ActivityLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  schoolId?: string;
  timestamp: string;
  type: 'PAPER' | 'USER' | 'SCHOOL' | 'BILLING' | 'CURRICULUM' | 'SYSTEM' | 'LOGIN';
  details?: string;
}

export interface SystemConfig {
  currencyCode: string;
  currencySymbol: string;
  platformName?: string;
  platformEmail?: string;
  platformAddress?: string;
  platformContact?: string;
  platformLogo?: string;
  aboutVideoUrl?: string;
  branding?: SchoolBranding;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  rollNo?: string;
  classId: string;
  classLevel?: ClassLevel;
  schoolId: string;
  assignedSubjects?: string[];
  createdAt: string;
}

export interface ExamSubmission {
  id: string;
  studentId: string;
  student?: Student;
  paperId: string;
  paper?: ExamPaper | { title: string, subject: string, totalMarks: number };
  answers: Record<string, {
    studentAnswer: any;
    autoScore: number;
    teacherScore: number;
    feedback?: string;
    isObjective: boolean;
    isCorrect?: boolean;
    // Question context stored at submission time for review
    questionText?: string;
    questionTextUrdu?: string;
    questionType?: string;
    questionMarks?: number;
    questionMedium?: string;
    questionOptions?: string[];
    questionOptionsUrdu?: string[];
    questionCorrectAnswer?: string;
    questionMatchingPairs?: any[];
  }>;
  totalScore: number;
  isGraded: boolean;
  gradedAt?: string;
  gradedBy?: string;
  submittedAt: string;
}
