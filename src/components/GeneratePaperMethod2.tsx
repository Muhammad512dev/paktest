import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, GraduationCap, Layers, Library, Plus, Printer, Search, Shuffle, X } from 'lucide-react';
import {
   Chapter, ClassLevel, ExamPaper, PaperSectionConfig, PaperStructure, Question, School, Source, Syllabus, Subject, Topic, User,
   getDefaultSectionInstruction, getDefaultSectionInstructionUrdu
} from '../types';
import {
   getChapters, getClasses, getQuestionTypes, getQuestions, getSources, getSubjects, getSyllabuses, getTopics
} from '../services/dataService';
import { sortByNaturalName, sortChapters, sortGrades } from '../utils/format';
import MathRenderer from './MathRenderer';
import PaperEditor from './PaperEditor';
import Method2SelectionStep from './Method2SelectionStep';
import Method2ChaptersStep, { CurriculumTopic } from './Method2ChaptersStep';
import Method2QuestionPicker, { Method2QuestionSettings } from './Method2QuestionPicker';

type Method2Step = 'SYLLABUS' | 'CLASS' | 'SUBJECT' | 'CHAPTERS' | 'QUESTION_PICKER' | 'WORKSPACE' | 'PAPER_PREVIEW';
type Medium = 'English' | 'Urdu' | 'Bilingual';
type Coverage = 'SMART' | 'FULL';

interface GeneratePaperMethod2Props {
   user: User;
   schoolData: School | null;
   onBack: () => void;
   onEditorEnter?: () => void;
   onEditorExit?: () => void;
}

const normalizeType = (type: string) => {
   const value = (type || '').toLowerCase().trim();
   if (value.includes('mcq') || value.includes('multiple choice')) return 'mcq';
   if (value.includes('short')) return 'short';
   if (value.includes('long')) return 'long';
   if (value.includes('blank')) return 'blank';
   if (value.includes('true') || value.includes('false')) return 'true_false';
   if (value.includes('match') || value.includes('column')) return 'match';
   return value;
};

const matchesMedium = (question: Question, medium: Medium) => {
   if (medium === 'Bilingual') return true;
   if (medium === 'English') return question.medium !== 'Urdu' && !!question.text;
   return question.medium !== 'English' && (!!question.textUrdu || question.medium === 'Urdu');
};

