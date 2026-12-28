import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { 
  BookOpen, 
  GraduationCap, 
  Library, 
  Layers, 
  Plus, 
  Trash2, 
  Edit2, 
  X, 
  Search, 
  Book, 
  Filter, 
  FileText, 
  ChevronRight, 
  Download, 
  Upload, 
  FileSpreadsheet, 
  Check, 
  Tag, 
  List, 
  Sparkles, 
  Image as ImageIcon,
  RefreshCw,
  Database,
  CheckCircle,
  FileUp,
  CloudDownload,
  Info,
  FileCheck,
  Loader2,
  ChevronDown,
  ArrowRight,
  Settings,
  CheckSquare,
  Square,
  Paperclip,
  Trash,
  Eye,
  FileDown,
  Copy,
  HelpCircle,
  Calculator
} from 'lucide-react';
import { 
  getSyllabuses, addSyllabus, deleteSyllabus,
  getClasses, addClass, deleteClass, updateSyllabus, updateClass,
  getSubjects, addSubject, deleteSubject, updateSubject,
  getChapters, addChapter, deleteChapter, updateChapter,
  getTopics, addTopic, deleteTopic, updateTopic,
  getSources, addSource, deleteSource, updateSource,
  getQuestionTypes, addQuestionType, updateQuestionType, deleteQuestionType,
  ensureCurriculumPath, uploadFile
} from '../../services/dataService';
import { Syllabus, ClassLevel, Subject, QuestionSource } from '../../types';

