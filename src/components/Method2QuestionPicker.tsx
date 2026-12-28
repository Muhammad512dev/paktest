import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, Plus, Search, Shuffle, X } from 'lucide-react';
import { Chapter, Question, Subject } from '../types';
import MathRenderer from './MathRenderer';
import { CurriculumTopic } from './Method2ChaptersStep';

type Medium = 'English' | 'Urdu' | 'Bilingual';
type Coverage = 'SMART' | 'FULL';

export interface Method2QuestionSettings {
   questionType: string;
   sourceFilters: string[];
   medium: Medium;
   coverage: Coverage;
   requiredQuestions: number;
   marksPerQuestion: number;
   ignoreQuestions: number;
   blankLines: number;
   blankLineType: 'Line' | 'Box';
   questionsPerLine: boolean;
   longQuestionParts: boolean;
}

interface Method2QuestionPickerProps {
   syllabusName: string;
   className: string;
   subject: Subject;
   chapters: Chapter[];
   topics: CurriculumTopic[];
   selectedChapterIds: string[];
   selectedTopicIds: string[];
   questionTypes: any[];
   sources: string[];
   questions: Question[];
   existingQuestionIds: string[];
   loading: boolean;
   onToggleChapter: (chapter: Chapter) => void;
   onAdd: (questions: Question[], settings: Method2QuestionSettings) => void;
   onBack: () => void;
}

const normalizeType = (value: string) => {
   const type = String(value || '').toLowerCase().trim();
   if (type.includes('mcq') || type.includes('multiple choice')) return 'mcq';
   if (type.includes('short')) return 'short';
   if (type.includes('long')) return 'long';
   if (type.includes('blank')) return 'blank';
   if (type.includes('true') || type.includes('false')) return 'true_false';
   if (type.includes('match') || type.includes('column')) return 'match';
   return type;
};

const matchesMedium = (question: Question, medium: Medium) => {
   if (medium === 'Bilingual') return true;
   if (medium === 'English') return question.medium !== 'Urdu' && Boolean(question.text);
   return question.medium !== 'English' && Boolean(question.textUrdu || question.medium === 'Urdu');
};