const GeneratePaperMethod2: React.FC<GeneratePaperMethod2Props> = ({
   user, schoolData, onBack, onEditorEnter, onEditorExit
}) => {
   const [step, setStep] = useState<Method2Step>('SYLLABUS');
   const [syllabuses, setSyllabuses] = useState<Syllabus[]>([]);
   const [classes, setClasses] = useState<ClassLevel[]>([]);
   const [subjects, setSubjects] = useState<Subject[]>([]);
   const [chapters, setChapters] = useState<Chapter[]>([]);
   const [topics, setTopics] = useState<Topic[]>([]);
   const [sources, setSources] = useState<Source[]>([]);
   const [questionTypes, setQuestionTypes] = useState<any[]>([]);
   const [questions, setQuestions] = useState<Question[]>([]);
   const [loadingData, setLoadingData] = useState(true);
   const [loadingQuestions, setLoadingQuestions] = useState(false);
   const [loadError, setLoadError] = useState('');
   const [selectedSyllabus, setSelectedSyllabus] = useState('');
   const [selectedClass, setSelectedClass] = useState('');
   const [selectedSubject, setSelectedSubject] = useState('');
   const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
   const [selectedTopics, setSelectedTopics] = useState<string[]>([]);

   const [questionType, setQuestionType] = useState('');
   const [sourceFilters, setSourceFilters] = useState<string[]>([]);
   const [showSources, setShowSources] = useState(false);
   const [questionMenuOpen, setQuestionMenuOpen] = useState(false);
   const [medium, setMedium] = useState<Medium>('Bilingual');
   const [coverage, setCoverage] = useState<Coverage>('SMART');
   const [requiredQuestions, setRequiredQuestions] = useState(10);
   const [marksPerQuestion, setMarksPerQuestion] = useState(1);
   const [ignoreQuestions, setIgnoreQuestions] = useState(0);
   const [blankLines, setBlankLines] = useState(0);
   const [blankLineType, setBlankLineType] = useState<'Line' | 'Box'>('Line');
   const [questionsPerLine, setQuestionsPerLine] = useState(true);
   const [longQuestionParts, setLongQuestionParts] = useState(false);
   const [query, setQuery] = useState('');
   const [searchedQuestions, setSearchedQuestions] = useState<Question[]>([]);
   const [checkedQuestionIds, setCheckedQuestionIds] = useState<string[]>([]);
   const [selectedQuestions, setSelectedQuestions] = useState<Question[]>([]);
   const [paperStructure, setPaperStructure] = useState<PaperStructure>({});
   const [notice, setNotice] = useState('');

   useEffect(() => {
      let active = true;
      const loadCurriculum = async () => {
         setLoadingData(true);
         setLoadError('');
         try {
            const [syls, grades, subs, chs, tops, types, availableSources] = await Promise.all([
               getSyllabuses(), getClasses(), getSubjects(), getChapters(), getTopics(), getQuestionTypes(),
               getSources().catch(error => {
                  console.error('Method 2 question source load failed', error);
                  return [];
               })
            ]);
            if (!active) return;
            setSyllabuses(syls || []);
            setClasses(grades || []);
            setSubjects(subs || []);
            setChapters(chs || []);
            setTopics(tops || []);
            setQuestionTypes(types || []);
            setSources(availableSources || []);
            if (types?.length) setQuestionType(types[0].id);
         } catch (error) {
            console.error('Method 2 curriculum load failed', error);
            if (active) setLoadError('Could not load curriculum and question types. Please retry.');
         } finally {
            if (active) setLoadingData(false);
         }
      };
      loadCurriculum();
      return () => { active = false; };
   }, []);

   useEffect(() => {
      const subject = subjects.find(item => item.id === selectedSubject);
      const grade = classes.find(item => item.id === selectedClass);
      if (!subject || !grade) {
         setQuestions([]);
         return;
      }

      let active = true;
      setLoadingQuestions(true);
      getQuestions({ subject: subject.name, classLevel: grade.name, pageSize: 1000, maxPages: 10 })
         .then(items => { if (active) setQuestions(items || []); })
         .catch(error => {
            console.error('Method 2 question load failed', error);
            if (active) setNotice('Could not load questions from the bank. Please try selecting the subject again.');
         })
         .finally(() => { if (active) setLoadingQuestions(false); });
      return () => { active = false; };
   }, [selectedSubject, selectedClass, subjects, classes]);

   const filteredClasses = useMemo(
      () => sortGrades(classes.filter(item => item.syllabusId === selectedSyllabus), item => item.name),
      [classes, selectedSyllabus]
   );
   const filteredSubjects = useMemo(
      () => sortByNaturalName(subjects.filter(item => item.classId === selectedClass), item => item.name),
      [subjects, selectedClass]
   );
   const relevantChapters = useMemo(
      () => sortChapters(chapters.filter(item => item.subjectId === selectedSubject), item => item.name),
      [chapters, selectedSubject]
   );
   const topicNamesForChapter = (chapterId: string) =>
      sortByNaturalName(topics.filter(item => item.chapterId === chapterId), item => item.name);
   const selectedType = questionTypes.find(type => type.id === questionType || type.name === questionType);
   const selectedChapterNames = useMemo(
      () => relevantChapters.filter(chapter => selectedChapters.includes(chapter.id)).map(chapter => chapter.name),
      [relevantChapters, selectedChapters]
   );
   const sourceNames = useMemo(
      () => Array.from(new Set([
         ...sources.map(source => source.name),
         ...questions.flatMap(question => question.sources?.length ? question.sources : question.source ? [question.source] : [])
      ].filter(Boolean))).sort((a, b) => a.localeCompare(b)),
      [sources, questions]
   );
   const usedQuestionIds = useMemo(() => new Set(selectedQuestions.map(item => item.id)), [selectedQuestions]);
   const remainingSearchResults = useMemo(
      () => searchedQuestions.filter(question => !usedQuestionIds.has(question.id)),
      [searchedQuestions, usedQuestionIds]
   );
   const clearSearchResults = () => {
      setSearchedQuestions([]);
      setCheckedQuestionIds([]);
      setNotice('');
   };

   const findQuestions = () => {
      setNotice('');
      setCheckedQuestionIds([]);
      if (!selectedType) {
         setNotice('Select a question type before searching.');
         return;
      }
      const searchTerm = query.trim().toLowerCase();
      const eligibleTopics = topics.filter(topic =>
         selectedTopics.includes(topic.id) && (coverage === 'FULL' || topic.isSmart)
      );
      const eligibleTopicNames = eligibleTopics.map(topic => topic.name.toLowerCase());
      const eligibleChapterNames = new Set(eligibleTopics.map(topic =>
         relevantChapters.find(chapter => chapter.id === topic.chapterId)?.name.toLowerCase()
      ).filter(Boolean));
      const found = questions.filter(question => {
         const typeMatches = normalizeType(question.type) === normalizeType(selectedType.name) ||
            normalizeType(question.type) === normalizeType(selectedType.id);
         const chapterMatches = eligibleChapterNames.has(question.chapter?.toLowerCase() || '');
         const topicMatches = eligibleTopicNames.some(name =>
            name === question.topic?.toLowerCase() || name === question.subtopic?.toLowerCase()
         );
         const sources = question.sources?.length ? question.sources : [question.source || ''];
         const sourceMatches = !sourceNames.length || sourceFilters.length === sourceNames.length ||
            sourceFilters.some(sourceName => sources.some(source => source.toLowerCase().includes(sourceName.toLowerCase())));
         const textMatches = !searchTerm ||
            question.text?.toLowerCase().includes(searchTerm) ||
            question.textUrdu?.toLowerCase().includes(searchTerm);
         return typeMatches && chapterMatches && topicMatches && sourceMatches && textMatches && matchesMedium(question, medium);
      });
      setSearchedQuestions(found);
      setNotice(found.length ? `${found.length} question${found.length === 1 ? '' : 's'} found.` : 'No questions match these filters.');
   };

   const addQuestionsToPaper = (picked: Question[], settings?: Method2QuestionSettings) => {
      const type = settings
         ? questionTypes.find(item => item.name === settings.questionType || item.id === settings.questionType)
         : selectedType;
      if (!picked.length || !type) return;
      if (settings && !schoolData) {
         setNotice('School information is still loading. Please wait a moment, then add the questions again.');
         return;
      }
      const sectionId = `method2_${Date.now()}_${Object.keys(paperStructure).length}`;
      const typeName = type.name || type.id;
      const normalizedType = normalizeType(typeName);
      const isObjective = ['mcq', 'true_false', 'blank', 'match'].includes(normalizedType);
      const questionMarks = Math.max(1, settings?.marksPerQuestion ?? marksPerQuestion);
      const sectionMedium = settings?.medium ?? medium;
      const sectionSourceFilters = settings?.sourceFilters ?? sourceFilters;
      const sectionBlankLines = settings?.blankLines ?? blankLines;
      const sectionBlankLineType = settings?.blankLineType ?? blankLineType;
      const sectionQuestionsPerLine = settings?.questionsPerLine ?? questionsPerLine;
      const sectionLongQuestionParts = settings?.longQuestionParts ?? longQuestionParts;
      const section: PaperSectionConfig = {
         id: sectionId,
         title: `Q.${Object.keys(paperStructure).length + 1} ${typeName}`,
         instruction: getDefaultSectionInstruction(typeName, picked.length, picked.length),
         instructionUrdu: getDefaultSectionInstructionUrdu(typeName, picked.length, picked.length),
         questionType: typeName,
         marksPerQuestion: questionMarks,
         totalCount: picked.length,
         selectCount: picked.length,
         blankLines: sectionBlankLines,
         blankLineType: sectionBlankLineType,
         questionsPerLine: sectionQuestionsPerLine,
         languageMedium: sectionMedium,
         sourceFilter: sectionSourceFilters,
         category: isObjective ? 'Objective' : 'Subjective',
         subQuestionNumbering: isObjective ? 'Numeric' : 'Alpha',
         hasParts: normalizedType === 'long' ? sectionLongQuestionParts : false,
         longPartCount: normalizedType === 'long' && sectionLongQuestionParts ? 2 : undefined,
         parts: normalizedType === 'long' && sectionLongQuestionParts
            ? [
               { label: 'a', count: 1, marks: Math.ceil(questionMarks / 2) },
               { label: 'b', count: 1, marks: Math.floor(questionMarks / 2) }
            ]
            : undefined
      };
      setPaperStructure(previous => ({ ...previous, [sectionId]: section }));
      setSelectedQuestions(previous => [
         ...previous,
         ...picked.map(question => ({ ...question, sectionId, marks: questionMarks }))
      ]);
      setCheckedQuestionIds([]);
      setNotice(`${picked.length} ${typeName} question${picked.length === 1 ? '' : 's'} added.`);
      setQuestionMenuOpen(false);
      if (settings) {
         setQuestionType(type.id);
         setSourceFilters(settings.sourceFilters);
         setMedium(settings.medium);
         setCoverage(settings.coverage);
         setRequiredQuestions(settings.requiredQuestions);
         setMarksPerQuestion(settings.marksPerQuestion);
         setIgnoreQuestions(settings.ignoreQuestions);
         setBlankLines(settings.blankLines);
         setBlankLineType(settings.blankLineType);
         setQuestionsPerLine(settings.questionsPerLine);
         setLongQuestionParts(settings.longQuestionParts);
         onEditorEnter?.();
         setStep('PAPER_PREVIEW');
      }
   };

   const addCheckedQuestions = () => {
      const picked = remainingSearchResults.filter(question => checkedQuestionIds.includes(question.id));
      if (!picked.length) {
         setNotice('Select at least one question from the search results.');
         return;
      }
      addQuestionsToPaper(picked);
   };

   const randomSelectQuestions = () => {
      if (remainingSearchResults.length === 0) {
         setNotice('Search for questions first, then use Random Select.');
         return;
      }
      const shuffled = [...remainingSearchResults];
      for (let index = shuffled.length - 1; index > 0; index -= 1) {
         const swapIndex = Math.floor(Math.random() * (index + 1));
         [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
      }
      const picked = shuffled.slice(Math.max(0, ignoreQuestions), Math.max(0, ignoreQuestions) + Math.max(1, requiredQuestions));
      if (!picked.length) {
         setNotice('The Ignore Questions value is greater than the number of matching questions.');
         return;
      }
      addQuestionsToPaper(picked);
   };

   const removePaperSection = (sectionId: string) => {
      setPaperStructure(previous => {
         const next = { ...previous };
         delete next[sectionId];
         return next;
      });
      setSelectedQuestions(previous => previous.filter(question => question.sectionId !== sectionId));
   };

   const removePaperQuestion = (questionId: string) => {
      const remaining = selectedQuestions.filter(question => question.id !== questionId);
      setSelectedQuestions(remaining);
      setPaperStructure(previous => {
         const next = { ...previous };
         Object.entries(next).forEach(([sectionId, section]) => {
            const count = remaining.filter(question => question.sectionId === sectionId).length;
            if (!count) {
               delete next[sectionId];
            } else if (count !== section.totalCount) {
               next[sectionId] = { ...section, totalCount: count, selectCount: count };
            }
         });
         return next;
      });
   };

   const goBack = () => {
      if (step === 'SYLLABUS') onBack();
      else if (step === 'CLASS') setStep('SYLLABUS');
      else if (step === 'SUBJECT') setStep('CLASS');
      else if (step === 'CHAPTERS') setStep('SUBJECT');
      else if (step === 'QUESTION_PICKER') setStep('CHAPTERS');
      else if (step === 'WORKSPACE') setStep('CHAPTERS');
   };

   const toggleChapter = (chapter: Chapter) => {
      const chapterTopicIds = topics.filter(topic => topic.chapterId === chapter.id).map(topic => topic.id);
      const wasSelected = selectedChapters.includes(chapter.id);
      setSelectedChapters(previous => wasSelected ? previous.filter(id => id !== chapter.id) : [...previous, chapter.id]);
      setSelectedTopics(previous => wasSelected
         ? previous.filter(id => !chapterTopicIds.includes(id))
         : [...previous, ...chapterTopicIds.filter(id => !previous.includes(id))]);
   };

   const toggleTopic = (chapter: Chapter, topic: CurriculumTopic) => {
      const nextTopics = selectedTopics.includes(topic.id)
         ? selectedTopics.filter(id => id !== topic.id)
         : [...selectedTopics, topic.id];
      setSelectedTopics(nextTopics);
      const hasChapterTopics = topics.some(item => item.chapterId === chapter.id);
      const hasSelectedTopic = topics.some(item => item.chapterId === chapter.id && nextTopics.includes(item.id));
      setSelectedChapters(previous => {
         if (hasSelectedTopic || !hasChapterTopics) {
            return previous.includes(chapter.id) ? previous : [...previous, chapter.id];
         }
         return previous.filter(id => id !== chapter.id);
      });
   };

   const startPaper = () => {
      if (!schoolData) {
         setNotice('School information is still loading. Please wait a moment.');
         return;
      }
      onEditorEnter?.();
      setQuestionMenuOpen(false);
      setStep('PAPER_PREVIEW');
   };

   const currentSubject = subjects.find(item => item.id === selectedSubject);

   if (step === 'PAPER_PREVIEW' && schoolData) {
      const subjectName = subjects.find(item => item.id === selectedSubject)?.name || 'General';
      const className = classes.find(item => item.id === selectedClass)?.name || 'Grade';
      const coveredTopics = topics.filter(topic =>
         selectedTopics.includes(topic.id) && (coverage === 'FULL' || topic.isSmart)
      );
      const paperChapters = coverage === 'FULL'
         ? relevantChapters.map(chapter => chapter.name)
         : relevantChapters.filter(chapter => coveredTopics.some(topic => topic.chapterId === chapter.id)).map(chapter => chapter.name);
      const paperTopics = coverage === 'FULL'
         ? relevantChapters.flatMap(chapter => topicNamesForChapter(chapter.id).map(topic => topic.name))
         : coveredTopics.map(topic => topic.name);
      const initialPaper: ExamPaper & { selectedChapters: string[]; selectedTopics: string[] } = {
         id: `method2-${Date.now()}`,
         title: `${subjectName} Assessment`,
         subject: subjectName,
         classLevel: className,
         totalMarks: selectedQuestions.reduce((total, question) => total + (question.marks || 0), 0),
         durationMinutes: 60,
         questions: selectedQuestions,
         headerConfig: {
            schoolName: schoolData.name,
            logoUrl: schoolData.logo,
            examTitle: 'Examination Paper',
            showDate: true,
            showStudentName: true,
            showRollNo: true,
            showClass: true,
            showSection: true,
            instructions: 'Carefully follow all section instructions.'
         },
         structure: paperStructure,
         watermark: 'Monogram',
         layoutMode: 'Standard',
         showQuestionMarks: true,
         longQuestionHeading: 'Subjective Part II',
         longQuestionHeadingUrdu: 'حصہ دوم – تفصیلی سوالات',
         longQuestionInstruction: 'Write detailed answers to the following questions.',
         longQuestionInstructionUrdu: 'درج ذیل سوالات کے تفصیلی جوابات لکھیں۔',
         createdAt: new Date().toISOString(),
         createdBy: user.name,
         status: 'Draft',
         schoolId: user.schoolId,
         selectedChapters: paperChapters,
         selectedTopics: paperTopics,
         isOnline: false,
         languageMedium: medium,
         languageMode: medium
      };
      return <PaperEditor paper={initialPaper} onUpdate={() => {}} onBack={() => { onEditorExit?.(); setStep('QUESTION_PICKER'); }} user={user} />;
   }

   const steps: Array<{ key: Method2Step; label: string }> = [
      { key: 'SYLLABUS', label: 'Syllabus' },
      { key: 'CLASS', label: 'Grade' },
      { key: 'SUBJECT', label: 'Subject' },
      { key: 'CHAPTERS', label: 'Chapters & Topics' },
      { key: 'QUESTION_PICKER', label: 'Select Questions' },
      { key: 'PAPER_PREVIEW', label: 'Paper Preview' }
   ];
   const activeIndex = steps.findIndex(item => item.key === step);

   return (
      <div className="p-4 sm:p-8 lg:p-10 max-w-7xl mx-auto">
         <div className="flex items-center justify-between mb-6">
            <button type="button" onClick={goBack} className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500 hover:text-slate-900">
               <ArrowLeft size={16} /> {step === 'SYLLABUS' ? 'Back to methods' : 'Back'}
            </button>
            <span className="px-3 py-1.5 rounded-full bg-violet-50 border border-violet-100 text-[10px] font-black uppercase tracking-widest text-violet-700">Method 2 · Separate Workflow</span>
         </div>
         <div className="flex items-center gap-2 mb-7 overflow-x-auto pb-2">
            {steps.map((item, index) => (
               <React.Fragment key={item.key}>
                  <div className={`flex items-center gap-2 whitespace-nowrap text-xs font-bold ${activeIndex >= index ? 'text-violet-700' : 'text-slate-400'}`}>
                     <span className={`w-7 h-7 rounded-full grid place-items-center border ${activeIndex > index ? 'bg-violet-600 border-violet-600 text-white' : activeIndex === index ? 'border-violet-600 bg-violet-50' : 'border-slate-200'}`}>
                        {activeIndex > index ? <Check size={14} /> : index + 1}
                     </span>
                     {item.label}
                  </div>
                  {index < steps.length - 1 && <div className={`w-8 h-px ${activeIndex > index ? 'bg-violet-500' : 'bg-slate-200'}`} />}
               </React.Fragment>
            ))}
         </div>

         {loadError && <div role="alert" className="mb-5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-700">{loadError}</div>}
         {notice && <div role="status" className="mb-5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-700">{notice}</div>}
         {loadingData && <p className="mb-5 text-sm font-medium text-slate-500">Loading syllabus and question types…</p>}

         {step === 'SYLLABUS' && (
            <Method2SelectionStep
               title="Select Syllabus"
               subtitle="Choose a board or publisher from your curriculum."
               items={syllabuses}
               fallbackIcon={<Layers size={42} />}
               detailFor={() => 'Syllabus'}
               onSelect={item => {
                  setSelectedSyllabus(item.id);
                  setSelectedClass('');
                  setSelectedSubject('');
                  setStep('CLASS');
               }}
            />
         )}
         {step === 'CLASS' && (
            <Method2SelectionStep
               title="Select Class"
               subtitle="Choose a class or grade to continue."
               items={filteredClasses}
               fallbackIcon={<GraduationCap size={42} />}
               detailFor={() => syllabuses.find(item => item.id === selectedSyllabus)?.name || ''}
               breadcrumb={[
                  { label: syllabuses.find(item => item.id === selectedSyllabus)?.name || 'Syllabus', onClick: () => setStep('SYLLABUS') }
               ]}
               onSelect={item => {
                  setSelectedClass(item.id);
                  setSelectedSubject('');
                  setStep('SUBJECT');
               }}
            />
         )}
         {step === 'SUBJECT' && (
            <Method2SelectionStep
               title="Select Subject"
               subtitle="Choose the subject for this paper."
               items={filteredSubjects}
               fallbackIcon={<Library size={42} />}
               detailFor={() => classes.find(item => item.id === selectedClass)?.name || ''}
               subjectCards
               breadcrumb={[
                  { label: syllabuses.find(item => item.id === selectedSyllabus)?.name || 'Syllabus', onClick: () => setStep('SYLLABUS') },
                  { label: classes.find(item => item.id === selectedClass)?.name || 'Class', onClick: () => setStep('CLASS') }
               ]}
               onSelect={item => {
                  setSelectedSubject(item.id);
                  const subjectChapters = sortChapters(chapters.filter(chapter => chapter.subjectId === item.id), chapter => chapter.name);
                  setSelectedChapters(subjectChapters.map(chapter => chapter.id));
                  setSelectedTopics(subjectChapters.flatMap(chapter => topics.filter(topic => topic.chapterId === chapter.id).map(topic => topic.id)));
                  setSearchedQuestions([]);
                  setCheckedQuestionIds([]);
                  setSelectedQuestions([]);
                  setPaperStructure({});
                  setStep('CHAPTERS');
               }}
            />
         )}

         {step === 'CHAPTERS' && (
            <Method2ChaptersStep
               syllabus={syllabuses.find(item => item.id === selectedSyllabus)}
               grade={classes.find(item => item.id === selectedClass)}
               subject={subjects.find(item => item.id === selectedSubject)}
               chapters={relevantChapters}
               topics={topics}
               selectedChapterIds={selectedChapters}
               selectedTopicIds={selectedTopics}
               onToggleChapter={toggleChapter}
               onToggleTopic={toggleTopic}
               onSelectAll={() => {
                  setSelectedChapters(relevantChapters.map(chapter => chapter.id));
                  setSelectedTopics(relevantChapters.flatMap(chapter => topics.filter(topic => topic.chapterId === chapter.id).map(topic => topic.id)));
               }}
               onNext={() => { setNotice(''); setStep('QUESTION_PICKER'); }}
               onBackToSyllabus={() => setStep('SYLLABUS')}
               onBackToClass={() => setStep('CLASS')}
               onBackToSubject={() => setStep('SUBJECT')}
            />
         )}
         {step === 'QUESTION_PICKER' && currentSubject && (
            <Method2QuestionPicker
               syllabusName={syllabuses.find(item => item.id === selectedSyllabus)?.name || ''}
               className={classes.find(item => item.id === selectedClass)?.name || ''}
               subject={currentSubject}
               chapters={relevantChapters}
               topics={topics}
               selectedChapterIds={selectedChapters}
               selectedTopicIds={selectedTopics}
               questionTypes={questionTypes}
               sources={sourceNames}
               questions={questions}
               existingQuestionIds={selectedQuestions.map(question => question.id)}
               loading={loadingQuestions}
               onToggleChapter={toggleChapter}
               onAdd={addQuestionsToPaper}
               onBack={() => setStep('CHAPTERS')}
            />
         )}

         {step === 'WORKSPACE' && (
            <div className="fixed inset-0 z-40 bg-slate-100 flex flex-col lg:flex-row overflow-hidden">
               <aside className="w-full lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
                  <div className="h-14 px-5 border-b border-slate-100 flex items-center justify-between">
                     <span className="text-xs font-black uppercase tracking-widest text-slate-700">Method 2 Workspace</span>
                     <button type="button" onClick={() => setQuestionMenuOpen(false)} className="lg:hidden p-2 text-slate-400" aria-label="Close question menu"><X size={16} /></button>
                  </div>
                  <div className="p-3 grid grid-cols-2 lg:grid-cols-1 gap-2">
                     <button type="button" onClick={() => setQuestionMenuOpen(true)} className="px-4 py-3 rounded-xl bg-violet-600 text-white font-black text-xs uppercase tracking-widest text-left flex items-center gap-2"><Search size={15} /> Question's Menu</button>
                     <button type="button" onClick={startPaper} disabled={!selectedQuestions.length} className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-black text-xs uppercase tracking-widest text-left disabled:opacity-40 flex items-center gap-2"><Printer size={15} /> Paper Preview</button>
                     <button type="button" onClick={startPaper} disabled={!selectedQuestions.length} className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-black text-xs uppercase tracking-widest text-left disabled:opacity-40">Save Paper</button>
                     <button type="button" onClick={startPaper} disabled={!selectedQuestions.length} className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-black text-xs uppercase tracking-widest text-left disabled:opacity-40">Print Paper</button>
                     <button type="button" onClick={goBack} className="px-4 py-3 rounded-xl bg-rose-50 text-rose-700 font-black text-xs uppercase tracking-widest text-left flex items-center gap-2"><ArrowLeft size={15} /> Back to Syllabus</button>
                     <button type="button" onClick={() => { setQuestionMenuOpen(false); onEditorExit?.(); onBack(); }} className="px-4 py-3 rounded-xl bg-rose-50 text-rose-700 font-black text-xs uppercase tracking-widest text-left flex items-center gap-2"><X size={15} /> Cancel Paper</button>
                  </div>
                  <div className="mt-auto p-4 border-t border-slate-100 text-[11px] leading-relaxed text-slate-400">
                     {subjects.find(item => item.id === selectedSubject)?.name || 'Subject'} · {classes.find(item => item.id === selectedClass)?.name || 'Grade'}
                     <br />{selectedChapterNames.length} chapters selected
                  </div>
               </aside>

               <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-8">
                  <div className="max-w-5xl mx-auto">
                     <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                        <div>
                           <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-600">Paper Workspace</p>
                           <h1 className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">{subjects.find(item => item.id === selectedSubject)?.name || 'Assessment'} Paper</h1>
                           <p className="text-sm text-slate-500 mt-1">{selectedQuestions.length} questions · {Object.keys(paperStructure).length} sections · {selectedQuestions.reduce((sum, question) => sum + (question.marks || 0), 0)} marks</p>
                        </div>
                        <button type="button" onClick={startPaper} disabled={!selectedQuestions.length} className="px-5 py-3 bg-indigo-600 text-white rounded-xl font-black text-xs uppercase tracking-widest disabled:opacity-40 flex items-center justify-center gap-2"><Printer size={15} /> Preview / Save / Print</button>
                     </div>

                     {!selectedQuestions.length ? (
                        <div className="min-h-[55vh] bg-white border border-slate-200 rounded-2xl flex flex-col items-center justify-center text-center p-8">
                           <div className="w-16 h-16 rounded-2xl bg-violet-50 text-violet-600 grid place-items-center mb-4"><Plus size={27} /></div>
                           <h2 className="font-black text-slate-800 text-lg">Your paper is empty</h2>
                           <p className="text-sm text-slate-500 mt-2 max-w-md">Open Question's Menu to search for questions or randomly select them. Added questions will appear here.</p>
                           <button type="button" onClick={() => setQuestionMenuOpen(true)} className="mt-5 px-5 py-3 bg-violet-600 text-white rounded-xl font-black text-xs uppercase tracking-widest flex items-center gap-2"><Search size={15} /> Open Question's Menu</button>
                        </div>
                     ) : (
                        <div className="space-y-5">
                           {Object.values(paperStructure).map((section, sectionIndex) => {
                              const sectionQuestions = selectedQuestions.filter(question => question.sectionId === section.id);
                              return <section key={section.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                                 <header className="px-5 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
                                    <div><p className="text-[10px] font-black uppercase tracking-widest text-violet-600">Section {sectionIndex + 1}</p><h2 className="font-black text-slate-800 mt-1">{section.title}</h2><p className="text-xs text-slate-500 mt-1">{sectionQuestions.length} questions · {section.marksPerQuestion} mark(s) each</p></div>
                                    <button type="button" onClick={() => removePaperSection(section.id)} className="px-3 py-2 text-[10px] font-black uppercase text-rose-600 hover:bg-rose-50 rounded-lg">Remove section</button>
                                 </header>
                                 <ol className="divide-y divide-slate-100">
                                    {sectionQuestions.map((question, questionIndex) => (
                                       <li key={question.id} className="flex items-start gap-3 p-5">
                                          <span className="shrink-0 w-7 h-7 rounded-full bg-slate-100 text-slate-600 grid place-items-center text-xs font-black">{questionIndex + 1}</span>
                                          <div className="flex-1 min-w-0">
                                             {(medium === 'English' || medium === 'Bilingual') && question.text && <MathRenderer text={question.text} className="text-sm font-semibold text-slate-800" />}
                                             {(medium === 'Urdu' || medium === 'Bilingual') && question.textUrdu && <MathRenderer text={question.textUrdu} dir="rtl" className="mt-1 text-sm text-slate-700 font-urdu" />}
                                             {(medium !== 'Urdu' && !!question.options?.length || medium !== 'English' && !!question.optionsUrdu?.length) && (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mt-3 text-xs text-slate-600">
                                                   {Array.from({ length: Math.max(medium === 'Urdu' ? 0 : question.options?.length || 0, medium === 'English' ? 0 : question.optionsUrdu?.length || 0) }, (_, optionIndex) => (
                                                      <div key={optionIndex} className="flex flex-wrap items-baseline gap-x-1.5">
                                                         <span className="font-bold text-slate-500">({String.fromCharCode(65 + optionIndex)})</span>
                                                         {medium !== 'Urdu' && question.options?.[optionIndex] && <MathRenderer text={question.options[optionIndex]} inline />}
                                                         {medium !== 'English' && question.optionsUrdu?.[optionIndex] && <MathRenderer text={question.optionsUrdu[optionIndex]} inline dir="rtl" className="font-urdu" />}
                                                      </div>
                                                   ))}
                                                </div>
                                             )}
                                             <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">{[question.chapter, question.topic || question.subtopic, question.source].filter(Boolean).map((value, index) => <span key={index}>{value}</span>)}</div>
                                          </div>
                                          <span className="shrink-0 text-[10px] font-black text-slate-500">{question.marks} M</span>
                                          <button type="button" onClick={() => removePaperQuestion(question.id)} className="p-1.5 text-slate-400 hover:text-rose-600" aria-label="Remove question"><X size={15} /></button>
                                       </li>
                                    ))}
                                 </ol>
                              </section>;
                           })}
                           <button type="button" onClick={() => setQuestionMenuOpen(true)} className="w-full py-4 border-2 border-dashed border-violet-200 rounded-2xl text-violet-700 font-black text-xs uppercase tracking-widest hover:bg-violet-50 flex items-center justify-center gap-2"><Plus size={15} /> Add Questions</button>
                        </div>
                     )}
                  </div>
               </main>

               {questionMenuOpen && (
                  <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-start justify-center p-2 sm:p-5" onMouseDown={event => { if (event.target === event.currentTarget) setQuestionMenuOpen(false); }}>
                     <section className="w-full max-w-[1500px] max-h-[96vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                        <header className="shrink-0 px-4 sm:px-6 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
                           <div><h2 className="text-base sm:text-lg font-black text-slate-900">Question's Menu</h2><p className="text-[11px] text-slate-500 mt-0.5">Search and add questions to the paper workspace</p></div>
                           <button type="button" onClick={() => setQuestionMenuOpen(false)} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Close question menu"><X size={18} /></button>
                        </header>
                        <div className="flex-1 min-h-0 overflow-y-auto">
               <div className="bg-white border border-slate-200 rounded-2xl overflow-visible">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 border-b border-slate-100">
                     <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Question type
                        <select value={selectedType?.id || ''} onChange={event => { setQuestionType(event.target.value); clearSearchResults(); }} className="mt-1 w-full h-10 px-3 border border-slate-200 rounded-lg bg-white text-xs font-bold normal-case tracking-normal">
                           {questionTypes.map(type => {
                              const count = questions.filter(question => normalizeType(question.type) === normalizeType(type.name) || normalizeType(question.type) === normalizeType(type.id)).length;
                              return <option key={type.id} value={type.id}>{type.name} ({count})</option>;
                           })}
                        </select>
                     </label>
                     <div className="relative">
                        <span className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1">Question sources</span>
                        <button type="button" onClick={() => setShowSources(open => !open)} className="w-full h-10 px-3 border border-slate-200 rounded-lg bg-white text-left text-xs font-bold">
                           {sourceFilters.length === sourceNames.length ? `All selected (${sourceNames.length})` : sourceFilters.length ? `Selected (${sourceFilters.length})` : 'None selected'}
                        </button>
                        {showSources && <div className="absolute z-20 top-full mt-1 w-full p-3 bg-white border border-slate-200 rounded-xl shadow-xl space-y-2">
                           <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={sourceFilters.length === sourceNames.length} onChange={event => { setSourceFilters(event.target.checked ? sourceNames : []); clearSearchResults(); }} className="accent-violet-600" /> Select all</label>
                           {sourceNames.map(source => <label key={source} className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={sourceFilters.includes(source)} onChange={event => { setSourceFilters(previous => event.target.checked ? [...previous, source] : previous.filter(item => item !== source)); clearSearchResults(); }} className="accent-violet-600" /> {source}</label>)}
                           {!sourceNames.length && <span className="text-xs text-slate-400">No sources configured</span>}
                        </div>}
                     </div>
                     <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Medium
                        <select value={medium} onChange={event => { setMedium(event.target.value as Medium); clearSearchResults(); }} className="mt-1 w-full h-10 px-3 border border-slate-200 rounded-lg bg-white text-xs font-bold normal-case tracking-normal">
                           <option value="Bilingual">Dual Medium</option><option value="English">English</option><option value="Urdu">Urdu</option>
                        </select>
                     </label>
                     <div>
                        <span className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1">Syllabus range</span>
                        <div className="flex h-10 rounded-lg border border-slate-200 overflow-hidden text-[10px] font-black uppercase">
                           {(['SMART', 'FULL'] as Coverage[]).map(value => <button key={value} type="button" onClick={() => { setCoverage(value); clearSearchResults(); }} className={`flex-1 ${coverage === value ? 'bg-violet-600 text-white' : 'bg-white text-slate-500'}`}>{value === 'SMART' ? 'Smart Syllabus' : 'Full Syllabus'}</button>)}
                        </div>
                     </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 p-4 bg-slate-50 border-b border-slate-100">
                     <NumberField label="Required Questions" value={requiredQuestions} min={1} onChange={setRequiredQuestions} />
                     <NumberField label="Each Question Marks" value={marksPerQuestion} min={1} onChange={setMarksPerQuestion} />
                     <NumberField label="Ignore Questions" value={ignoreQuestions} min={0} onChange={setIgnoreQuestions} />
                     <NumberField label="Blank Lines" value={blankLines} min={0} onChange={setBlankLines} />
                     <label className="text-[9px] font-black uppercase tracking-wide text-slate-500">Blank Line Type
                        <select value={blankLineType} onChange={event => setBlankLineType(event.target.value as 'Line' | 'Box')} className="mt-1 w-full h-9 px-2 border border-slate-200 rounded bg-white text-xs font-bold normal-case">
                           <option value="Line">Line</option><option value="Box">Box</option>
                        </select>
                     </label>
                     <label className="flex items-center gap-2 text-[10px] font-bold text-slate-700"><input type="checkbox" checked={questionsPerLine} onChange={event => setQuestionsPerLine(event.target.checked)} className="accent-violet-600" /> 2 Questions Per Line</label>
                     <label className="flex items-center gap-2 text-[10px] font-bold text-slate-700"><input type="checkbox" checked={longQuestionParts} onChange={event => setLongQuestionParts(event.target.checked)} className="accent-violet-600" /> Long Question Parts</label>
                  </div>

                  <div className="p-4 flex flex-col sm:flex-row gap-3">
                     <div className="relative flex-1">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input type="search" value={query} onChange={event => { setQuery(event.target.value); clearSearchResults(); }} onKeyDown={event => { if (event.key === 'Enter') findQuestions(); }} placeholder="Optional: find text in questions" className="w-full h-10 pl-9 pr-3 border border-slate-200 rounded-lg text-sm" />
                     </div>
                     <button type="button" onClick={findQuestions} disabled={loadingQuestions || !selectedType} className="px-7 h-10 bg-emerald-600 text-white rounded-lg font-black text-xs uppercase tracking-widest disabled:opacity-40 flex items-center justify-center gap-2"><Search size={14} /> {loadingQuestions ? 'Loading…' : 'Search'}</button>
                  </div>

                  <div className="px-4 py-2 flex items-center justify-between gap-3 text-xs font-bold text-slate-500">
                     <span>{remainingSearchResults.length} available from search</span>
                     <span>{checkedQuestionIds.length} checked · {selectedQuestions.length} already in paper</span>
                  </div>

                  <div className="max-h-[42vh] overflow-y-auto border-t border-slate-100 divide-y divide-slate-100">
                     {remainingSearchResults.map(question => {
                        const checked = checkedQuestionIds.includes(question.id);
                        const showEnglish = medium !== 'Urdu';
                        const showUrdu = medium !== 'English';
                        const displayedOptionCount = Math.max(
                           showEnglish ? question.options?.length || 0 : 0,
                           showUrdu ? question.optionsUrdu?.length || 0 : 0
                        );
                        return <label key={question.id} className={`flex items-start gap-3 p-4 cursor-pointer ${checked ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
                           <input type="checkbox" checked={checked} onChange={event => setCheckedQuestionIds(previous => event.target.checked ? [...previous, question.id] : previous.filter(id => id !== question.id))} className="mt-1 h-4 w-4 accent-indigo-600" />
                           <div className="flex-1 min-w-0">
                              {showEnglish && question.text
                                 ? <MathRenderer text={question.text} className="text-sm font-semibold text-slate-800" />
                                 : !showUrdu || !question.textUrdu ? <p className="text-sm font-semibold text-slate-800">Question text is not available in the selected medium.</p> : null}
                              {showUrdu && question.textUrdu && <MathRenderer text={question.textUrdu} dir="rtl" className="mt-1 text-sm text-slate-600 font-urdu" />}
                              {displayedOptionCount > 0 ? (
                                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 mt-2 text-xs text-slate-600">
                                    {Array.from({ length: displayedOptionCount }, (_, index) => (
                                       <div key={index} className="flex flex-wrap items-baseline gap-x-1.5">
                                          <span className="font-bold text-slate-500">({String.fromCharCode(65 + index)})</span>
                                          {showEnglish && question.options?.[index] && <MathRenderer text={question.options[index]} inline />}
                                          {showUrdu && question.optionsUrdu?.[index] && <MathRenderer text={question.optionsUrdu[index]} inline dir="rtl" className="font-urdu" />}
                                       </div>
                                    ))}
                                 </div>
                              ) : null}
                              <p className="mt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">{[question.chapter, question.topic || question.subtopic, question.source].filter(Boolean).join(' · ')}</p>
                           </div>
                        </label>;
                     })}
                     {!searchedQuestions.length && <div className="p-8 text-center text-sm text-slate-400">{loadingQuestions ? 'Loading question bank…' : 'Search to see questions for this type.'}</div>}
                     {!!searchedQuestions.length && !remainingSearchResults.length && <div className="p-6 text-center text-sm text-slate-500">All search results have already been added to the paper.</div>}
                  </div>
               </div>
                        </div>
                        <footer className="shrink-0 p-3 sm:p-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                           <p className="text-xs font-bold text-slate-500">{checkedQuestionIds.length} selected · {selectedQuestions.length} in paper</p>
                           <div className="flex flex-wrap justify-end gap-2">
                              <button type="button" onClick={() => setQuestionMenuOpen(false)} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-lg font-black text-[10px] uppercase tracking-widest">Close Menu</button>
                              <button type="button" onClick={randomSelectQuestions} disabled={!remainingSearchResults.length} className="px-5 py-2.5 bg-emerald-600 text-white rounded-lg font-black text-[10px] uppercase tracking-widest disabled:opacity-40 flex items-center gap-2"><Shuffle size={13} /> Random Select</button>
                              <button type="button" onClick={addCheckedQuestions} disabled={!checkedQuestionIds.length} className="px-5 py-2.5 bg-indigo-600 text-white rounded-lg font-black text-[10px] uppercase tracking-widest disabled:opacity-40 flex items-center gap-2"><Plus size={13} /> Add Questions</button>
                           </div>
                        </footer>
                     </section>
                  </div>
               )}
            </div>
         )}
      </div>
   );
};

const NumberField = ({ label, value, min, onChange }: { label: string; value: number; min: number; onChange: (value: number) => void }) => (
   <label className="text-[9px] font-black uppercase tracking-wide text-slate-500">{label}
      <input type="number" min={min} value={value} onChange={event => onChange(Math.max(min, parseInt(event.target.value, 10) || min))} className="mt-1 w-full h-9 px-2 border border-slate-200 rounded bg-white text-xs font-bold" />
   </label>
);

export default GeneratePaperMethod2;
