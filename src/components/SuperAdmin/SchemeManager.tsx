import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus, Trash2, Save, Globe, School, BookOpen, ChevronDown, ChevronUp,
  Layers, Hash, CheckCircle2, Edit3, X, AlertCircle, GraduationCap, Settings2, Copy
} from 'lucide-react';
import { UserRole, User, PairingScheme, SchemeSectionDef, SchemePart, SchemeChapterRule, Topic } from '../../types';
import { getSyllabuses, getClasses, getSubjects, getChapters, getTopics, getSchemes, createScheme, updateScheme, deleteScheme, getQuestionTypeCounts, getQuestionTopicCounts } from '../../services/dataService';

interface SchemeManagerProps {
  user: User;
}

const emptySection = (idx: number): SchemeSectionDef => ({
  id: `sec_${Date.now()}_${idx}`,
  type: 'MCQ',
  title: `Q-${idx + 1}`,
  totalCount: 10,
  selectCount: 10,
  marksPerQuestion: 1,
  sectionRole: 'OBJECTIVE',
  questionNumber: idx + 1,
  hasParts: false,
  hasInternalChoice: false,
  parts: [],
  chapterDistribution: [],
  isCompulsory: false,
  instructionUrdu: ''
});

const roleForType = (type: string): SchemeSectionDef['sectionRole'] => {
  const normalized = type.toLowerCase();
  if (['long', 'essay', 'story', 'paragraph', 'letter', 'application', 'composition', 'writing', 'translation'].some(term => normalized.includes(term))) return 'LONG_QUESTION';
  if (normalized.includes('short') || normalized === 'sq') return 'SHORT_GROUP';
  return 'OBJECTIVE';
};

const emptyPart = (label: string): SchemePart => ({
  label,
  chapter: '',
  count: 1,
  marks: 4,
  instruction: ''
});

const emptyRule = (): SchemeChapterRule => ({
  chapters: [],
  count: 1,
  topicSelections: []
});

const PART_LABELS = ['a', 'b', 'c', 'd', 'e'];
const normalizeChapterName = (name: string) => name.toLowerCase().trim().replace(/^(?:chapter\s*)?\d+\s*[:.)-]?\s*/, '');