const Method2QuestionPicker: React.FC<Method2QuestionPickerProps> = ({
   syllabusName, className, subject, chapters, topics, selectedChapterIds, selectedTopicIds,
   questionTypes, sources, questions, existingQuestionIds, loading, onToggleChapter, onAdd, onBack
}) => {
   const [questionType, setQuestionType] = useState('');
   const [sourceFilters, setSourceFilters] = useState<string[]>([]);
   const [sourcesOpen, setSourcesOpen] = useState(false);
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
   const [checkedIds, setCheckedIds] = useState<string[]>([]);
   const [message, setMessage] = useState('');
   const [subjectImageFailed, setSubjectImageFailed] = useState(false);

   useEffect(() => {
      if (!questionType && questionTypes.length) setQuestionType(questionTypes[0].id);
   }, [questionType, questionTypes]);

   useEffect(() => {
      setSourceFilters(previous => {
         if (previous.length) return previous.filter(source => sources.includes(source));
         return [...sources];
      });
   }, [sources]);

   const selectedType = questionTypes.find(type => type.id === questionType || type.name === questionType);
   const selectedChapters = useMemo(() => chapters.filter(chapter => selectedChapterIds.includes(chapter.id)), [chapters, selectedChapterIds]);
   const selectedTopics = useMemo(() => topics.filter(topic => selectedTopicIds.includes(topic.id)), [topics, selectedTopicIds]);
   const effectiveTopics = useMemo(() => coverage === 'SMART' ? selectedTopics.filter(topic => topic.isSmart) : selectedTopics, [coverage, selectedTopics]);
   const filteredQuestions = useMemo(() => {
      const term = query.trim().toLowerCase();
      const relevantChapterNames = selectedChapters.map(chapter => chapter.name.toLowerCase());
      const relevantTopicNames = effectiveTopics.map(topic => topic.name.toLowerCase());
      return questions.filter(question => {
         if (existingQuestionIds.includes(question.id)) return false;
         const typeMatches = !selectedType ||
            normalizeType(question.type) === normalizeType(selectedType.name) ||
            normalizeType(question.type) === normalizeType(selectedType.id);
         const chapterMatches = relevantChapterNames.length > 0 &&
            relevantChapterNames.some(name => name === question.chapter?.toLowerCase());
         const questionTopic = String(question.topic || question.subtopic || '').toLowerCase();
         const topicMatches = relevantTopicNames.length > 0 &&
            relevantTopicNames.some(name => name === questionTopic || name === question.subtopic?.toLowerCase());
         const questionSources = question.sources?.length ? question.sources : [question.source || ''];
         const sourceMatches = !sources.length ||
            (sourceFilters.length > 0 && (sourceFilters.length === sources.length ||
               sourceFilters.some(filter => questionSources.some(source => source.toLowerCase().includes(filter.toLowerCase())))));
         const textMatches = !term || question.text?.toLowerCase().includes(term) || question.textUrdu?.toLowerCase().includes(term);
         return typeMatches && chapterMatches && topicMatches && sourceMatches && textMatches && matchesMedium(question, medium);
      });
   }, [questions, existingQuestionIds, selectedType, selectedChapters, effectiveTopics, sources, sourceFilters, query, medium]);

   const clearResults = () => {
      setSearchedQuestions([]);
      setCheckedIds([]);
      setMessage('');
   };

   const search = () => {
      setSearchedQuestions(filteredQuestions);
      setCheckedIds([]);
      setMessage(filteredQuestions.length ? `${filteredQuestions.length} questions found.` : 'No questions match these filters.');
   };

   const settings: Method2QuestionSettings = {
      questionType: selectedType?.name || selectedType?.id || '',
      sourceFilters,
      medium,
      coverage,
      requiredQuestions,
      marksPerQuestion,
      ignoreQuestions,
      blankLines,
      blankLineType,
      questionsPerLine,
      longQuestionParts
   };

   const randomSelect = () => {
      if (!searchedQuestions.length) {
         setMessage('Search for questions first, then use Random Select.');
         return;
      }
      const shuffled = [...searchedQuestions];
      for (let index = shuffled.length - 1; index > 0; index -= 1) {
         const swapIndex = Math.floor(Math.random() * (index + 1));
         [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
      }
      const picked = shuffled.slice(ignoreQuestions, ignoreQuestions + requiredQuestions);
      if (!picked.length) {
         setMessage('The Ignore Questions value is greater than the number of matching questions.');
         return;
      }
      onAdd(picked, settings);
   };

   const addChecked = () => {
      const picked = searchedQuestions.filter(question => checkedIds.includes(question.id));
      if (!picked.length) {
         setMessage('Select at least one question from the search results.');
         return;
      }
      onAdd(picked, settings);
   };

   const groupedQuestions = useMemo(() => {
      const groups = new Map<string, Question[]>();
      searchedQuestions.forEach(question => {
         const topicName = question.topic || question.subtopic || 'Other questions';
         const group = groups.get(topicName) || [];
         group.push(question);
         groups.set(topicName, group);
      });
      return Array.from(groups.entries());
   }, [searchedQuestions]);

   return (
      <div className="fixed inset-0 z-50 flex flex-col bg-slate-100">
         <header className="flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-slate-900 to-indigo-950 px-4 py-3 text-white sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
               <button type="button" onClick={onBack} aria-label="Back to chapters" className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white"><ArrowLeft size={18} /></button>
               <div className="min-w-0">
                  <h1 className="truncate text-sm font-black sm:text-lg">Select Your Questions Here.... {className} - {subject.name}</h1>
                  <p className="truncate text-[10px] font-bold text-indigo-200">{syllabusName} › {className} › {subject.name}</p>
               </div>
            </div>
            <button type="button" onClick={onBack} aria-label="Close question picker" className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white"><X size={20} /></button>
         </header>

         <main className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[270px_minmax(0,1fr)] lg:overflow-hidden">
            <aside className="border-b border-slate-200 bg-white p-4 lg:overflow-y-auto lg:border-b-0 lg:border-r">
               <div className="mb-4 flex items-center gap-3">
                  <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-indigo-50 text-indigo-600">
                     {subject.logo && !subjectImageFailed
                        ? <img src={subject.logo} alt="" className="h-full w-full object-contain" onError={() => setSubjectImageFailed(true)} />
                        : <BookOpen size={28} />}
                  </div>
                  <div><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Selected Subject</p><p className="font-black text-slate-900">{subject.name}</p></div>
               </div>
               <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-600">Selected Chapters</h2>
               <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1">
                  {selectedChapters.map(chapter => (
                     <label key={chapter.id} className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 p-2 text-xs font-semibold text-slate-700">
                        <input type="checkbox" checked onChange={() => onToggleChapter(chapter)} className="mt-0.5 h-3.5 w-3.5 accent-indigo-600" />
                        <span>{chapter.name}</span>
                     </label>
                  ))}
               </div>
            </aside>

            <section className="flex min-h-0 flex-col lg:overflow-y-auto">
               <div className="shrink-0 border-b border-slate-200 bg-white">
                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
                     <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Select Question Type
                        <select value={questionType} onChange={event => { setQuestionType(event.target.value); clearResults(); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold normal-case tracking-normal">
                           {questionTypes.map(type => {
                              const count = questions.filter(question =>
                                 normalizeType(question.type) === normalizeType(type.name) ||
                                 normalizeType(question.type) === normalizeType(type.id)
                              ).length;
                              return <option key={type.id} value={type.id}>{type.name}{type.instructionUrdu ? ` · ${type.instructionUrdu}` : ''} ({count})</option>;
                           })}
                        </select>
                     </label>
                     <div className="relative">
                        <span className="mb-1 block text-[10px] font-black uppercase tracking-widest text-slate-500">Question Source</span>
                        <button type="button" onClick={() => setSourcesOpen(open => !open)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-bold">
                           {sourceFilters.length === sources.length ? `All selected (${sources.length})` : sourceFilters.length ? `Selected (${sourceFilters.length})` : 'None selected'}
                        </button>
                        {sourcesOpen && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                           <label className="mb-2 flex items-center gap-2 text-xs font-bold">
                              <input type="checkbox" checked={sourceFilters.length === sources.length} onChange={event => { setSourceFilters(event.target.checked ? [...sources] : []); clearResults(); }} className="accent-indigo-600" /> Select all
                           </label>
                           {sources.map(source => <label key={source} className="flex items-center gap-2 py-1 text-xs font-semibold">
                              <input type="checkbox" checked={sourceFilters.includes(source)} onChange={event => { setSourceFilters(previous => event.target.checked ? [...previous, source] : previous.filter(item => item !== source)); clearResults(); }} className="accent-indigo-600" /> {source}
                           </label>)}
                           {!sources.length && <p className="text-xs text-slate-400">No question sources are configured.</p>}
                        </div>}
                     </div>
                     <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">Medium
                        <select value={medium} onChange={event => { setMedium(event.target.value as Medium); clearResults(); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold normal-case tracking-normal">
                           <option value="Bilingual">Dual Medium</option><option value="English">English</option><option value="Urdu">Urdu</option>
                        </select>
                     </label>
                     <button type="button" onClick={search} disabled={loading || !questionTypes.length} className="mt-auto flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 text-xs font-black uppercase tracking-widest text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50">
                        <Search size={14} /> {loading ? 'Loading…' : 'Search'}
                     </button>
                  </div>

                  <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                     <span className="text-xs font-black text-amber-900">Syllabus Coverage</span>
                     <div className="flex gap-4 text-xs font-bold text-slate-700">
                        {(['SMART', 'FULL'] as Coverage[]).map(value => <label key={value} className="flex cursor-pointer items-center gap-1.5">
                           <input type="radio" name="method2-coverage" checked={coverage === value} onChange={() => { setCoverage(value); clearResults(); }} className="accent-indigo-600" />
                           {value === 'SMART' ? 'Smart Syllabus' : 'Full Syllabus'}
                        </label>)}
                     </div>
                     <span className="text-[10px] font-semibold text-amber-800">{coverage === 'SMART' ? `${effectiveTopics.length} smart topics` : `${selectedTopics.length} selected topics`}</span>
                  </div>
                  {coverage === 'SMART' && !effectiveTopics.length && (
                     <p role="status" className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        No selected topics are marked Smart Syllabus yet. Mark topics in Curriculum Manager or switch to Full Syllabus.
                     </p>
                  )}

                  <div className="grid grid-cols-2 gap-2 px-4 pb-3 sm:grid-cols-4 xl:grid-cols-7">
                     <NumberField label="Required Questions *" value={requiredQuestions} min={1} onChange={setRequiredQuestions} />
                     <NumberField label="Each Q Marks *" value={marksPerQuestion} min={1} onChange={setMarksPerQuestion} />
                     <NumberField label="Ignore Questions" value={ignoreQuestions} min={0} onChange={setIgnoreQuestions} />
                     <NumberField label="Blank Lines" value={blankLines} min={0} onChange={setBlankLines} />
                     <label className="text-[9px] font-black uppercase tracking-wide text-slate-500">Blank Line Type
                        <select value={blankLineType} onChange={event => setBlankLineType(event.target.value as 'Line' | 'Box')} className="mt-1 h-9 w-full rounded border border-slate-200 bg-white px-2 text-xs font-bold normal-case">
                           <option value="Line">1 Line</option><option value="Box">Box</option>
                        </select>
                     </label>
                     <label className="flex items-center gap-2 text-[10px] font-bold text-slate-700"><input type="checkbox" checked={questionsPerLine} onChange={event => setQuestionsPerLine(event.target.checked)} className="accent-indigo-600" /> 2 Questions Per Line</label>
                     <label className="flex items-center gap-2 text-[10px] font-bold text-slate-700"><input type="checkbox" checked={longQuestionParts} onChange={event => setLongQuestionParts(event.target.checked)} className="accent-indigo-600" /> Long Questions Parts</label>
                  </div>

                  <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 p-4 sm:flex-row">
                     <input type="search" value={query} onChange={event => { setQuery(event.target.value); clearResults(); }} onKeyDown={event => { if (event.key === 'Enter') search(); }} placeholder="Optional: search question text" className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm" />
                     <span className="self-center text-xs font-black text-slate-600">Selected Questions {checkedIds.length} / {searchedQuestions.length}</span>
                  </div>
                  {message && <p role="status" className="px-4 pb-3 text-xs font-semibold text-slate-600">{message}</p>}
               </div>

               <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto bg-white">
                  {!searchedQuestions.length && <div className="p-10 text-center text-sm font-semibold text-slate-400">Set filters, then press Search to view matching questions.</div>}
                  {groupedQuestions.map(([topicName, group], groupIndex) => {
                     const chapterName = String(group[0].chapter || '').toLowerCase();
                     const topic = topics.find(item =>
                        item.name.toLowerCase() === topicName.toLowerCase() &&
                        chapters.find(chapter => chapter.id === item.chapterId)?.name.toLowerCase() === chapterName
                     );
                     const smart = Boolean(topic?.isSmart);
                     return <section key={`${topicName}-${groupIndex}`}>
                        <header className="sticky top-0 z-10 bg-indigo-950 px-4 py-2 text-xs font-black uppercase tracking-wide text-white">
                           {group[0].chapter || 'Chapter'} · {topicName}{smart ? ' (SMART)' : ''}
                        </header>
                        {group.map((question, index) => {
                           const checked = checkedIds.includes(question.id);
                           const optionCount = Math.max(question.options?.length || 0, question.optionsUrdu?.length || 0);
                           return <label key={question.id} className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-3 border-b border-slate-100 p-4 transition-colors ${medium === 'Bilingual' ? 'sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]' : 'sm:grid-cols-[auto_minmax(0,1fr)]'} ${checked ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}>
                              <input type="checkbox" checked={checked} onChange={event => setCheckedIds(previous => event.target.checked ? [...previous, question.id] : previous.filter(id => id !== question.id))} className="mt-1 h-4 w-4 accent-emerald-600" />
                              <div className="min-w-0">
                                 <div className="mb-1 flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] font-black text-slate-400">Q{searchedQuestions.findIndex(item => item.id === question.id) + 1}</span>
                                    <span className={`rounded px-1.5 py-0.5 text-[9px] font-black ${/exercise/i.test(question.source) ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{question.source || 'Other'}</span>
                                 </div>
                                 {medium === 'Urdu'
                                    ? <MathRenderer text={question.textUrdu || 'اردو ترجمہ دستیاب نہیں'} dir="rtl" className="font-urdu text-sm text-slate-700" />
                                    : <MathRenderer text={question.text} className="text-sm font-semibold text-slate-800" />}
                                 {medium !== 'Urdu' && optionCount > 0 && <div className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
                                    {Array.from({ length: optionCount }, (_, optionIndex) => <div key={optionIndex}><b>({String.fromCharCode(65 + optionIndex)})</b> {question.options?.[optionIndex] && <MathRenderer text={question.options[optionIndex]} inline />}</div>)}
                                 </div>}
                                 {medium === 'Urdu' && !!question.optionsUrdu?.length && <div dir="rtl" className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-right text-xs text-slate-600 sm:grid-cols-2">
                                    {question.optionsUrdu.map((option, optionIndex) => <div key={optionIndex}><b>({String.fromCharCode(65 + optionIndex)})</b> <MathRenderer text={option} inline dir="rtl" className="font-urdu" /></div>)}
                                 </div>}
                              </div>
                              {medium === 'Bilingual' && <div className="min-w-0 sm:border-l sm:border-slate-100 sm:pl-4" dir="rtl">
                                 <MathRenderer text={question.textUrdu || 'اردو ترجمہ دستیاب نہیں'} dir="rtl" className="font-urdu text-sm text-slate-700" />
                                 {!!question.optionsUrdu?.length && <div className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
                                    {question.optionsUrdu.map((option, optionIndex) => <div key={optionIndex}><b>({String.fromCharCode(65 + optionIndex)})</b> <MathRenderer text={option} inline dir="rtl" className="font-urdu" /></div>)}
                                 </div>}
                              </div>}
                           </label>;
                        })}
                     </section>;
                  })}
               </div>

               <footer className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-white p-3 sm:flex-row sm:justify-end sm:p-4">
                  <button type="button" onClick={randomSelect} disabled={!searchedQuestions.length} className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-xs font-black uppercase tracking-widest text-white hover:bg-emerald-700 disabled:opacity-40"><Shuffle size={14} /> Random Select ›</button>
                  <button type="button" onClick={addChecked} disabled={!checkedIds.length} className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-xs font-black uppercase tracking-widest text-white hover:bg-blue-700 disabled:opacity-40"><Plus size={14} /> Add Questions ›</button>
               </footer>
            </section>
         </main>
      </div>
   );
};

const NumberField = ({ label, value, min, onChange }: { label: string; value: number; min: number; onChange: (value: number) => void }) => (
   <label className="text-[9px] font-black uppercase tracking-wide text-slate-500">{label}
      <input type="number" min={min} value={value} onChange={event => onChange(Math.max(min, parseInt(event.target.value, 10) || min))} className="mt-1 h-9 w-full rounded border border-slate-200 bg-white px-2 text-xs font-bold" />
   </label>
);

export default Method2QuestionPicker;
