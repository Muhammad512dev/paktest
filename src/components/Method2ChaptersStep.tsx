import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Chapter, Syllabus, ClassLevel, Subject } from '../types';
import { Method2BreadcrumbItem } from './Method2SelectionStep';

export interface CurriculumTopic {
   id: string;
   name: string;
   chapterId: string;
   isSmart?: boolean;
}

interface Method2ChaptersStepProps {
   syllabus?: Syllabus;
   grade?: ClassLevel;
   subject?: Subject;
   chapters: Chapter[];
   topics: CurriculumTopic[];
   selectedChapterIds: string[];
   selectedTopicIds: string[];
   onToggleChapter: (chapter: Chapter) => void;
   onToggleTopic: (chapter: Chapter, topic: CurriculumTopic) => void;
   onSelectAll: () => void;
   onNext: () => void;
   onBackToSyllabus: () => void;
   onBackToClass: () => void;
   onBackToSubject: () => void;
}

const Method2ChaptersStep: React.FC<Method2ChaptersStepProps> = ({
   syllabus, grade, subject, chapters, topics, selectedChapterIds, selectedTopicIds,
   onToggleChapter, onToggleTopic, onSelectAll, onNext, onBackToSyllabus, onBackToClass, onBackToSubject
}) => {
   const breadcrumbs: Method2BreadcrumbItem[] = [
      { label: syllabus?.name || 'Syllabus', onClick: onBackToSyllabus },
      { label: grade?.name || 'Class', onClick: onBackToClass },
      { label: subject?.name || 'Subject', onClick: onBackToSubject }
   ];
   const hasSelection = selectedChapterIds.length > 0 && selectedTopicIds.length > 0;

   return (
      <section className="pb-24">
         <nav aria-label="Selection breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
            {breadcrumbs.map((item, index) => (
               <React.Fragment key={item.label}>
                  {index > 0 && <span aria-hidden="true">›</span>}
                  <button type="button" onClick={item.onClick} className={index === 2 ? 'text-slate-800' : 'hover:text-indigo-700'}>{item.label}</button>
               </React.Fragment>
            ))}
         </nav>
         <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
               <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">Select Chapters &amp; Topics</h1>
               <p className="mt-1 text-sm text-slate-500">Choose chapters and topics for your question search.</p>
            </div>
            <button type="button" onClick={onSelectAll} className="inline-flex items-center gap-2 self-start rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-xs font-black uppercase tracking-wide text-indigo-700 shadow-sm hover:bg-indigo-50 sm:self-auto">
               <Check size={15} /> Select All Chapters
            </button>
         </div>

         {chapters.length ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
               {chapters.map((chapter, index) => {
                  const chapterTopics = topics.filter(topic => topic.chapterId === chapter.id);
                  const checkedCount = chapterTopics.filter(topic => selectedTopicIds.includes(topic.id)).length;
                  const fullySelected = chapterTopics.length
                     ? checkedCount === chapterTopics.length
                     : selectedChapterIds.includes(chapter.id);
                  const partiallySelected = checkedCount > 0 && checkedCount < chapterTopics.length;
                  return (
                     <article key={chapter.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <label className="flex cursor-pointer items-start gap-3 border-b border-slate-100 bg-slate-50 p-4">
                           <input
                              type="checkbox"
                              checked={fullySelected}
                              ref={element => { if (element) element.indeterminate = partiallySelected; }}
                              onChange={() => onToggleChapter(chapter)}
                              className="mt-0.5 h-4 w-4 accent-indigo-600"
                           />
                           <span className="min-w-0 flex-1 text-sm font-black uppercase leading-snug text-slate-900">
                              <span className="mr-1 text-indigo-700">CHAP {index + 1}:</span>{chapter.name}
                           </span>
                           <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-bold text-slate-500">{checkedCount}/{chapterTopics.length}</span>
                        </label>
                        <div className="space-y-1 p-3 sm:p-4">
                           {chapterTopics.length ? chapterTopics.map(topic => {
                              const smart = Boolean(topic.isSmart);
                              return (
                                 <label key={topic.id} className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${selectedTopicIds.includes(topic.id) ? 'bg-indigo-50' : 'hover:bg-slate-50'} ${smart ? 'text-emerald-700' : 'text-slate-700'}`}>
                                    <input type="checkbox" checked={selectedTopicIds.includes(topic.id)} onChange={() => onToggleTopic(chapter, topic)} className="mt-0.5 h-3.5 w-3.5 accent-indigo-600" />
                                    <span className="leading-relaxed">{topic.name.toUpperCase()}{smart && <span className="ml-1 font-black text-emerald-700">(SMART)</span>}</span>
                                 </label>
                              );
                           }) : <p className="px-2 py-3 text-xs text-slate-400">No topics have been added to this chapter.</p>}
                        </div>
                     </article>
                  );
               })}
            </div>
         ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm font-semibold text-slate-500">No chapters are available for this subject yet.</div>
         )}

         <div className="fixed bottom-5 right-5 z-30 flex flex-col items-end gap-2 sm:bottom-8 sm:right-8">
            {!hasSelection && <span className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white shadow-lg">Pehle chapter select karein</span>}
            <button type="button" aria-label="Next: select questions" onClick={onNext} disabled={!hasSelection} className="grid h-14 w-14 place-items-center rounded-full bg-blue-600 text-white shadow-xl transition hover:scale-105 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
               <ArrowRight size={25} />
            </button>
         </div>
      </section>
   );
};

export default Method2ChaptersStep;