export default function SchemeManager({ user }: SchemeManagerProps) {
  const [syllabuses, setSyllabuses] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [chapters, setChapters] = useState<any[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [questionBankTopics, setQuestionBankTopics] = useState<{ chapter: string; topic: string; count: number }[]>([]);
  const [questionBankTopicsError, setQuestionBankTopicsError] = useState('');
  const [questionBankTopicsLoading, setQuestionBankTopicsLoading] = useState(false);
  const [schemes, setSchemes] = useState<PairingScheme[]>([]);
  const [questionTypeCounts, setQuestionTypeCounts] = useState<{ type: string; count: number }[]>([]);
  const [questionTypeCountsLoading, setQuestionTypeCountsLoading] = useState(false);
  const [questionTypeCountsError, setQuestionTypeCountsError] = useState('');
  const [loading, setLoading] = useState(true);

  const [filterSyllabus, setFilterSyllabus] = useState('');
  const [filterClass, setFilterClass] = useState('');
  const [filterSubject, setFilterSubject] = useState('');

  const [editingScheme, setEditingScheme] = useState<Partial<PairingScheme> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  const [expandedRuleChapter, setExpandedRuleChapter] = useState<string | null>(null);

  const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const results = await Promise.allSettled([
          getSyllabuses().catch(() => []),
          getClasses().catch(() => []),
          getSubjects().catch(() => []),
          getChapters().catch(() => []),
          getTopics().catch(() => []),
          getSchemes({ includeGlobal: true }).catch(() => [])
        ]);
        setSyllabuses(results[0].status === 'fulfilled' ? (results[0].value || []) : []);
        setClasses(results[1].status === 'fulfilled' ? (results[1].value || []) : []);
        setSubjects(results[2].status === 'fulfilled' ? (results[2].value || []) : []);
        setChapters(results[3].status === 'fulfilled' ? (results[3].value || []) : []);
        setTopics(results[4].status === 'fulfilled' ? (results[4].value || []) : []);
        setSchemes(results[5].status === 'fulfilled' ? (results[5].value || []) : []);
      } catch (e) {
        console.error('Failed to load schemes/curriculum:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const classLevel = classes.find(c => c.id === editingScheme?.classId)?.name;
    const subject = subjects.find(s => s.id === editingScheme?.subjectId)?.name;
    if (!classLevel || !subject) {
      setQuestionTypeCounts([]);
      setQuestionTypeCountsError('');
      setQuestionTypeCountsLoading(false);
      setQuestionBankTopics([]);
      setQuestionBankTopicsError('');
      setQuestionBankTopicsLoading(false);
      return;
    }

    let active = true;
    setQuestionTypeCounts([]);
    setQuestionBankTopics([]);
    setQuestionTypeCountsLoading(true);
    setQuestionBankTopicsLoading(true);
    setQuestionTypeCountsError('');
    setQuestionBankTopicsError('');
    Promise.allSettled([
      getQuestionTypeCounts({ classLevel, subject }),
      getQuestionTopicCounts({ classLevel, subject })
    ])
      .then(([typeResult, topicResult]) => {
        if (!active) return;
        if (typeResult.status === 'fulfilled') {
          setQuestionTypeCounts(typeResult.value.filter(item => item.count > 0));
        } else {
          console.error('Failed to load available question type counts:', typeResult.reason);
          setQuestionTypeCountsError('Could not load question types from the Question Bank.');
        }
        if (topicResult.status === 'fulfilled') {
          setQuestionBankTopics(topicResult.value.filter(item => item.chapter && item.topic && item.count > 0));
        } else {
          console.error('Failed to load Question Bank topics:', topicResult.reason);
          setQuestionBankTopicsError('Could not load topic names from the Question Bank.');
        }
      })
      .finally(() => {
        if (active) {
          setQuestionTypeCountsLoading(false);
          setQuestionBankTopicsLoading(false);
        }
      });

    return () => { active = false; };
  }, [classes, subjects, editingScheme?.classId, editingScheme?.subjectId]);

  const filteredClasses = useMemo(() => classes.filter(c => !filterSyllabus || c.syllabusId === filterSyllabus), [classes, filterSyllabus]);
  const filteredSubjects = useMemo(() => subjects.filter(s => !filterClass || s.classId === filterClass), [subjects, filterClass]);

  const editorChapters = useMemo(() =>
    chapters.filter(c => editingScheme?.subjectId && c.subjectId === editingScheme.subjectId),
    [chapters, editingScheme?.subjectId]);

  const visibleSchemes = useMemo(() => schemes.filter(s => {
    if (filterSyllabus && s.syllabusId !== filterSyllabus) return false;
    if (filterClass && s.classId !== filterClass) return false;
    if (filterSubject && s.subjectId !== filterSubject) return false;
    return true;
  }), [schemes, filterSyllabus, filterClass, filterSubject]);

  const startNew = () => {
    setEditingScheme({
      name: '', syllabusId: filterSyllabus || '', classId: filterClass || '',
      subjectId: filterSubject || '', schemeVersion: 'NEW', totalMarks: 75, durationMin: 150,
      attemptLongQuestions: 3, structure: [emptySection(0)], isGlobal: isSuperAdmin, createdBy: user.id,
    });
    setExpandedSection(null);
  };

  const startEdit = (scheme: PairingScheme) => {
    const copy = JSON.parse(JSON.stringify(scheme));
    copy.schemeVersion = copy.schemeVersion || 'OLD';
    copy.structure = (copy.structure || []).map((section: SchemeSectionDef, index: number) => ({
      ...section,
      sectionRole: section.sectionRole || roleForType(section.type),
      questionNumber: section.questionNumber || index + 1,
      hasInternalChoice: Boolean(section.hasInternalChoice)
    }));
    setEditingScheme(copy);
    setExpandedSection(null);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this pairing scheme?')) return;
    await deleteScheme(id);
    setSchemes(prev => prev.filter(s => s.id !== id));
  };

  const handleSave = async () => {
    if (!editingScheme?.name || !editingScheme.syllabusId || !editingScheme.classId || !editingScheme.subjectId) {
      alert('Please fill in Scheme Name, Board, Class, and Subject.'); return;
    }
    setIsSaving(true);
    try {
      const payload = { name: editingScheme.name!, syllabusId: editingScheme.syllabusId!, classId: editingScheme.classId!, subjectId: editingScheme.subjectId!, schemeVersion: editingScheme.schemeVersion || 'OLD', totalMarks: editingScheme.totalMarks || 0, durationMin: editingScheme.durationMin || 180, attemptLongQuestions: editingScheme.attemptLongQuestions, compulsoryQuestionNumber: editingScheme.compulsoryQuestionNumber, structure: editingScheme.structure || [], isGlobal: editingScheme.isGlobal || false, createdBy: user.id };
      let saved: PairingScheme;
      if (editingScheme.id) { saved = await updateScheme(editingScheme.id, payload); setSchemes(prev => prev.map(s => s.id === saved.id ? saved : s)); }
      else { saved = await createScheme(payload); setSchemes(prev => [saved, ...prev]); }
      setEditingScheme(null);
    } catch (e: any) { alert(e.message || 'Failed to save scheme'); }
    finally { setIsSaving(false); }
  };

  const updateSection = (idx: number, updates: Partial<SchemeSectionDef>) => {
    setEditingScheme(prev => { const s = [...(prev?.structure || [])]; s[idx] = { ...s[idx], ...updates }; return { ...prev, structure: s }; });
  };
  const addSection = () => {
    setEditingScheme(prev => { const s = [...(prev?.structure || [])]; const n = emptySection(s.length); setExpandedSection(n.id); return { ...prev, structure: [...s, n] }; });
  };
  const removeSection = (idx: number) => {
    setEditingScheme(prev => { const s = [...(prev?.structure || [])]; s.splice(idx, 1); return { ...prev, structure: s }; });
  };
  const addPart = (idx: number) => {
    const sec = editingScheme?.structure?.[idx]; if (!sec) return;
    const nextLabel = PART_LABELS[(sec.parts || []).length] || String.fromCharCode(97 + (sec.parts || []).length);
    updateSection(idx, { parts: [...(sec.parts || []), emptyPart(nextLabel)] });
  };
  const updatePart = (si: number, pi: number, u: Partial<SchemePart>) => {
    const p = [...(editingScheme?.structure?.[si]?.parts || [])]; p[pi] = { ...p[pi], ...u }; updateSection(si, { parts: p });
  };
  const removePart = (si: number, pi: number) => {
    const p = [...(editingScheme?.structure?.[si]?.parts || [])]; p.splice(pi, 1); updateSection(si, { parts: p });
  };
  const addChapterRule = (si: number) => updateSection(si, { chapterDistribution: [...(editingScheme?.structure?.[si]?.chapterDistribution || []), emptyRule()] });
  const updateChapterRule = (si: number, ri: number, u: Partial<SchemeChapterRule>) => {
    const d = [...(editingScheme?.structure?.[si]?.chapterDistribution || [])]; d[ri] = { ...d[ri], ...u }; updateSection(si, { chapterDistribution: d });
  };
  const removeChapterRule = (si: number, ri: number) => {
    const d = [...(editingScheme?.structure?.[si]?.chapterDistribution || [])]; d.splice(ri, 1); updateSection(si, { chapterDistribution: d });
  };

  const totalSchemeMarks = useMemo(() => (editingScheme?.structure || []).reduce((acc, sec) => {
    if (sec.hasParts) return acc + (sec.parts || []).reduce((a, p) => a + p.marks, 0);
    return acc + sec.selectCount * sec.marksPerQuestion;
  }, 0), [editingScheme?.structure]);

  const makeLongParts = (idx: number, enabled: boolean) => {
    const sec = editingScheme?.structure?.[idx];
    if (!sec) return;
    const total = Math.max(1, Number(sec.totalCount) || 1);
    updateSection(idx, {
      hasParts: enabled,
      hasInternalChoice: enabled ? false : sec.hasInternalChoice,
      parts: enabled
        ? Array.from({ length: total }, (_, i) => emptyPart(PART_LABELS[i] || String.fromCharCode(97 + i)))
        : []
    });
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" /></div>;

  if (editingScheme) return (
    <div className="fixed inset-0 z-50 bg-gray-50 overflow-y-auto">
      <div className="max-w-5xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-black text-gray-900">{editingScheme.id ? 'Edit Pairing Scheme' : 'New Pairing Scheme'}</h1>
            <p className="text-sm text-gray-500 mt-1">Define chapter-level question distribution and section structure</p>
          </div>
          <div className="flex gap-3">
            <button onClick={() => setEditingScheme(null)} className="px-5 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-500 hover:bg-gray-100 transition-all">Cancel</button>
            <button onClick={handleSave} disabled={isSaving} className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-2 shadow-lg shadow-indigo-200 transition-all">
              <Save size={16} />{isSaving ? 'Saving...' : 'Save Scheme'}
            </button>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-8 mb-6">
          <h3 className="text-xs font-black text-indigo-600 uppercase tracking-[0.2em] mb-6 flex items-center gap-2"><Settings2 size={16} /> Scheme Info</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="md:col-span-2">
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Scheme Name</label>
              <input value={editingScheme.name || ''} onChange={e => setEditingScheme(p => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Math 10th Punjab Board 2025" className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Board / Syllabus</label>
              <select value={editingScheme.syllabusId || ''} onChange={e => setEditingScheme(p => ({ ...p, syllabusId: e.target.value, classId: '', subjectId: '' }))}
                className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500">
                <option value="">Select Board...</option>
                {syllabuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Grade / Class</label>
              <select value={editingScheme.classId || ''} onChange={e => setEditingScheme(p => ({ ...p, classId: e.target.value, subjectId: '' }))} disabled={!editingScheme.syllabusId}
                className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50">
                <option value="">Select Grade...</option>
                {classes.filter(c => c.syllabusId === editingScheme.syllabusId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Subject</label>
              <select value={editingScheme.subjectId || ''} onChange={e => setEditingScheme(p => ({ ...p, subjectId: e.target.value }))} disabled={!editingScheme.classId}
                className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50">
                <option value="">Select Subject...</option>
                {subjects.filter(s => s.classId === editingScheme.classId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Scheme Version</label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl">
                {(['OLD', 'NEW'] as const).map(version => (
                  <button key={version} type="button" onClick={() => setEditingScheme(p => ({ ...p, schemeVersion: version }))}
                    className={`h-10 rounded-lg text-xs font-black transition-all ${(editingScheme.schemeVersion || 'OLD') === version ? 'bg-indigo-600 text-white shadow' : 'text-gray-500 hover:bg-white'}`}>
                    {version === 'OLD' ? 'Old Scheme' : 'New Scheme'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Total Marks</label>
                <input type="number" value={editingScheme.totalMarks || ''} onChange={e => setEditingScheme(p => ({ ...p, totalMarks: Number(e.target.value) }))}
                  className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Duration (min)</label>
                <input type="number" value={editingScheme.durationMin || ''} onChange={e => setEditingScheme(p => ({ ...p, durationMin: Number(e.target.value) }))}
                  className="w-full h-12 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
            </div>
            <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-violet-50 border border-violet-100 rounded-2xl">
              <div>
                <label className="block text-[10px] font-black text-violet-500 uppercase tracking-widest mb-2">Long Questions to Attempt</label>
                <input type="number" min={1} value={editingScheme.attemptLongQuestions || ''} onChange={e => setEditingScheme(p => ({ ...p, attemptLongQuestions: Number(e.target.value) }))}
                  className="w-full h-10 px-3 bg-white border border-violet-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-violet-500" />
              </div>
              <div>
                <label className="block text-[10px] font-black text-violet-500 uppercase tracking-widest mb-2">Compulsory Question Number</label>
                <input type="number" min={1} value={editingScheme.compulsoryQuestionNumber || ''} onChange={e => setEditingScheme(p => ({ ...p, compulsoryQuestionNumber: e.target.value ? Number(e.target.value) : undefined }))}
                  className="w-full h-10 px-3 bg-white border border-violet-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-violet-500" />
              </div>
            </div>
            {isSuperAdmin && (
              <div className="md:col-span-2 flex items-center gap-4 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
                <Globe size={20} className="text-amber-600 shrink-0" />
                <div className="flex-1">
                  <p className="font-bold text-sm text-amber-900">Global Board Scheme</p>
                  <p className="text-xs text-amber-700">Visible to all schools as an official board template</p>
                </div>
                <button onClick={() => setEditingScheme(p => ({ ...p, isGlobal: !p?.isGlobal }))}
                  className={`w-12 h-6 rounded-full relative transition-colors shrink-0 ${editingScheme.isGlobal ? 'bg-amber-500' : 'bg-gray-200'}`}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${editingScheme.isGlobal ? 'right-1' : 'left-1'}`} />
                </button>
              </div>
            )}
          </div>
          <div className="mt-6 p-3 bg-indigo-50 rounded-xl flex gap-6 text-sm font-bold text-indigo-900">
            <span>Sections: {(editingScheme.structure || []).length}</span>
            <span>Calculated Marks: {totalSchemeMarks}</span>
            <span className={totalSchemeMarks !== (editingScheme.totalMarks || 0) ? 'text-red-600' : 'text-emerald-600'}>
              {totalSchemeMarks !== (editingScheme.totalMarks || 0) ? `⚠ Mismatch (set ${editingScheme.totalMarks})` : '✓ Marks match'}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {(editingScheme.structure || []).map((sec, idx) => {
            const isExpanded = expandedSection === sec.id;
            const sectionMarks = sec.hasParts ? (sec.parts || []).reduce((a, p) => a + p.marks, 0) : sec.selectCount * sec.marksPerQuestion;
            return (
              <div key={sec.id} className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="flex items-center gap-4 p-6 cursor-pointer" onClick={() => setExpandedSection(isExpanded ? null : sec.id)}>
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm shrink-0">{idx + 1}</div>
                  <div className="flex-1">
                    <input value={sec.title} onChange={e => { e.stopPropagation(); updateSection(idx, { title: e.target.value }); }} onClick={e => e.stopPropagation()}
                      className="font-black text-gray-900 bg-transparent outline-none border-b border-transparent focus:border-indigo-300 text-sm" />
                    <div className="flex flex-wrap gap-2 mt-1">
                      <span className="text-[10px] font-bold text-slate-500 bg-slate-50 px-2 py-0.5 rounded">{sec.type}</span>
                      {sec.hasParts ? <span className="text-[10px] font-bold text-violet-600 bg-violet-50 px-2 py-0.5 rounded">{(sec.parts || []).length} Parts • {sectionMarks} marks</span>
                        : <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">Attempt {sec.selectCount}/{sec.totalCount} • {sectionMarks} marks</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={e => { e.stopPropagation(); removeSection(idx); }} className="p-2 text-gray-300 hover:text-red-500 transition-colors"><Trash2 size={16} /></button>
                    {isExpanded ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-6 pb-6 border-t border-gray-50 pt-6 space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Question Type</label>
                        <select value={sec.type} disabled={questionTypeCountsLoading || !editingScheme.classId || !editingScheme.subjectId}
                          onChange={e => updateSection(idx, { type: e.target.value, sectionRole: roleForType(e.target.value), hasParts: false, hasInternalChoice: false, internalChoiceType: undefined, parts: [], chapterDistribution: [], isCompulsory: false })}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:ring-2 focus:ring-indigo-500">
                          {!editingScheme.classId || !editingScheme.subjectId
                            ? <option value={sec.type}>Select grade and subject first</option>
                            : !questionTypeCounts.some(item => item.type === sec.type) && <option value={sec.type}>{sec.type} (not in Question Bank)</option>}
                          {questionTypeCounts.map(item => <option key={item.type} value={item.type}>{item.type} ({item.count})</option>)}
                        </select>
                        {questionTypeCountsLoading && <p className="mt-1 text-[10px] text-gray-400">Loading available types…</p>}
                        {questionTypeCountsError && <p className="mt-1 text-[10px] text-red-600">{questionTypeCountsError}</p>}
                        {!questionTypeCountsLoading && !questionTypeCountsError && editingScheme.subjectId && questionTypeCounts.length === 0 && <p className="mt-1 text-[10px] text-amber-700">No questions found for this subject and grade.</p>}
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Marks / Q</label>
                        <input type="number" min={1} value={sec.marksPerQuestion} onChange={e => updateSection(idx, { marksPerQuestion: Number(e.target.value) })}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                          Given Qs (Total)
                          <span className="ml-1 text-gray-300 font-normal normal-case" title="Total questions shown to students">ℹ</span>
                        </label>
                        <input type="number" min={1} value={sec.totalCount} onChange={e => {
                          const totalCount = Number(e.target.value);
                          updateSection(idx, {
                            totalCount,
                            parts: sec.hasParts ? Array.from({ length: Math.max(1, totalCount || 1) }, (_, i) => (sec.parts || [])[i] || emptyPart(PART_LABELS[i] || String.fromCharCode(97 + i))) : sec.parts
                          });
                        }}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                          Attempt Qs
                          <span className="ml-1 text-gray-300 font-normal normal-case" title="How many questions students must attempt">ℹ</span>
                        </label>
                        <input type="number" min={1} max={sec.totalCount} value={sec.selectCount} onChange={e => updateSection(idx, { selectCount: Number(e.target.value) })}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Section Hierarchy</label>
                        <select value={sec.sectionRole || roleForType(sec.type)} onChange={e => updateSection(idx, { sectionRole: e.target.value as SchemeSectionDef['sectionRole'] })}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:ring-2 focus:ring-indigo-500">
                          <option value="OBJECTIVE">Objective Section</option>
                          <option value="SHORT_GROUP">Subjective Part I — Short Group</option>
                          <option value="LONG_QUESTION">Subjective Part II — Long Question</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Printed Question Number</label>
                        <input type="number" min={1} value={sec.questionNumber || idx + 1} onChange={e => updateSection(idx, { questionNumber: Number(e.target.value) })}
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                    </div>

                    {/* Attempt/Total summary note */}
                    {sec.totalCount !== sec.selectCount && (
                      <div className="flex items-center gap-2 px-4 py-2 bg-sky-50 border border-sky-100 rounded-xl text-xs font-bold text-sky-700">
                        <span>📝</span>
                        <span>{sec.totalCount} questions will be generated → students attempt any {sec.selectCount}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">English Statement</label>
                        <input value={sec.instruction || ''} onChange={e => updateSection(idx, { instruction: e.target.value })}
                          placeholder="Write detailed answers. Attempt any 3 out of 5."
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Urdu Statement</label>
                        <input dir="rtl" value={sec.instructionUrdu || ''} onChange={e => updateSection(idx, { instructionUrdu: e.target.value })}
                          placeholder="تفصیلی جوابات لکھیں۔"
                          className="w-full h-10 px-3 bg-gray-50 border border-gray-200 rounded-xl font-urdu font-bold text-xs text-right outline-none focus:ring-2 focus:ring-indigo-500" />
                      </div>
                    </div>

                    {sec.type === 'Long Answer' && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-4 p-4 bg-rose-50 border border-rose-100 rounded-2xl">
                          <CheckCircle2 size={18} className="text-rose-600 shrink-0" />
                          <div className="flex-1">
                            <p className="font-bold text-sm text-rose-900">Compulsory Long Question</p>
                            <p className="text-xs text-rose-600">Prints a compulsory label before this subjective part-two question</p>
                          </div>
                          <button onClick={() => updateSection(idx, { isCompulsory: !sec.isCompulsory, selectCount: !sec.isCompulsory ? sec.totalCount : sec.selectCount })}
                            className={`w-12 h-6 rounded-full relative transition-colors shrink-0 ${sec.isCompulsory ? 'bg-rose-600' : 'bg-gray-200'}`}>
                            <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${sec.isCompulsory ? 'right-1' : 'left-1'}`} />
                          </button>
                        </div>

                        <div className="flex items-center gap-4 p-4 bg-violet-50 border border-violet-100 rounded-2xl">
                          <Layers size={18} className="text-violet-600 shrink-0" />
                          <div className="flex-1">
                            <p className="font-bold text-sm text-violet-900">Make Sub-Part Questions</p>
                            <p className="text-xs text-violet-600">Creates one part for each generated long question, such as (a) to (e) for 5 longs</p>
                          </div>
                          <button onClick={() => makeLongParts(idx, !sec.hasParts)}
                            className={`w-12 h-6 rounded-full relative transition-colors shrink-0 ${sec.hasParts ? 'bg-violet-600' : 'bg-gray-200'}`}>
                            <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${sec.hasParts ? 'right-1' : 'left-1'}`} />
                          </button>
                        </div>

                      </div>
                    )}

                    {!sec.hasParts && (
                      <div className="flex flex-wrap items-center gap-4 p-4 bg-sky-50 border border-sky-100 rounded-2xl">
                        <Copy size={18} className="text-sky-600 shrink-0" />
                        <div className="flex-1">
                          <p className="font-bold text-sm text-sky-900">Add OR Alternative (OR / یا)</p>
                          <p className="text-xs text-sky-600">Adds one alternative question to the first question in this section. Students answer either one.</p>
                        </div>
                        <button type="button" onClick={() => {
                          const enabled = !sec.hasInternalChoice;
                          const defaultAlternative = questionTypeCounts.find(item => item.type !== sec.type)?.type || sec.type;
                          updateSection(idx, {
                            hasInternalChoice: enabled,
                            internalChoiceType: enabled ? (sec.internalChoiceType || defaultAlternative) : undefined
                          });
                        }}
                          className={`w-12 h-6 rounded-full relative transition-colors shrink-0 ${sec.hasInternalChoice ? 'bg-sky-600' : 'bg-gray-200'}`}>
                          <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${sec.hasInternalChoice ? 'right-1' : 'left-1'}`} />
                        </button>
                        {sec.hasInternalChoice && (
                          <div className="w-full md:w-64">
                            <label className="block text-[9px] font-black text-sky-700 uppercase tracking-widest mb-1">Alternative Question Type</label>
                            <select value={sec.internalChoiceType || sec.type} onChange={e => updateSection(idx, { internalChoiceType: e.target.value })}
                              className="w-full h-9 px-2 bg-white border border-sky-200 rounded-lg font-bold text-xs outline-none focus:ring-2 focus:ring-sky-500">
                              {!questionTypeCounts.some(item => item.type === (sec.internalChoiceType || sec.type)) && <option value={sec.internalChoiceType || sec.type}>{sec.internalChoiceType || sec.type} (not in Question Bank)</option>}
                              {questionTypeCounts.map(item => <option key={item.type} value={item.type}>{item.type} ({item.count})</option>)}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    {sec.hasParts && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest">Parts</h4>
                          <button onClick={() => addPart(idx)} className="px-3 py-1.5 bg-violet-50 text-violet-700 rounded-lg text-xs font-black hover:bg-violet-100 flex items-center gap-1"><Plus size={12} />Add Part</button>
                        </div>
                        {(sec.parts || []).map((part, pIdx) => (
                          <div key={pIdx} className="p-4 bg-gray-50 rounded-2xl border border-gray-100 grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                            <div className="flex items-end gap-2">
                              <div className="w-9 h-9 bg-violet-600 text-white rounded-lg flex items-center justify-center font-black text-sm shrink-0">({part.label})</div>
                            </div>
                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Source Chapter</label>
                              <select value={part.chapter || ''} onChange={e => updatePart(idx, pIdx, { chapter: e.target.value })}
                                className="w-full h-9 px-2 bg-white border border-gray-200 rounded-lg font-bold text-xs outline-none focus:ring-2 focus:ring-indigo-500">
                                <option value="">Any...</option>
                                {editorChapters.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Marks</label>
                              <input type="number" min={1} value={part.marks} onChange={e => updatePart(idx, pIdx, { marks: Number(e.target.value) })}
                                className="w-full h-9 px-2 bg-white border border-gray-200 rounded-lg font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
                            </div>
                            <div className="flex items-end gap-2">
                              <div className="flex-1">
                                <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Instruction</label>
                                <input value={part.instruction || ''} onChange={e => updatePart(idx, pIdx, { instruction: e.target.value })}
                                  placeholder="Optional..." className="w-full h-9 px-2 bg-white border border-gray-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500" />
                              </div>
                              <button onClick={() => removePart(idx, pIdx)} className="h-9 px-2 text-gray-300 hover:text-red-500 transition-colors"><Trash2 size={14} /></button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {!sec.hasParts && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest">Chapter Distribution Rules</h4>
                          <button onClick={() => addChapterRule(idx)} className="px-3 py-1.5 bg-indigo-50 text-indigo-700 rounded-lg text-xs font-black hover:bg-indigo-100 flex items-center gap-1"><Plus size={12} />Add Rule</button>
                        </div>
                        {(sec.chapterDistribution || []).length === 0 && <p className="text-xs text-gray-400 italic">No rules — questions pulled randomly from all chapters.</p>}
                        {(sec.chapterDistribution || []).map((rule, rIdx) => (
                          <div key={rIdx} className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex gap-3 items-start">
                            <div className="flex-1">
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Select Chapters</label>
                              <div className="flex flex-wrap gap-1.5">
                                {editorChapters.map(ch => {
                                  const chapterKey = `${sec.id}:${rIdx}:${ch.id}`;
                                  const chapterTopics = topics.filter(topic => topic.chapterId === ch.id);
                                  const bankTopics = questionBankTopics.filter(topic => normalizeChapterName(topic.chapter) === normalizeChapterName(ch.name));
                                  const topicChoices = [
                                    ...chapterTopics.map(topic => ({
                                      id: topic.id,
                                      name: topic.name,
                                      count: bankTopics.find(item => item.topic.toLowerCase() === topic.name.toLowerCase())?.count
                                    })),
                                    ...bankTopics
                                      .filter(item => !chapterTopics.some(topic => topic.name.toLowerCase() === item.topic.toLowerCase()))
                                      .map(item => ({ id: `bank-${ch.id}-${item.topic}`, name: item.topic, count: item.count }))
                                  ];
                                  const selectedTopics = rule.topicSelections || [];
                                  const selectedTopicCount = selectedTopics.filter(selection => selection.chapter === ch.name).length;
                                  const isWholeChapterSelected = rule.chapters.includes(ch.name) && selectedTopicCount === 0;
                                  const isChapterExpanded = expandedRuleChapter === chapterKey;
                                  return (
                                    <div key={ch.id} className="w-full">
                                      <div className="inline-flex items-center mr-1 mb-1">
                                        <button type="button" title={`Show topics in ${ch.name}`} aria-expanded={isChapterExpanded}
                                          onClick={() => setExpandedRuleChapter(isChapterExpanded ? null : chapterKey)}
                                          className={`inline-flex items-center gap-1 text-[9px] px-2 py-1 rounded-l-md border font-black transition-all ${isChapterExpanded ? 'bg-violet-50 text-violet-700 border-violet-300' : 'bg-white text-gray-600 border-gray-200 hover:border-violet-300'}`}>
                                          {ch.name}
                                          <ChevronDown size={12} className={`transition-transform ${isChapterExpanded ? 'rotate-180' : ''}`} />
                                        </button>
                                        <button type="button" title={isWholeChapterSelected ? 'Remove all questions from this chapter' : 'Include questions from anywhere in this chapter'}
                                          onClick={() => updateChapterRule(idx, rIdx, {
                                            chapters: isWholeChapterSelected ? rule.chapters.filter(c => c !== ch.name) : rule.chapters.includes(ch.name) ? rule.chapters : [...rule.chapters, ch.name],
                                            topicSelections: selectedTopics.filter(selection => selection.chapter !== ch.name)
                                          })}
                                          className={`text-[9px] px-2 py-1 rounded-r-md border border-l-0 font-black transition-all ${isWholeChapterSelected ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-400 border-gray-200 hover:border-indigo-300'}`}>
                                          All
                                        </button>
                                        {selectedTopicCount > 0 && <span className="ml-1 text-[9px] font-bold text-violet-600">{selectedTopicCount} topic{selectedTopicCount === 1 ? '' : 's'}</span>}
                                      </div>
                                      {isChapterExpanded && (
                                        <div className="mb-2 ml-2 pl-3 border-l-2 border-violet-200 flex flex-wrap gap-1.5">
                                          {topicChoices.map(topic => {
                                            const selected = selectedTopics.some(selection => selection.chapter === ch.name && selection.topic.toLowerCase() === topic.name.toLowerCase());
                                            return (
                                              <button key={topic.id} type="button" onClick={() => {
                                                const nextSelections = selected
                                                  ? selectedTopics.filter(selection => selection.chapter !== ch.name || selection.topic.toLowerCase() !== topic.name.toLowerCase())
                                                  : [...selectedTopics, { chapter: ch.name, topic: topic.name }];
                                                updateChapterRule(idx, rIdx, {
                                                  chapters: rule.chapters.includes(ch.name) ? rule.chapters : [...rule.chapters, ch.name],
                                                  topicSelections: nextSelections
                                                });
                                              }} className={`text-[9px] px-2 py-1 rounded-md border font-bold transition-all ${selected ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-500 border-slate-200 hover:border-violet-300'}`}>
                                                {topic.name}{topic.count ? ` · ${topic.count} Qs` : ''}
                                              </button>
                                            );
                                          })}
                                          {topicChoices.length === 0 && questionBankTopicsLoading && <p className="text-[9px] text-gray-400 italic">Loading topics…</p>}
                                          {topicChoices.length === 0 && !questionBankTopicsLoading && questionBankTopicsError && <p className="text-[9px] text-red-600">{questionBankTopicsError}</p>}
                                          {topicChoices.length === 0 && !questionBankTopicsLoading && !questionBankTopicsError && <p className="text-[9px] text-gray-400 italic">No syllabus or Question Bank topics found for this chapter.</p>}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {editorChapters.length === 0 && <p className="text-xs text-gray-400 italic">Select a subject first</p>}
                              </div>
                            </div>
                            <div className="shrink-0">
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Count</label>
                              <input type="number" min={1} value={rule.count} onChange={e => updateChapterRule(idx, rIdx, { count: Number(e.target.value) })}
                                className="w-16 h-8 px-2 text-center bg-white border border-gray-200 rounded-lg font-bold text-sm outline-none" />
                            </div>
                            <button type="button" onClick={() => removeChapterRule(idx, rIdx)} className="mt-4 text-gray-300 hover:text-red-500 transition-colors"><Trash2 size={14} /></button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <button onClick={addSection} className="w-full py-4 border-2 border-dashed border-gray-200 rounded-3xl text-sm font-bold text-gray-400 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50 transition-all flex items-center justify-center gap-2">
            <Plus size={18} /> Add Section
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="p-4 md:p-10 max-w-6xl">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">Pairing Schemes</h2>
          <p className="text-gray-500 mt-1 text-sm">Board-level and personal question distribution templates</p>
        </div>
        <button onClick={startNew} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-black text-sm flex items-center gap-2 hover:bg-indigo-700 shadow-xl shadow-indigo-200 transition-all">
          <Plus size={18} /> New Scheme
        </button>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm mb-8 grid grid-cols-1 md:grid-cols-3 gap-4">
        <select value={filterSyllabus} onChange={e => { setFilterSyllabus(e.target.value); setFilterClass(''); setFilterSubject(''); }}
          className="h-11 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500">
          <option value="">All Boards</option>
          {syllabuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={filterClass} onChange={e => { setFilterClass(e.target.value); setFilterSubject(''); }} disabled={!filterSyllabus}
          className="h-11 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50">
          <option value="">All Grades</option>
          {filteredClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterSubject} onChange={e => setFilterSubject(e.target.value)} disabled={!filterClass}
          className="h-11 px-4 bg-gray-50 border border-gray-200 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50">
          <option value="">All Subjects</option>
          {filteredSubjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      {visibleSchemes.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-gray-100">
          <BookOpen size={40} className="mx-auto text-gray-200 mb-4" />
          <p className="font-bold text-gray-400 uppercase tracking-widest text-sm">No schemes found</p>
          <p className="text-xs text-gray-400 mt-1">Create your first pairing scheme to get started</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {visibleSchemes.map(scheme => {
            const sub = syllabuses.find(s => s.id === scheme.syllabusId);
            const cls = classes.find(c => c.id === scheme.classId);
            const subj = subjects.find(s => s.id === scheme.subjectId);
            const canEdit = isSuperAdmin || (!scheme.isGlobal && scheme.schoolId === user.schoolId);
            return (
              <div key={scheme.id} className="bg-white rounded-3xl border border-gray-100 shadow-sm hover:shadow-md transition-all p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      {scheme.isGlobal
                        ? <span className="flex items-center gap-1 px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full text-[9px] font-black uppercase tracking-widest"><Globe size={10} /> Board</span>
                        : <span className="flex items-center gap-1 px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-full text-[9px] font-black uppercase tracking-widest"><School size={10} /> Custom</span>}
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest ${(scheme.schemeVersion || 'OLD') === 'NEW' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {(scheme.schemeVersion || 'OLD')} Scheme
                      </span>
                    </div>
                    <h3 className="font-black text-gray-900 text-lg leading-tight">{scheme.name}</h3>
                    <p className="text-xs text-gray-400 mt-1 flex items-center gap-2">
                      <span>{sub?.name || '—'}</span><span>•</span>
                      <span className="flex items-center gap-1"><GraduationCap size={11} />{cls?.name || '—'}</span>
                      <span>•</span><span>{subj?.name || '—'}</span>
                    </p>
                  </div>
                </div>
                <div className="flex gap-3 text-xs font-bold text-gray-500 mb-5">
                  <span className="flex items-center gap-1"><Hash size={11} />{scheme.totalMarks} marks</span>
                  <span>•</span><span>{scheme.durationMin} min</span>
                  <span>•</span><span className="flex items-center gap-1"><Layers size={11} />{(scheme.structure as SchemeSectionDef[]).length} sections</span>
                </div>
                <div className="flex gap-2">
                  {canEdit && <button onClick={() => startEdit(scheme)} className="flex-1 py-2.5 bg-gray-50 hover:bg-indigo-50 text-gray-600 hover:text-indigo-600 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5"><Edit3 size={13} /> Edit</button>}
                  {canEdit && <button onClick={() => handleDelete(scheme.id)} className="py-2.5 px-4 bg-gray-50 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-xl text-xs font-black transition-all"><Trash2 size={13} /></button>}
                  {!canEdit && <span className="flex-1 py-2.5 text-center text-xs font-bold text-gray-300">Read Only</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