const CurriculumManager: React.FC = () => {
  
  // --- QUESTION TYPE TEMPLATE GENERATOR ---
  const [previewTemplateType, setPreviewTemplateType] = useState<any | null>(null);

  const getQuestionTypeSample = (typeName: string) => {
    const t = (typeName || '').toLowerCase().trim();
    const customTypeObj = questionTypes.find(qt => (qt.name || '').toLowerCase() === t || (qt.id || '').toLowerCase() === t);
    const isChoice = customTypeObj?.format === 'CHOICE' || customTypeObj?.category === 'Objective' || t === 'mcq' || t.includes('multiple choice') || t.includes('multi choice') || t.includes('tick') || t.includes('choose') || t.includes('foam') || (t.includes('verb') && (t.includes('tick') || t.includes('choose') || t.includes('correct') || t.includes('form') || t.includes('foam')));

    if (isChoice) {
      if (t.includes('verb') || t.includes('foam')) {
        return {
          Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Grammar', Topic: 'Correct Form of Verbs',
          QuestionText_EN: 'She ________ to school every day.',
          QuestionText_UR: 'وہ روزانہ سکول جاتی ہے۔',
          Type: typeName || 'Tick the correct form of verb', Marks: 1, Difficulty: 'Easy',
          OptionA_EN: 'goes', OptionA_UR: 'goes',
          OptionB_EN: 'go', OptionB_UR: 'go',
          OptionC_EN: 'went', OptionC_UR: 'went',
          OptionD_EN: 'going', OptionD_UR: 'going',
          CorrectAnswer_Letter: 'A', ModelAnswer_EN: 'goes (Present Indefinite Tense: third-person singular takes -s/-es)', ModelAnswer_UR: 'goes',
          Sources: 'Grammar & Composition'
        };
      }
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'Chemistry', Chapter: 'Structure of Molecules', Topic: 'Covalent Bonds',
        QuestionText_EN: 'Which of the following diatomic gas molecules contains a triple covalent bond?',
        QuestionText_UR: 'درج ذیل میں سے کس مالیکیول میں ٹرپل کوویلنٹ بانڈ موجود ہوتا ہے؟',
        Type: typeName || 'MCQ', Marks: 1, Difficulty: 'Medium',
        OptionA_EN: 'N₂ (Nitrogen)', OptionA_UR: 'N₂ (نائٹروجن)',
        OptionB_EN: 'O₂ (Oxygen)', OptionB_UR: 'O₂ (آکسیجن)',
        OptionC_EN: 'Cl₂ (Chlorine)', OptionC_UR: 'Cl₂ (کلورین)',
        OptionD_EN: 'H₂ (Hydrogen)', OptionD_UR: 'H₂ (ہائیڈروجن)',
        CorrectAnswer_Letter: 'A', ModelAnswer_EN: 'N₂ has a triple covalent bond.', ModelAnswer_UR: 'نائٹروجن میں ٹرپل بانڈ ہوتا ہے۔',
        Sources: 'Textbook Exercise'
      };
    }
    if (t.includes('verb') && !t.includes('tick') && !t.includes('choose')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Grammar', Topic: 'Forms of Verbs',
        QuestionText_EN: 'Write the 2nd and 3rd forms of the following verbs:',
        QuestionText_UR: 'درج ذیل افعال کی دوسری اور تیسری فارم لکھیں:',
        Type: 'Forms of Verbs', Marks: 5, Difficulty: 'Easy',
        Pair1_Left_EN: 'Go', Pair1_Right_EN: 'went | gone', Pair1_Left_UR: 'Go (جانا)', Pair1_Right_UR: 'went | gone',
        Pair2_Left_EN: 'Write', Pair2_Right_EN: 'wrote | written', Pair2_Left_UR: 'Write (لکھنا)', Pair2_Right_UR: 'wrote | written',
        Pair3_Left_EN: 'Take', Pair3_Right_EN: 'took | taken', Pair3_Left_UR: 'Take (لینا)', Pair3_Right_UR: 'took | taken',
        Pair4_Left_EN: 'Drive', Pair4_Right_EN: 'drove | driven', Pair4_Left_UR: 'Drive (چلانا)', Pair4_Right_UR: 'drove | driven',
        Pair5_Left_EN: 'Sing', Pair5_Right_EN: 'sang | sung', Pair5_Left_UR: 'Sing (گانا)', Pair5_Right_UR: 'sang | sung',
        ModelAnswer_EN: '1. Go: went | gone\n2. Write: wrote | written\n3. Take: took | taken\n4. Drive: drove | driven\n5. Sing: sang | sung',
        Sources: 'Grammar & Composition'
      };
    }
    if (t.includes('opposite') || t.includes('antonym')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Vocabulary', Topic: 'Antonyms',
        QuestionText_EN: 'Write the opposites (antonyms) of the following words:',
        QuestionText_UR: 'درج ذیل الفاظ کے متضاد لکھیں:',
        Type: 'Words & Opposites', Marks: 5, Difficulty: 'Easy',
        Pair1_Left_EN: 'Ancient', Pair1_Right_EN: 'Modern', Pair1_Left_UR: 'قدیم', Pair1_Right_UR: 'جدید',
        Pair2_Left_EN: 'Victory', Pair2_Right_EN: 'Defeat', Pair2_Left_UR: 'فتح', Pair2_Right_UR: 'شکست',
        Pair3_Left_EN: 'Virtue', Pair3_Right_EN: 'Vice', Pair3_Left_UR: 'نیکی', Pair3_Right_UR: 'بدی',
        Pair4_Left_EN: 'Permanent', Pair4_Right_EN: 'Temporary', Pair4_Left_UR: 'مستقل', Pair4_Right_UR: 'عارضی',
        Pair5_Left_EN: 'Courageous', Pair5_Right_EN: 'Cowardly', Pair5_Left_UR: 'بہادر', Pair5_Right_UR: 'بزدل',
        Sources: 'Vocabulary Section'
      };
    }
    if (t.includes('singular') || t.includes('plural') || t.includes('plulrar')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Grammar', Topic: 'Singular and Plural',
        QuestionText_EN: 'Write the plural of the following singular words:',
        QuestionText_UR: 'درج ذیل واحد الفاظ کی جمع لکھیں:',
        Type: 'Singular / Plural', Marks: 5, Difficulty: 'Easy',
        Pair1_Left_EN: 'Child', Pair1_Right_EN: 'Children', Pair1_Left_UR: 'شجر', Pair1_Right_UR: 'اشجار',
        Pair2_Left_EN: 'Leaf', Pair2_Right_EN: 'Leaves', Pair2_Left_UR: 'سبب', Pair2_Right_UR: 'اسباب',
        Pair3_Left_EN: 'Mouse', Pair3_Right_EN: 'Mice', Pair3_Left_UR: 'علم', Pair3_Right_UR: 'علوم',
        Pair4_Left_EN: 'Radius', Pair4_Right_EN: 'Radii', Pair4_Left_UR: 'قاعدہ', Pair4_Right_UR: 'قواعد',
        Pair5_Left_EN: 'Crisis', Pair5_Right_EN: 'Crises', Pair5_Left_UR: 'نکتہ', Pair5_Right_UR: 'نکات',
        Sources: 'Urdu & English Grammar'
      };
    }
    if (t.includes('meaning')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Unit 1', Topic: 'Glossary',
        QuestionText_EN: 'Write meanings of the following words:',
        QuestionText_UR: 'درج ذیل الفاظ کے معانی لکھیں:',
        Type: 'Words / Meanings', Marks: 5, Difficulty: 'Easy',
        Pair1_Left_EN: 'Unparalleled', Pair1_Right_EN: 'Matchless, unequaled', Pair1_Left_UR: 'بے مثال', Pair1_Right_UR: 'بے نظیر',
        Pair2_Left_EN: 'Eloquence', Pair2_Right_EN: 'Fluent and powerful speech', Pair2_Left_UR: 'فصاحت', Pair2_Right_UR: 'روانی',
        Pair3_Left_EN: 'Chaos', Pair3_Right_EN: 'Complete disorder', Pair3_Left_UR: 'افراتفری', Pair3_Right_UR: 'بدامنی',
        Sources: 'Glossary'
      };
    }
    if (t.includes('sentence')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Unit 3', Topic: 'Sentence Construction',
        QuestionText_EN: 'Use the following words in meaningful sentences:',
        QuestionText_UR: 'درج ذیل الفاظ کو بامعنی جملوں میں استعمال کریں:',
        Type: 'Words / Sentences', Marks: 5, Difficulty: 'Easy',
        Pair1_Left_EN: 'Integrity', Pair1_Right_EN: 'We admire leaders of strong integrity.', Pair1_Left_UR: 'دیانت داری', Pair1_Right_UR: 'ہم دیانت دار قائدین کی قدر کرتے ہیں۔',
        Pair2_Left_EN: 'Global Village', Pair2_Right_EN: 'Technology turned the world into a global village.', Pair2_Left_UR: 'عالمی گاؤں', Pair2_Right_UR: 'ٹیکنالوجی نے دنیا کو عالمی گاؤں بنا دیا ہے۔',
        Sources: 'Textbook Exercises'
      };
    }
    if (t.includes('gender') || t.includes('masculine') || t.includes('feminine')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'English', Chapter: 'Grammar', Topic: 'Gender',
        QuestionText_EN: 'Write the feminine of the following words:',
        QuestionText_UR: 'درج ذیل الفاظ کے مؤنث لکھیں:',
        Type: 'Masculine / Feminine', Marks: 4, Difficulty: 'Easy',
        Pair1_Left_EN: 'King', Pair1_Right_EN: 'Queen', Pair1_Left_UR: 'استاد', Pair1_Right_UR: 'استانی',
        Pair2_Left_EN: 'Hero', Pair2_Right_EN: 'Heroine', Pair2_Left_UR: 'شاعر', Pair2_Right_UR: 'شاعرہ',
        Pair3_Left_EN: 'Prince', Pair3_Right_EN: 'Princess', Pair3_Left_UR: 'مرد', Pair3_Right_UR: 'عورت',
        Sources: 'Grammar'
      };
    }
    if (t.includes('numerical') || t.includes('problem')) {
      return {
        Board: 'Punjab Board (PCTB)', Grade: 'Class 10', Subject: 'Physics', Chapter: 'Kinematics', Topic: 'Motion Equations',
        QuestionText_EN: 'A car starts from rest with acceleration $2\\,\\text{m/s}^2$ for $5\\,\\text{s}$. Calculate final velocity ($v_f$) and distance ($S$).',
        QuestionText_UR: 'ایک کار ساکن حالت سے چل کر $5\\,\\text{s}$ تک $2\\,\\text{m/s}^2$ کے ایکسیلریشن سے چلتی ہے۔ آخری ویلاسٹی ($v_f$) اور فاصلہ ($S$) معلوم کریں۔',
        Type: 'Numerical Problem', Marks: 5, Difficulty: 'Medium',
        ModelAnswer_EN: 'Using $v_f = v_i + at = 0 + (2)(5) = 10\\,\\text{m/s}$ and $S = v_i t + \\frac{1}{2}at^2 = 25\\,\\text{m}$.',
        ModelAnswer_UR: 'فارمولا $v_f = v_i + at = 10\\,\\text{m/s}$ اور $S = 25\\,\\text{m}$۔',
        Sources: 'Physics Numerical Exercises'
      };
    }
    // Default / Short / Long answer
    return {
      Board: 'Punjab Board (PCTB)', Grade: 'Class 9', Subject: 'Mathematics', Chapter: 'Quadratic Equations', Topic: 'Derivation',
      QuestionText_EN: 'Derive the quadratic formula $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$ from standard form $ax^2 + bx + c = 0$.',
      QuestionText_UR: 'معیاری شکل $ax^2 + bx + c = 0$ سے دو درجی فارمولا $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$ اخذ کریں۔',
      Type: typeName || 'Short Answer', Marks: 4, Difficulty: 'Medium',
      ModelAnswer_EN: 'Divide by a: $x^2 + (b/a)x = -c/a$. Complete the square: $(x + b/2a)^2 = (b^2 - 4ac)/4a^2$. Take square root to get $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$.',
      ModelAnswer_UR: 'مربع مکمل کرنے کے طریقے سے دو درجی فارمولا اخذ کیا گیا۔',
      Sources: 'Textbook Exercise'
    };
  };

  const downloadSingleTypeCsv = (typeName: string) => {
    const sample = getQuestionTypeSample(typeName);
    const ws = XLSX.utils.json_to_sheet([sample]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Template_${(typeName || 'Question').replace(/\\s+/g, '_')}.csv`;
    a.click();
  };

  const downloadMasterCsvAllTypes = () => {
    const types = [
      'MCQ', 'Short Answer', 'Long Answer', 'Numerical Problem', 'Match Columns', 'True/False', 'Fill in the Blanks',
      'Forms of Verbs', 'Words & Opposites', 'Singular / Plural', 'Words / Meanings', 'Words / Sentences', 
      'Masculine / Feminine', 'Pair of Words', 'Spelling Check', 'Comprehension', 'Translation', 'Definitions'
    ];
    const samples = types.map(t => getQuestionTypeSample(t));
    const ws = XLSX.utils.json_to_sheet(samples);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PakParcha_Master_Question_Template_All_Types.csv';
    a.click();
  };

  const [activeTab, setActiveTab] = useState<'SYLLABUS' | 'CLASS' | 'SUBJECT' | 'CHAPTER' | 'TOPIC' | 'SOURCE' | 'TYPE'>('SYLLABUS');
  
  // --- DATA STATES ---
  const [syllabuses, setSyllabuses] = useState<Syllabus[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [chapters, setChapters] = useState<any[]>([]);
  const [topics, setTopics] = useState<any[]>([]);
  const [sources, setSources] = useState<any[]>([]);
  const [questionTypes, setQuestionTypes] = useState<any[]>([]);

  /* Fixed: Make refreshData async and await Promise results for curriculum nodes */
  const refreshData = async () => {
    const [syls, clss, subs, chs, tops, srcs, types] = await Promise.all([
      getSyllabuses().catch(() => []),
      getClasses().catch(() => []),
      getSubjects().catch(() => []),
      getChapters().catch(() => []),
      getTopics().catch(() => []),
      getSources().catch(() => []),
      getQuestionTypes().catch(() => [])
    ]);
    
    setSyllabuses(syls);
    setClasses(clss);
    setSubjects(subs);
    setChapters(chs);
    setTopics(tops);
    setSources(srcs);
    setQuestionTypes(types);
  };

  useEffect(() => {
    refreshData();
  }, []);

  // --- MODAL & IMPORT STATES ---
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<{ id: string; type: string; name: string; description?: string; logo?: string } | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [isSequenceImportModalOpen, setIsSequenceImportModalOpen] = useState(false);
  const [isSyncScreenOpen, setIsSyncScreenOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [importRows, setImportRows] = useState<any[]>([]);
  const sequenceFileInputRef = useRef<HTMLInputElement>(null);
  
  // AI Extraction State
  const [isAIImportOpen, setIsAIImportOpen] = useState(false);
  const [aiProcessing, setAiProcessing] = useState(false);
  const [aiBookFile, setAiBookFile] = useState<File | null>(null);
  
  // Creation Form State
  const [newItemName, setNewItemName] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemImage, setNewItemImage] = useState<File | null>(null);
  const [newTopicIsSmart, setNewTopicIsSmart] = useState(false);
  const [newTypeFormat, setNewTypeFormat] = useState<'CHOICE' | 'TEXT' | 'LONG' | 'MATCH' | 'BLANK'>('CHOICE');
  const [newTypeCategory, setNewTypeCategory] = useState<'Objective' | 'Subjective' | 'Language' | 'Custom'>('Objective');
  const [newTypeInstruction, setNewTypeInstruction] = useState('');
  const [newTypeInstructionUrdu, setNewTypeInstructionUrdu] = useState('');

  // Secure Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'syllabuses' | 'classes' | 'subjects' | 'chapters' | 'topics' | 'sources' | 'question-types';
    id: string;
    name: string;
  } | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  
  // Sequential Selection States
  const [selSyllabusId, setSelSyllabusId] = useState('');
  const [selClassId, setSelClassId] = useState('');
  const [selSubjectId, setSelSubjectId] = useState('');
  const [selChapterId, setSelChapterId] = useState('');

  // Multi-Selection Storage
  const [multiSelSyllabusIds, setMultiSelSyllabusIds] = useState<string[]>([]);
  const [multiSelClassIds, setMultiSelClassIds] = useState<string[]>([]);
  const [multiSelSubjectIds, setMultiSelSubjectIds] = useState<string[]>([]);
  const [multiSelChapterIds, setMultiSelChapterIds] = useState<string[]>([]);

  // Filtering Logic
  const availableClasses = useMemo(() => classes.filter(c => c.syllabusId === selSyllabusId), [classes, selSyllabusId]);
  const availableSubjects = useMemo(() => subjects.filter(s => s.classId === selClassId), [subjects, selClassId]);
  const availableChapters = useMemo(() => chapters.filter(ch => ch.subjectId === selSubjectId), [chapters, selSubjectId]);

  const getSyllabusName = (id: string) => syllabuses.find(s => s.id === id)?.name || 'N/A';
  const getClassName = (id: string) => classes.find(c => c.id === id)?.name || 'N/A';
  const getSubjectName = (id: string) => subjects.find(s => s.id === id)?.name || 'N/A';
  const getChapterName = (id: string) => chapters.find(ch => ch.id === id)?.name || 'N/A';

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      const lines = text.split('\n');
      const headers = lines[0].split(',').map(h => h.trim());
      const rows = lines.slice(1).filter(l => l.trim()).map(line => {
        const values = line.split(',');
        const obj: any = {};
        headers.forEach((h, i) => {
           // Basic mapping to ensure column names don't fail due to case sensitivity
           const header = h.trim();
           const val = values[i]?.trim();
           if (header.toLowerCase() === 'board') obj.Board = val;
           else if (header.toLowerCase() === 'grade') obj.Grade = val;
           else if (header.toLowerCase() === 'subject') obj.Subject = val;
           else if (header.toLowerCase() === 'chapter') obj.Chapter = val;
           else if (header.toLowerCase() === 'topic') obj.Topic = val;
           else obj[header] = val;
        });
        return obj;
      });
      setImportRows(rows);
      setIsSequenceImportModalOpen(false);
      setIsAddModalOpen(false);
      setIsSyncScreenOpen(true);
    };
    reader.readAsText(file);
    if (e.target) e.target.value = '';
  };

  const executeSynchronization = async () => {
    setIsSyncing(true);
    // Add small delay to show processing
    await new Promise(r => setTimeout(r, 1200));
    
    try {
      for (const row of importRows) {
        await ensureCurriculumPath({
          board: row.Board || row.board || 'Global',
          grade: row.Grade || row.grade || 'General',
          subject: row.Subject || row.subject || 'General',
          chapter: row.Chapter || row.chapter || 'Introduction',
          topic: row.Topic || row.topic || 'General Concepts'
        });
      }
      await refreshData();
      setIsSyncing(false);
      setIsSyncScreenOpen(false);
      alert(`Successfully synchronized ${importRows.length} curriculum nodes.`);
    } catch (err) {
      console.error("Sync error:", err);
      alert("Failed to synchronize curriculum. Please check CSV format.");
      setIsSyncing(false);
    }
  };

  const handleAddItem = async () => {
    if (!newItemName) return;
    const timestamp = Date.now();
    let logoStr = '';
    if (newItemImage) {
        try {
            logoStr = await uploadFile(newItemImage);
        } catch (e) {
            alert("Failed to upload image");
            return;
        }
    }

    if (editingItem) {
      const data: any = { name: newItemName.trim() };
      if (editingItem.type === 'syllabuses') data.description = newItemDesc.trim();
      if (editingItem.type === 'question-types') {
        data.format = newTypeFormat;
        data.category = newTypeCategory;
        data.instruction = newTypeInstruction.trim();
        data.instructionUrdu = newTypeInstructionUrdu.trim();
      }
      if (['syllabuses', 'classes', 'subjects'].includes(editingItem.type)) {
        if (newItemImage) data.logo = logoStr;
        else if (removeExistingImage) data.logo = '';
      }
      if (editingItem.type === 'classes') data.syllabusId = multiSelSyllabusIds[0];
      if (editingItem.type === 'subjects') { data.syllabusId = selSyllabusId; data.classId = multiSelClassIds[0]; }
      if (editingItem.type === 'chapters') { data.syllabusId = selSyllabusId; data.classId = selClassId; data.subjectId = multiSelSubjectIds[0]; }
      if (editingItem.type === 'topics') {
        data.chapterId = multiSelChapterIds[0];
        data.isSmart = newTopicIsSmart;
      }
      const updateActions: Record<string, (id: string, value: any) => Promise<any>> = { syllabuses: updateSyllabus, classes: updateClass, subjects: updateSubject, chapters: updateChapter, topics: updateTopic, sources: updateSource, 'question-types': updateQuestionType };
      try {
        await updateActions[editingItem.type](editingItem.id, data);
        await refreshData();
        setIsAddModalOpen(false);
        setEditingItem(null);
        setNewItemName('');
        setNewItemDesc('');
        setNewItemImage(null);
      } catch (err: any) {
        console.error('Failed to update item:', err);
        alert(`Update failed: ${err?.message || 'Unknown error. The name may already exist at this level.'}`);
      }
      return;
    }
    
    if (activeTab === 'SYLLABUS') {
      await addSyllabus({ id: `syl_${timestamp}`, name: newItemName, description: newItemDesc, logo: logoStr });
    } else if (activeTab === 'CLASS') {
      for (const [idx, sId] of multiSelSyllabusIds.entries()) {
        await addClass({ id: `cls_${timestamp}_${idx}`, name: newItemName, syllabusId: sId, logo: logoStr });
      }
    } else if (activeTab === 'SUBJECT') {
      if (!selSyllabusId) { alert('Please select a Board first.'); return; }
      if (multiSelClassIds.length === 0) { alert('Please select at least one Grade first.'); return; }
      for (const [idx, cId] of multiSelClassIds.entries()) {
        const parentClass = classes.find(c => c.id === cId);
        await addSubject({ id: `sub_${timestamp}_${idx}`, name: newItemName, classId: cId, syllabusId: parentClass?.syllabusId || selSyllabusId, logo: logoStr });
      }
    } else if (activeTab === 'CHAPTER') {
      for (const [idx, sId] of multiSelSubjectIds.entries()) {
        const parentSubject = subjects.find(s => s.id === sId);
        await addChapter({ id: `ch_${timestamp}_${idx}`, name: newItemName, subjectId: sId, classId: parentSubject?.classId || selClassId, syllabusId: parentSubject?.syllabusId || selSyllabusId });
      }
    } else if (activeTab === 'TOPIC') {
      for (const [idx, chId] of multiSelChapterIds.entries()) {
        await addTopic({ id: `top_${timestamp}_${idx}`, name: newItemName, chapterId: chId, isSmart: newTopicIsSmart });
      }
    } else if (activeTab === 'SOURCE') {
      await addSource({ id: `src_${timestamp}`, name: newItemName });
    } else if (activeTab === 'TYPE') {
      await addQuestionType({
        id: `type_${timestamp}`,
        name: newItemName,
        format: newTypeFormat,
        category: newTypeCategory,
        instruction: newTypeInstruction.trim(),
        instructionUrdu: newTypeInstructionUrdu.trim()
      });
    }

    await refreshData();
    setIsAddModalOpen(false);
    setNewItemName('');
    setNewItemImage(null);
    setNewTopicIsSmart(false);
  };

  const tabs = [
    { id: 'SYLLABUS', label: 'Boards', icon: BookOpen },
    { id: 'CLASS', label: 'Grades', icon: GraduationCap },
    { id: 'SUBJECT', label: 'Subjects', icon: Library },
    { id: 'CHAPTER', label: 'Chapters', icon: Layers },
    { id: 'TOPIC', label: 'Topics', icon: FileText },
    { id: 'SOURCE', label: 'Sources', icon: Tag },
    { id: 'TYPE', label: 'Question Types', icon: Sparkles },
  ];

  const handleOpenAddModal = () => {
    setEditingItem(null);
    setNewItemDesc('');
    setNewTopicIsSmart(false);
    setRemoveExistingImage(false);
    setNewItemName('');
    setNewItemImage(null);
    setNewTypeFormat('CHOICE');
    setNewTypeCategory('Objective');
    setNewTypeInstruction('');
    setNewTypeInstructionUrdu('');
    setSelSyllabusId('');
    setSelClassId('');
    setSelSubjectId('');
    setMultiSelSyllabusIds([]);
    setMultiSelClassIds([]);
    setMultiSelSubjectIds([]);
    setMultiSelChapterIds([]);
    setIsAddModalOpen(true);
  };

  const openEditModal = (type: string, item: any) => {
    setEditingItem({ id: item.id, type, name: item.name, description: item.description || '', logo: item.logo || '' });
    if (type === 'question-types') {
      if (item.format) setNewTypeFormat(item.format);
      if (item.category) setNewTypeCategory(item.category);
      setNewTypeInstruction(item.instruction || item.defaultStatement || '');
      setNewTypeInstructionUrdu(item.instructionUrdu || item.defaultStatementUrdu || '');
    }
    setNewItemName(item.name || '');
    setNewItemDesc(item.description || '');
    setNewTopicIsSmart(Boolean(item.isSmart));
    setNewItemImage(null);
    setRemoveExistingImage(false);
    setSelSyllabusId(item.syllabusId || '');
    setSelClassId(item.classId || '');
    setSelSubjectId(item.subjectId || '');
    setMultiSelSyllabusIds(item.syllabusId ? [item.syllabusId] : []);
    setMultiSelClassIds(item.classId ? [item.classId] : []);
    setMultiSelSubjectIds(item.subjectId ? [item.subjectId] : []);
    setMultiSelChapterIds(item.chapterId ? [item.chapterId] : []);
    if (type === 'topics') {
      const chapter = chapters.find(ch => ch.id === item.chapterId);
      const subject = subjects.find(s => s.id === chapter?.subjectId);
      setSelSubjectId(chapter?.subjectId || '');
      setSelClassId(chapter?.classId || subject?.classId || '');
      setSelSyllabusId(chapter?.syllabusId || subject?.syllabusId || '');
    }
    setActiveTab(({ syllabuses: 'SYLLABUS', classes: 'CLASS', subjects: 'SUBJECT', chapters: 'CHAPTER', topics: 'TOPIC', sources: 'SOURCE', 'question-types': 'TYPE' } as any)[type]);
    setIsAddModalOpen(true);
  };

  const handleDeleteItem = (type: 'syllabuses' | 'classes' | 'subjects' | 'chapters' | 'topics' | 'sources' | 'question-types', id: string, name: string) => {
    setDeleteTarget({ type, id, name });
    setAdminPassword('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (!adminPassword.trim()) {
      setDeleteError("Please enter your administrator password.");
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      const { type, id } = deleteTarget;
      if (type === 'syllabuses') await deleteSyllabus(id, adminPassword);
      else if (type === 'classes') await deleteClass(id, adminPassword);
      else if (type === 'subjects') await deleteSubject(id, adminPassword);
      else if (type === 'chapters') await deleteChapter(id, adminPassword);
      else if (type === 'topics') await deleteTopic(id, adminPassword);
      else if (type === 'sources') await deleteSource(id, adminPassword);
      else if (type === 'question-types') await deleteQuestionType(id, adminPassword);

      await refreshData();
      setDeleteTarget(null);
      setAdminPassword('');
    } catch (err: any) {
      setDeleteError(err.message || 'Deletion failed. Please verify your password.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b border-gray-200 pb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Curriculum Manager</h1>
          <p className="text-sm text-gray-500 mt-1">Manage boards, grades, subjects, and topics repository</p>
        </div>
        <div className="flex gap-2">
           <button onClick={() => setIsAIImportOpen(true)} className="bg-purple-50 text-purple-700 border border-purple-200 px-4 py-2 rounded-lg font-bold hover:bg-purple-100 transition-all flex items-center gap-2">
            <Sparkles size={18} /> AI Extract
          </button>
          <button onClick={() => setIsSequenceImportModalOpen(true)} className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-4 py-2 rounded-lg font-bold hover:bg-indigo-100 transition-all flex items-center gap-2">
            <FileUp size={18} /> Smart Bulk Sync
          </button>
          <button onClick={handleOpenAddModal} className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-indigo-700 transition-colors flex items-center gap-2 shadow-lg shadow-indigo-100">
            <Plus size={18} /> Add {activeTab.toLowerCase()}
          </button>
        </div>
      </div>

      <div className="flex gap-4 border-b border-gray-200 mb-8 overflow-x-auto scrollbar-hide">
        {tabs.map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id as any)} className={`flex items-center gap-2 px-6 py-4 text-sm font-bold border-b-2 transition-all whitespace-nowrap ${activeTab === tab.id ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'}`}>
            <tab.icon size={18} /> {tab.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm min-h-[500px] relative overflow-hidden">
         {/* LIST VIEW RENDERING */}
         {activeTab === 'SYLLABUS' && (
             <div className="p-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {syllabuses.map(s => (
                  <div key={s.id} className="group relative h-48 rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-2xl transition-all cursor-pointer">
                     {s.logo ? <img src={s.logo} className="absolute inset-0 w-full h-full object-cover" /> : <div className="absolute inset-0 bg-gradient-to-br from-indigo-500 to-purple-600" />}
                     <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                     <div className="absolute bottom-0 left-0 right-0 p-6">
                        <h3 className="font-bold text-white text-xl">{s.name}</h3>
                        <p className="text-white/70 text-sm mt-1 line-clamp-1">{s.description}</p>
                     </div>
                     <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                       <button onClick={() => openEditModal('syllabuses', s)} className="p-2 bg-white/20 backdrop-blur-md text-white rounded-lg hover:bg-indigo-600" title="Edit board"><Edit2 size={16}/></button>
                       <button onClick={() => handleDeleteItem('syllabuses', s.id, s.name)} className="p-2 bg-white/20 backdrop-blur-md text-white rounded-lg hover:bg-red-600" title="Delete board"><Trash2 size={16}/></button>
                     </div>
                  </div>
                ))}
             </div>
         )}
         
         {activeTab === 'CLASS' && (
             <div className="p-8">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                   {classes.map(c => (
                      <div key={c.id} className="group p-6 rounded-2xl border border-gray-100 bg-white shadow-sm hover:shadow-xl border-b-4 border-b-indigo-500 flex flex-col items-center text-center">
                         <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mb-4 group-hover:bg-indigo-600 group-hover:text-white transition-all overflow-hidden border border-indigo-100">
                            {c.logo ? <img src={c.logo} className="w-full h-full object-cover" /> : <GraduationCap size={32} />}
                         </div>
                         <h3 className="font-bold text-gray-900 text-lg">{c.name}</h3>
                         <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">{getSyllabusName(c.syllabusId)}</span>
                         <div className="mt-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                           <button onClick={() => openEditModal('classes', c)} className="p-2 text-gray-400 hover:text-indigo-600" title="Edit grade"><Edit2 size={16}/></button>
                           <button onClick={() => handleDeleteItem('classes', c.id, c.name)} className="p-2 text-gray-400 hover:text-red-500" title="Delete grade"><Trash2 size={16}/></button>
                         </div>
                      </div>
                   ))}
                </div>
             </div>
         )}

         {activeTab === 'SUBJECT' && (
            <div className="p-8 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6">
               {subjects.map(s => (
                  <div key={s.id} className="group p-5 bg-white border border-gray-100 rounded-2xl shadow-sm hover:shadow-xl transition-all">
                     <div className="flex justify-between items-start mb-4">
                        <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center overflow-hidden border border-emerald-100">
                           {s.logo ? <img src={s.logo} className="w-full h-full object-cover" /> : <Library size={24}/>}
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-all">
                          <button onClick={() => openEditModal('subjects', s)} className="p-1.5 text-gray-300 hover:text-indigo-600" title="Edit subject"><Edit2 size={14}/></button>
                          <button onClick={() => handleDeleteItem('subjects', s.id, s.name)} className="p-1.5 text-gray-300 hover:text-red-500" title="Delete subject"><Trash2 size={14}/></button>
                        </div>
                     </div>
                     <h4 className="font-bold text-gray-900">{s.name}</h4>
                     <p className="text-[10px] font-bold text-gray-400 uppercase mt-1">{getClassName(s.classId)}</p>
                  </div>
               ))}
            </div>
         )}

         {activeTab === 'SOURCE' && (
            <div className="p-8 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
               {sources.map(src => (
                  <div key={src.id} className="p-4 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between group">
                     <span className="font-bold text-gray-700 text-sm">{src.name}</span>
                     <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                       <button onClick={() => openEditModal('sources', src)} className="text-gray-400 hover:text-indigo-600" title="Edit source"><Edit2 size={14}/></button>
                       <button onClick={() => handleDeleteItem('sources', src.id, src.name)} className="text-gray-400 hover:text-red-500" title="Delete source"><Trash2 size={14}/></button>
                     </div>
                  </div>
               ))}
            </div>
         )}
         {activeTab === 'TYPE' && (
            <div className="p-6 space-y-6">
               {/* Group types by category */}
               {(['Objective', 'Subjective', 'Language', 'Custom'] as const).map(category => {
                  const categoryTypes = questionTypes.filter((t: any) => (t.category || 'Custom') === category);
                  if (categoryTypes.length === 0) return null;
                  return (
                    <div key={category}>
                      <h4 className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3 px-1 flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${category === 'Objective' ? 'bg-indigo-500' : category === 'Subjective' ? 'bg-emerald-500' : category === 'Language' ? 'bg-amber-500' : 'bg-gray-400'}`}></span>
                        {category} Types
                      </h4>
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                        {categoryTypes.map((t: any) => (
                          <div key={t.id} className={`p-3 border rounded-xl flex items-center justify-between group ${t.isBuiltIn ? 'bg-gray-50 border-gray-200' : 'bg-white border-indigo-200'}`}>
                            <div className="flex items-center gap-2 min-w-0">
                              {t.isBuiltIn
                                ? <span className="text-[9px] bg-blue-100 text-blue-600 font-bold px-1.5 py-0.5 rounded shrink-0">BUILT-IN</span>
                                : <span className="text-[9px] bg-purple-100 text-purple-600 font-bold px-1.5 py-0.5 rounded shrink-0">CUSTOM</span>
                              }
                              <span className="font-semibold text-gray-700 text-xs truncate">{t.name}</span>
                            </div>
                            {!t.isBuiltIn && (
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                <button onClick={() => downloadSingleTypeCsv(t.name)} className="text-gray-400 hover:text-emerald-600" title="Download Template CSV"><Download size={13}/></button>
                                <button onClick={() => openEditModal('question-types', t)} className="text-gray-400 hover:text-indigo-600" title="Edit Type"><Edit2 size={13}/></button>
                                <button onClick={() => handleDeleteItem('question-types', t.id, t.name)} className="text-gray-400 hover:text-red-500" title="Delete Type"><Trash2 size={13}/></button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
               })}
            </div>
         )}

         {(activeTab === 'CHAPTER' || activeTab === 'TOPIC') && (
             <div className="p-8 divide-y divide-gray-100">
                {(activeTab === 'CHAPTER' ? chapters : topics).map(item => (
                   <div key={item.id} className="py-4 flex items-center justify-between hover:bg-gray-50 px-4 rounded-xl group transition-all">
                      <div className="flex items-center gap-4">
                         <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                            {activeTab === 'CHAPTER' ? <Layers size={20}/> : <FileText size={20}/>}
                         </div>
                         <div>
                            <p className="flex items-center gap-2 font-bold text-gray-900">
                               {item.name}
                               {activeTab === 'TOPIC' && item.isSmart && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-700">Smart Syllabus</span>}
                            </p>
                            <p className="text-[10px] text-gray-400 uppercase font-bold">
                               {activeTab === 'CHAPTER' ? getSubjectName(item.subjectId) : getChapterName(item.chapterId)}
                            </p>
                         </div>
                      </div>
                      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => openEditModal(activeTab === 'CHAPTER' ? 'chapters' : 'topics', item)} className="text-gray-400 hover:text-indigo-600 p-2" title={`Edit ${activeTab.toLowerCase()}`}><Edit2 size={16}/></button>
                        <button onClick={() => handleDeleteItem(activeTab === 'CHAPTER' ? 'chapters' : 'topics', item.id, item.name)} className="text-red-500 p-2" title={`Delete ${activeTab.toLowerCase()}`}><Trash2 size={16}/></button>
                      </div>
                   </div>
                ))}
             </div>
         )}
      </div>

      {/* MANUAL ADD MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
           <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col">
              <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                 <div>
                    <h3 className="font-bold text-xl text-gray-900 flex items-center gap-2">
                       {editingItem ? <Edit2 size={24} className="text-indigo-600"/> : <Plus size={24} className="text-indigo-600"/>}
                       {editingItem ? 'Edit' : 'Add'} {activeTab.toLowerCase()}
                    </h3>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">Manual Repository Builder</p>
                 </div>
                 <button onClick={() => setIsAddModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors"><X size={24}/></button>
              </div>
              
              <div className="p-8 space-y-6 overflow-y-auto max-h-[70vh] custom-scrollbar">
                 {/* SEQUENTIAL DRILL-DOWN */}
                 {(activeTab === 'CLASS' || activeTab === 'SUBJECT' || activeTab === 'CHAPTER' || activeTab === 'TOPIC') && (
                    <div className="space-y-6">
                       {/* 1. BOARD */}
                       <div className="space-y-3">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 flex items-center gap-2"><BookOpen size={12}/> 1. Select Board{activeTab === 'CLASS' ? '(s)' : ''}</label>
                          {activeTab === 'CLASS' ? (
                             <div className="grid grid-cols-2 gap-2 border border-gray-200 rounded-2xl p-4 bg-white max-h-40 overflow-y-auto">
                                {syllabuses.map(s => (
                                   <label key={s.id} onClick={() => setMultiSelSyllabusIds(prev => prev.includes(s.id) ? prev.filter(i => i !== s.id) : [...prev, s.id])} className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${multiSelSyllabusIds.includes(s.id) ? 'bg-indigo-50 border-indigo-200 shadow-sm' : 'bg-gray-50 border-transparent hover:border-gray-200'}`}>
                                      <div className={`w-5 h-5 rounded border flex items-center justify-center ${multiSelSyllabusIds.includes(s.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300'}`}>{multiSelSyllabusIds.includes(s.id) && <Check size={12}/>}</div>
                                      <span className="text-xs font-bold text-gray-700">{s.name}</span>
                                   </label>
                                ))}
                             </div>
                          ) : (
                             <select className="w-full px-4 py-3 border border-gray-200 rounded-xl outline-none bg-white font-medium" value={selSyllabusId} onChange={(e) => { setSelSyllabusId(e.target.value); setSelClassId(''); setSelSubjectId(''); }}>
                                <option value="">Choose Board...</option>
                                {syllabuses.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                             </select>
                          )}
                       </div>

                       {/* 2. GRADE */}
                       {(activeTab === 'SUBJECT' || activeTab === 'CHAPTER' || activeTab === 'TOPIC') && selSyllabusId && (
                          <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
                             <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 flex items-center gap-2"><GraduationCap size={12}/> 2. Select Grade{activeTab === 'SUBJECT' ? '(s)' : ''}</label>
                             {activeTab === 'SUBJECT' ? (
                                <div className="grid grid-cols-2 gap-2 border border-gray-200 rounded-2xl p-4 bg-white max-h-40 overflow-y-auto">
                                   {availableClasses.map(c => (
                                      <label key={c.id} onClick={() => setMultiSelClassIds(prev => prev.includes(c.id) ? prev.filter(i => i !== c.id) : [...prev, c.id])} className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${multiSelClassIds.includes(c.id) ? 'bg-indigo-50 border-indigo-200 shadow-sm' : 'bg-gray-50 border-transparent hover:border-gray-200'}`}>
                                         <div className={`w-5 h-5 rounded border flex items-center justify-center ${multiSelClassIds.includes(c.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300'}`}>{multiSelClassIds.includes(c.id) && <Check size={12}/>}</div>
                                         <span className="text-xs font-bold text-gray-700">{c.name}</span>
                                      </label>
                                   ))}
                                </div>
                             ) : (
                                <select className="w-full px-4 py-3 border border-gray-200 rounded-xl outline-none bg-white font-medium" value={selClassId} onChange={(e) => { setSelClassId(e.target.value); setSelSubjectId(''); }}>
                                   <option value="">Choose Grade...</option>
                                   {availableClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                             )}
                          </div>
                       )}

                       {/* 3. SUBJECT */}
                       {(activeTab === 'CHAPTER' || activeTab === 'TOPIC') && selClassId && (
                          <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
                             <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 flex items-center gap-2"><Library size={12}/> 3. Select Subject{activeTab === 'CHAPTER' ? '(s)' : ''}</label>
                             {activeTab === 'CHAPTER' ? (
                                <div className="grid grid-cols-1 gap-2 border border-gray-200 rounded-2xl p-4 bg-white max-h-40 overflow-y-auto">
                                   {availableSubjects.map(s => (
                                      <label key={s.id} onClick={() => setMultiSelSubjectIds(prev => prev.includes(s.id) ? prev.filter(i => i !== s.id) : [...prev, s.id])} className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${multiSelSubjectIds.includes(s.id) ? 'bg-indigo-50 border-indigo-200 shadow-sm' : 'bg-gray-50 border-transparent hover:border-gray-200'}`}>
                                         <div className={`w-5 h-5 rounded border flex items-center justify-center ${multiSelSubjectIds.includes(s.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300'}`}>{multiSelSubjectIds.includes(s.id) && <Check size={12}/>}</div>
                                         <span className="text-xs font-bold text-gray-700">{s.name}</span>
                                      </label>
                                   ))}
                                </div>
                             ) : (
                                <select className="w-full px-4 py-3 border border-gray-200 rounded-xl outline-none bg-white font-medium" value={selSubjectId} onChange={(e) => { setSelSubjectId(e.target.value); setSelChapterId(''); }}>
                                   <option value="">Choose Subject...</option>
                                   {availableSubjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                             )}
                          </div>
                       )}

                       {/* 4. CHAPTER */}
                       {activeTab === 'TOPIC' && selSubjectId && (
                          <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
                             <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 flex items-center gap-2"><Layers size={12}/> 4. Select Chapter(s)</label>
                             <div className="grid grid-cols-1 gap-2 border border-gray-200 rounded-2xl p-4 bg-white max-h-40 overflow-y-auto">
                                {availableChapters.map(ch => (
                                   <label key={ch.id} onClick={() => setMultiSelChapterIds(prev => prev.includes(ch.id) ? prev.filter(i => i !== ch.id) : [...prev, ch.id])} className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition-all ${multiSelChapterIds.includes(ch.id) ? 'bg-indigo-50 border-indigo-200 shadow-sm' : 'bg-gray-50 border-transparent hover:border-gray-200'}`}>
                                      <div className={`w-5 h-5 rounded border flex items-center justify-center ${multiSelChapterIds.includes(ch.id) ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300'}`}>{multiSelChapterIds.includes(ch.id) && <Check size={12}/>}</div>
                                      <span className="text-xs font-bold text-gray-700">{ch.name}</span>
                                   </label>
                                ))}
                             </div>
                          </div>
                       )}
                    </div>
                 )}

                 {activeTab === 'TOPIC' && (
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                       <input type="checkbox" checked={newTopicIsSmart} onChange={event => setNewTopicIsSmart(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                       <span>
                          <span className="block text-xs font-black text-emerald-900">Smart Syllabus topic</span>
                          <span className="mt-1 block text-[10px] leading-relaxed text-emerald-800">Mark this topic as part of the Smart Syllabus coverage used by Method 2.</span>
                       </span>
                    </label>
                 )}

                 {/* LOGO UPLOAD (Boards, Classes, Subjects) */}
                 {(activeTab === 'SYLLABUS' || activeTab === 'CLASS' || activeTab === 'SUBJECT') && (
                    <div className="space-y-3">
                       <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Symbol / Logo Upload</label>
                       <div className="p-5 border border-indigo-50 rounded-3xl bg-indigo-50/20 flex items-center gap-6">
                          <div className="w-20 h-20 bg-white border-2 border-dashed border-indigo-200 rounded-2xl flex items-center justify-center overflow-hidden relative group cursor-pointer shadow-sm">
                             {newItemImage ? <img src={URL.createObjectURL(newItemImage)} className="w-full h-full object-contain" /> : (editingItem?.logo && !removeExistingImage ? <img src={editingItem.logo} className="w-full h-full object-contain" /> : <ImageIcon size={32} className="text-indigo-200"/>)}
                             <input type="file" className="absolute inset-0 opacity-0 cursor-pointer" accept="image/*" onChange={e => { setNewItemImage(e.target.files?.[0] || null); setRemoveExistingImage(false); }} />
                          </div>
                          <div>
                             <p className="text-xs font-bold text-indigo-900 mb-1">Set Visual Identity</p>
                             <p className="text-[10px] text-indigo-400 leading-relaxed">This logo will appear in the Paper Generator selection screens.</p>
                             {(newItemImage || (editingItem?.logo && !removeExistingImage)) && <button onClick={() => { setNewItemImage(null); setRemoveExistingImage(true); }} className="mt-2 text-[10px] font-bold text-red-500 uppercase flex items-center gap-1"><Trash size={10}/> Clear</button>}
                          </div>
                       </div>
                    </div>
                 )}

                  {/* QUESTION TYPE FORMAT SELECTION (When adding Question Type) */}
                  {activeTab === 'TYPE' && (
                     <div className="space-y-5 pt-4 border-t border-gray-100">
                        {/* Paper Heading / Statement Configuration */}
                        <div className="p-4 bg-indigo-50/40 border border-indigo-100 rounded-2xl space-y-3">
                           <div className="flex items-center gap-2">
                              <span className="text-sm">📋</span>
                              <div>
                                 <h5 className="text-xs font-bold text-indigo-950">Printed Paper Question Statement / Heading (Optional)</h5>
                                 <p className="text-[10px] text-indigo-600">The exact instruction or statement to display at the top of this question on the printed paper.</p>
                              </div>
                           </div>
                           <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                              <div>
                                 <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                                    Statement in English
                                 </label>
                                 <input
                                    type="text"
                                    placeholder="e.g. Explain the following stanza with reference to the context:"
                                    value={newTypeInstruction}
                                    onChange={e => setNewTypeInstruction(e.target.value)}
                                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-medium"
                                 />
                              </div>
                              <div>
                                 <label className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block mb-1 text-right">
                                    سوال کی ہدایت (اردو)
                                 </label>
                                 <input
                                    type="text"
                                    dir="rtl"
                                    placeholder="مثلاً: درج ذیل اشعار کی تشریح نظم و شاعر کے حوالے سے کیجیے:"
                                    value={newTypeInstructionUrdu}
                                    onChange={e => setNewTypeInstructionUrdu(e.target.value)}
                                    className="w-full px-3 py-2 text-xs bg-white border border-indigo-200 rounded-xl outline-none focus:border-indigo-500 font-urdu text-right text-sm"
                                 />
                              </div>
                           </div>
                        </div>
                        <div>
                           <label className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest ml-1 block mb-1.5">
                              Classification Category
                           </label>
                           <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {(['Objective', 'Subjective', 'Language', 'Custom'] as const).map(cat => (
                                 <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setNewTypeCategory(cat)}
                                    className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all border ${
                                       newTypeCategory === cat 
                                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-100' 
                                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                                    }`}
                                 >
                                    {cat}
                                 </button>
                              ))}
                           </div>
                        </div>

                        <div>
                           <label className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest ml-1 block mb-2">
                              Question Format / Structure Requirement
                           </label>
                           <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {[
                                 { id: 'CHOICE', label: 'Multiple Choice (MCQ)', desc: 'Requires 4 options (A, B, C, D) & correct choice selection', icon: CheckSquare },
                                 { id: 'TEXT', label: 'Short Question / Statement', desc: 'Requires statement text & concise model answer', icon: FileText },
                                 { id: 'LONG', label: 'Long Question / Essay', desc: 'Requires comprehensive question & detailed answer', icon: BookOpen },
                                 { id: 'MATCH', label: 'Match Columns / Pairs', desc: 'Requires Column A & Column B matching pairs', icon: List },
                                 { id: 'BLANK', label: 'Fill in the Blanks', desc: 'Requires statement with blanks/missing terms', icon: Edit2 },
                              ].map(fmt => {
                                 const IconComponent = fmt.icon;
                                 const isSelected = newTypeFormat === fmt.id;
                                 return (
                                    <button
                                       key={fmt.id}
                                       type="button"
                                       onClick={() => setNewTypeFormat(fmt.id as any)}
                                       className={`p-3.5 rounded-2xl border text-left transition-all flex items-start gap-3 ${
                                          isSelected 
                                             ? 'border-indigo-600 bg-indigo-50/80 shadow-md ring-2 ring-indigo-500/20' 
                                             : 'border-gray-200 bg-white hover:border-indigo-200 hover:bg-gray-50/50'
                                       }`}
                                    >
                                       <div className={`p-2 rounded-xl mt-0.5 shrink-0 ${isSelected ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                                          <IconComponent size={16} />
                                       </div>
                                       <div className="flex-1 min-w-0">
                                          <p className={`text-xs font-bold leading-tight ${isSelected ? 'text-indigo-900' : 'text-gray-800'}`}>{fmt.label}</p>
                                          <p className="text-[10px] text-gray-500 mt-0.5 leading-normal">{fmt.desc}</p>
                                       </div>
                                       {isSelected && <Check className="text-indigo-600 shrink-0 mt-1" size={16} />}
                                    </button>
                                 );
                              })}
                           </div>
                        </div>
                     </div>
                  )}
                 {/* MAIN NAME INPUT */}
                 <div className="space-y-3 pt-6 border-t border-gray-100">
                    <label className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest ml-1">{activeTab} Title</label>
                    <input type="text" className="w-full px-5 py-4 border border-indigo-100 rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500 text-lg font-bold shadow-sm bg-indigo-50/5" placeholder={`Enter name for this ${activeTab.toLowerCase()}...`} value={newItemName} onChange={e => setNewItemName(e.target.value)} />
                    {activeTab === 'SYLLABUS' && <textarea className="w-full px-4 py-3 border border-gray-200 rounded-xl min-h-[100px] text-sm" placeholder="Brief description..." value={newItemDesc} onChange={e => setNewItemDesc(e.target.value)} />}
                 </div>

                 {/* BULK IMPORT CTA */}
                 <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-100 p-6 rounded-3xl flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-4">
                       <div className="w-12 h-12 bg-white border border-amber-200 rounded-2xl flex items-center justify-center text-amber-600 shadow-sm"><FileSpreadsheet size={24}/></div>
                       <div>
                          <p className="text-sm font-bold text-amber-900">Need to add hundreds?</p>
                          <p className="text-[10px] text-amber-700">Import entire curriculum paths instantly via CSV</p>
                       </div>
                    </div>
                    <button onClick={() => { setIsAddModalOpen(false); setIsSequenceImportModalOpen(true); }} className="px-5 py-3 bg-amber-600 text-white text-[10px] font-extrabold uppercase rounded-2xl hover:bg-amber-700 transition-all flex items-center gap-2 shadow-lg shadow-amber-200">Go to Bulk Sync <ArrowRight size={14}/></button>
                 </div>
              </div>

              <div className="p-6 border-t border-gray-100 flex justify-end gap-3 bg-gray-50">
                 <button onClick={() => setIsAddModalOpen(false)} className="px-8 py-3 text-sm font-bold text-gray-500 hover:bg-gray-200 rounded-2xl transition-all">Cancel</button>
                 <button disabled={!newItemName} onClick={handleAddItem} className="px-12 py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 shadow-xl shadow-indigo-100 transition-all disabled:opacity-50">{editingItem ? 'Save Changes' : 'Commit to Repository'}</button>
              </div>
           </div>
        </div>
      )}

      {/* Bulk Sync Modal */}
      {isSequenceImportModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
           <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-xl overflow-hidden flex flex-col">
              <div className="px-10 py-8 border-b border-gray-100 flex justify-between items-center bg-indigo-600 text-white">
                 <div>
                    <h3 className="font-bold text-2xl flex items-center gap-2 tracking-tight"><FileUp size={24}/> Smart Curriculum Sync</h3>
                    <p className="text-xs text-indigo-100 font-medium uppercase tracking-widest mt-1">Global Repository Importer</p>
                 </div>
                 <button onClick={() => setIsSequenceImportModalOpen(false)} className="hover:bg-white/20 p-2 rounded-full transition-colors"><X size={24}/></button>
              </div>
              <div className="p-10 space-y-8">
                 <div className="p-6 bg-indigo-50 border border-indigo-100 rounded-3xl flex items-start gap-4">
                    <Info className="text-indigo-600 mt-1" size={20}/>
                    <p className="text-xs text-indigo-900 leading-relaxed font-medium">
                       Uploading a CSV with headers <strong>Board, Grade, Subject, Chapter, Topic</strong> will automatically build the entire hierarchy if parts are missing.
                    </p>
                 </div>
                 <div 
                    onClick={() => sequenceFileInputRef.current?.click()}
                    className="border-2 border-dashed border-indigo-200 rounded-[2rem] h-48 flex flex-col items-center justify-center text-center bg-gray-50/50 group cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/30 transition-all"
                  >
                    <CloudDownload size={48} className="text-indigo-300 mb-2 group-hover:scale-110 transition-transform" />
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">Drop Master CSV File</p>
                    <button className="mt-4 px-10 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-extrabold uppercase shadow-xl shadow-indigo-100">Browse Files</button>
                    <input type="file" ref={sequenceFileInputRef} className="hidden" accept=".csv" onChange={handleFileUpload} />
                 </div>
                 <div className="flex justify-center text-xs text-gray-400 font-bold uppercase tracking-tighter">
                    Need help with the CSV format? Visit the Platform Support module.
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* Sync Screen Verification */}
      {isSyncScreenOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-900/90 backdrop-blur-md flex items-center justify-center p-4">
           <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl h-[80vh] flex flex-col overflow-hidden">
              <div className="px-8 py-5 border-b border-gray-100 flex justify-between items-center bg-indigo-600 text-white">
                 <div>
                    <h3 className="font-bold text-lg flex items-center gap-2"><RefreshCw size={20} className={isSyncing ? "animate-spin" : ""}/> Curriculum Path Verification</h3>
                    <p className="text-[10px] text-indigo-100 font-medium uppercase tracking-widest mt-1">Reviewing {importRows.length} sequence nodes</p>
                 </div>
                 <button onClick={() => setIsSyncScreenOpen(false)} className="p-2 hover:bg-white/20 rounded-full"><X size={20}/></button>
              </div>
              <div className="flex-1 overflow-auto">
                 <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-gray-200 sticky top-0 z-10 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                       <tr><th className="px-6 py-4">{'Board > Grade'}</th><th className="px-6 py-4">Subject</th><th className="px-6 py-4">{'Chapter' > 'Topic'}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                       {importRows.map((row, i) => (
                          <tr key={i} className="hover:bg-slate-50 transition-colors">
                             <td className="px-6 py-4">
                                <p className="text-sm font-bold text-gray-900">{row.Board}</p>
                                <p className="text-xs text-gray-500 font-medium">{row.Grade}</p>
                             </td>
                             <td className="px-6 py-4 text-sm font-bold text-indigo-600">{row.Subject}</td>
                             <td className="px-6 py-4">
                                <p className="text-sm font-medium text-gray-700">{row.Chapter}</p>
                                <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">{row.Topic}</p>
                             </td>
                          </tr>
                       ))}
                    </tbody>
                 </table>
              </div>
              <div className="p-6 border-t border-gray-100 bg-slate-50 flex justify-between items-center">
                 <div className="flex items-center gap-2 text-xs text-slate-500"><Info size={16}/> New paths will be created if they don't exist.</div>
                 <div className="flex gap-3">
                    <button onClick={() => setIsSyncScreenOpen(false)} className="px-6 py-2 text-sm font-bold text-gray-500">Discard</button>
                    <button onClick={executeSynchronization} disabled={isSyncing} className="px-10 py-2.5 bg-indigo-600 text-white rounded-xl font-bold flex items-center gap-2 hover:bg-indigo-700 shadow-xl shadow-indigo-100">
                       {isSyncing ? <Loader2 size={18} className="animate-spin"/> : <FileCheck size={18}/>} Commit Sync
                    </button>
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* AI Extraction Modal */}
      {isAIImportOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
           <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
              <h3 className="font-bold text-2xl mb-2 flex items-center gap-2"><Sparkles className="text-purple-600"/> AI Curriculum Extraction</h3>
              <p className="text-sm text-gray-500 mb-8 leading-relaxed">Upload a textbook image or PDF contents page to extract hierarchy.</p>
              <div className="space-y-6">
                 <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5 block">Target Subject</label>
                    <select className="w-full px-4 py-3 border border-gray-200 rounded-xl bg-white outline-none" value={selSubjectId} onChange={e => setSelSubjectId(e.target.value)}>
                       <option value="">Choose Subject...</option>
                       {subjects.map(s => <option key={s.id} value={s.id}>{s.name} ({getClassName(s.classId)})</option>)}
                    </select>
                 </div>
                 <div className="border-2 border-dashed border-gray-100 rounded-3xl p-8 text-center bg-gray-50 group hover:border-purple-300 transition-all cursor-pointer" onClick={() => (document.getElementById('ai-file-cur') as HTMLInputElement)?.click()}>
                    <ImageIcon size={40} className="mx-auto text-gray-300 mb-2 group-hover:text-purple-500 transition-all" />
                    <p className="text-xs font-bold text-gray-500 uppercase">{aiBookFile ? aiBookFile.name : 'Select Image/PDF'}</p>
                    <input id="ai-file-cur" type="file" className="hidden" onChange={e => setAiBookFile(e.target.files?.[0] || null)} />
                 </div>
                 <div className="flex gap-3 pt-4">
                    <button onClick={() => setIsAIImportOpen(false)} className="flex-1 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50">Cancel</button>
                    <button disabled={aiProcessing || !aiBookFile || !selSubjectId} onClick={() => {}} className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50">
                       {aiProcessing ? <RefreshCw className="animate-spin" size={18}/> : "Extract Path"}
                    </button>
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* SECURE DELETE CONFIRMATION MODAL WITH PASSWORD CHECK */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 border border-red-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="w-14 h-14 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 mb-5">
              <Trash2 size={26} />
            </div>

            <h3 className="font-black text-2xl text-slate-900 tracking-tight">
              Confirm Permanent Deletion
            </h3>

            <p className="text-sm text-slate-600 mt-2 leading-relaxed font-medium">
              You are deleting <span className="font-black text-red-600">{deleteTarget.name}</span> ({deleteTarget.type}).
            </p>

            <div className="my-4 p-4 rounded-2xl bg-red-50 border border-red-100 text-xs text-red-700 leading-relaxed font-semibold space-y-1">
              <p>⚠️ <strong>Cascade Deletion Notice:</strong></p>
              <p>Deleting this {deleteTarget.type === 'syllabuses' ? 'Board' : deleteTarget.type === 'classes' ? 'Grade' : deleteTarget.type === 'subjects' ? 'Subject' : 'Item'} will <strong>permanently remove all attached Questions, Schemes, and Chapters</strong> from the database.</p>
            </div>

            {deleteError && (
              <div className="mb-4 p-3 bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-bold animate-shake">
                {deleteError}
              </div>
            )}

            <form onSubmit={handleConfirmDelete} className="space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-500 uppercase tracking-widest mb-2">
                  Administrator Password Required
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  placeholder="Enter your admin password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl font-medium outline-none focus:ring-4 focus:ring-red-500/10 focus:border-red-500 transition-all text-slate-800"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeleting}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-red-200 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                >
                  {isDeleting ? <RefreshCw className="animate-spin" size={18} /> : <Trash2 size={18} />}
                  <span>{isDeleting ? 'Deleting...' : 'Confirm Delete'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CurriculumManager;
