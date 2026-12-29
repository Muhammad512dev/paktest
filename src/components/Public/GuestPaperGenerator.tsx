import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, Loader2, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  generateGuestPaper,
  getGuestPaperOptions,
  getGuestQuestions,
  GuestApiError,
  GuestPaper,
  GuestPaperAccess,
  GuestQuestion,
  startGuestPaperSession
} from '../../services/guestPaperService';

const GuestPaperGenerator: React.FC = () => {
  const [sessionToken, setSessionToken] = useState('');
  const [access, setAccess] = useState<GuestPaperAccess | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [classLevel, setClassLevel] = useState('');
  const [subject, setSubject] = useState('');
  const [title, setTitle] = useState('Practice Examination');
  const [questions, setQuestions] = useState<GuestQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [paper, setPaper] = useState<GuestPaper | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const session = await startGuestPaperSession();
        const options = await getGuestPaperOptions(session.token);
        if (!active) return;
        setSessionToken(session.token);
        setAccess(session.access);
        setClasses(options.classes);
        setSubjects(options.subjects);
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Could not open the guest generator.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    initialize();
    return () => { active = false; };
  }, []);

  const canGenerate = Boolean(
    access &&
    access.tokenBalance >= access.tokensPerPaper &&
    access.papersRemainingToday > 0
  );

  const selectedQuestions = useMemo(
    () => questions.filter(question => selectedIds.has(question.id)),
    [questions, selectedIds]
  );

  const loadQuestions = async () => {
    if (!sessionToken || !classLevel || !subject) return;
    setIsLoadingQuestions(true);
    setError('');
    setPaper(null);
    setSelectedIds(new Set());
    try {
      setQuestions(await getGuestQuestions(sessionToken, classLevel, subject));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load question-bank questions.');
    } finally {
      setIsLoadingQuestions(false);
    }
  };

  const toggleQuestion = (id: string) => {
    setSelectedIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 60) next.add(id);
      return next;
    });
  };

  const createPaper = async () => {
    if (!sessionToken || !canGenerate || selectedIds.size === 0) return;
    setIsGenerating(true);
    setError('');
    try {
      const generated = await generateGuestPaper(sessionToken, title, Array.from(selectedIds));
      setPaper(generated);
      setAccess(current => current ? {
        ...current,
        tokenBalance: generated.tokenBalance,
        papersGeneratedToday: current.papersGeneratedToday + 1,
        papersRemainingToday: generated.papersRemainingToday
      } : current);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not generate the paper.');
      if (requestError instanceof GuestApiError && requestError.status === 403) {
        localStorage.removeItem('guest_paper_session');
      }
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #guest-paper-print, #guest-paper-print * { visibility: visible !important; }
          #guest-paper-print { position: absolute; inset: 0; width: 100%; padding: 0; background: white; }
        }
      `}</style>
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 rounded-3xl bg-gradient-to-br from-indigo-700 to-violet-700 p-6 text-white shadow-xl sm:p-8">
          <div className="flex items-center gap-3">
            <BookOpen size={28} />
            <div>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-indigo-200">No account required</p>
              <h1 className="mt-1 text-2xl font-black sm:text-3xl">Guest Question-Bank Paper</h1>
            </div>
          </div>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-indigo-100">
            Choose questions from the public bank, then print or save your paper as a PDF. Guest papers are not stored in an account.
          </p>
        </header>

        {access && (
          <section className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950 sm:flex-row sm:items-start">
            <AlertCircle size={20} className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-black">Rewarded ads are not configured yet</p>
              <p className="mt-1 text-sm leading-6">
                You currently have {access.tokenBalance} tokens. A paper costs {access.tokensPerPaper} tokens; a completed rewarded ad will add {access.tokensPerAd} tokens once Google Ad Manager server-side verification is configured.
                {' '}This IP has {access.papersRemainingToday} of {access.dailyLimit} guest papers remaining today.
              </p>
              <p className="mt-2 text-sm font-bold">
                {canGenerate
                  ? 'You can generate with your existing tokens.'
                  : 'Generation is disabled until you have enough verified tokens and a daily paper slot.'}
              </p>
            </div>
          </section>
        )}

        {error && (
          <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center gap-3 rounded-2xl bg-white p-12 text-slate-500">
            <Loader2 className="animate-spin" /> Starting a secure guest session…
          </div>
        ) : (
          <>
            <section className="mb-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
              <label className="text-sm font-bold text-slate-700">
                Class
                <select value={classLevel} onChange={event => setClassLevel(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3">
                  <option value="">Choose class</option>
                  {classes.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="text-sm font-bold text-slate-700">
                Subject
                <select value={subject} onChange={event => setSubject(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3">
                  <option value="">Choose subject</option>
                  {subjects.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="text-sm font-bold text-slate-700 sm:col-span-2">
                Paper title
                <input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} className="mt-2 w-full rounded-xl border border-slate-300 p-3" />
              </label>
              <div className="sm:col-span-2">
                <button type="button" onClick={loadQuestions} disabled={!classLevel || !subject || !canGenerate || isLoadingQuestions} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-black text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                  {isLoadingQuestions ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                  Load question bank
                </button>
              </div>
            </section>

            {questions.length > 0 && !paper && (
              <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-black text-slate-900">Select questions</h2>
                    <p className="text-sm text-slate-500">{questions.length} available; select up to 60. Selected: {selectedIds.size}.</p>
                  </div>
                  <button type="button" onClick={createPaper} disabled={!canGenerate || selectedIds.size === 0 || isGenerating} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-black text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
                    {isGenerating && <Loader2 size={16} className="animate-spin" />}
                    Generate paper (10 tokens)
                  </button>
                </div>
                <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto">
                  {questions.map(question => (
                    <label key={question.id} className="flex cursor-pointer gap-3 p-4 hover:bg-slate-50">
                      <input type="checkbox" checked={selectedIds.has(question.id)} disabled={!selectedIds.has(question.id) && selectedIds.size >= 60} onChange={() => toggleQuestion(question.id)} className="mt-1 h-4 w-4 accent-indigo-600" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-black uppercase tracking-wide text-indigo-700">{question.type} · {question.marks} mark{question.marks === 1 ? '' : 's'}{question.chapter ? ` · ${question.chapter}` : ''}</span>
                        <span className="mt-1 block text-sm font-semibold text-slate-800">{question.text}</span>
                        {question.textUrdu && <span dir="rtl" className="mt-1 block text-sm text-slate-600">{question.textUrdu}</span>}
                        {question.options?.length > 0 && <span className="mt-2 block text-xs text-slate-500">{question.options.join(' | ')}</span>}
                        {question.imageUrl && <img src={question.imageUrl} alt="" className="mt-2 max-h-32 max-w-full object-contain" />}
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            )}

            {paper && (
              <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="guest-print-hidden flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-700">
                    <ShieldCheck size={18} /> Paper generated. It is not saved to an account.
                  </div>
                  <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-black text-white hover:bg-indigo-700">
                    <Printer size={16} /> Print / Save PDF
                  </button>
                </div>
                <article id="guest-paper-print" className="mx-auto max-w-3xl p-6 sm:p-10">
                  <div className="border-b-2 border-slate-900 pb-4 text-center">
                    <h2 className="text-2xl font-black text-slate-950">{paper.title}</h2>
                    <p className="mt-2 font-bold text-slate-700">{paper.classLevel} · {paper.subject}</p>
                    <p className="mt-1 text-sm text-slate-600">{paper.questions.length} questions · {paper.totalMarks} marks</p>
                  </div>
                  <ol className="mt-6 list-decimal space-y-5 pl-6">
                    {paper.questions.map(question => (
                      <li key={question.id} className="break-inside-avoid pl-1">
                        <p className="font-semibold text-slate-900">{question.text}</p>
                        {question.textUrdu && <p dir="rtl" className="mt-1 text-slate-700">{question.textUrdu}</p>}
                        {question.options?.length > 0 && <p className="mt-2 text-sm text-slate-700">{question.options.join('     ')}</p>}
                      </li>
                    ))}
                  </ol>
                </article>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default GuestPaperGenerator;
