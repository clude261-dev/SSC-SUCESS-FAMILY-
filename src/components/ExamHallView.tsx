import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BellRing,
  Bot,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  MessageSquareText,
  PenLine,
  Play,
  Plus,
  Send,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  SUBJECTS,
  SUGGESTION_CLASS_OPTIONS,
  formatTimestampBn,
} from '../lib/constants';
import {
  AutomationBotStep,
  buildBatchPointsAnnouncement,
  buildMentionTag,
  computeExamPoints,
  computeGradeLetter,
  decodeAnswerKeyFromExam,
  encodeAnswerKeyIntoQuestionsJson,
  formatAnswerKeyToText,
  parseAnswerKeyText,
  runExamAutomationPipeline,
} from '../lib/examAutomation';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { isSafePhotoUrl } from '../lib/imageCompress';
import { getOfflineQuizQuestions } from '../lib/quizBank';
import {
  detectFileKind,
  getDownloadAttr,
  isImageUrl,
  isPdfUrl,
  toDownloadUrl,
  uploadStudyAsset,
} from '../lib/storage';
import {
  ExamAiReport,
  ExamAnswerFile,
  ExamAttendanceRecord,
  ExamItem,
  ExamSubmission,
  FIELD_LIMITS,
  QuizQuestion,
  SuggestionClassFilter,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { ActiveExamTimerBadge } from './Header';
import { useMemberDirectory } from './MemberDirectoryContext';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface ExamHallViewProps {
  onOpenPracticeQuiz: () => void;
  onSelectProfile: (uid: string) => void;
  onActiveTimerChange?: (badge: ActiveExamTimerBadge | null) => void;
}

interface ExamDraft {
  startedAtMs: number;
  deadlineMs: number;
  answers: Array<number | null>;
  answerText: string;
  answerFiles: ExamAnswerFile[];
  currentIdx: number;
}

function getExamDraftKey(uid: string, examId: string): string {
  return `ssc_exam_draft_${uid}_${examId}`;
}

function loadExamDraft(uid: string, examId: string): ExamDraft | null {
  try {
    const raw = localStorage.getItem(getExamDraftKey(uid, examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExamDraft>;
    if (
      typeof parsed?.startedAtMs !== 'number' ||
      typeof parsed?.deadlineMs !== 'number' ||
      !Array.isArray(parsed?.answers)
    ) {
      return null;
    }
    return {
      startedAtMs: parsed.startedAtMs,
      deadlineMs: parsed.deadlineMs,
      answers: parsed.answers,
      answerText: typeof parsed.answerText === 'string' ? parsed.answerText : '',
      answerFiles: Array.isArray(parsed.answerFiles) ? parsed.answerFiles : [],
      currentIdx: typeof parsed.currentIdx === 'number' ? Math.max(0, parsed.currentIdx) : 0,
    };
  } catch {
    return null;
  }
}

function saveExamDraft(uid: string, examId: string, draft: ExamDraft): void {
  try {
    localStorage.setItem(getExamDraftKey(uid, examId), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function clearExamDraft(uid: string, examId: string): void {
  try {
    localStorage.removeItem(getExamDraftKey(uid, examId));
  } catch {
    // Ignore
  }
}

function parseQuestions(raw: string): QuizQuestion[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (q): q is QuizQuestion =>
        typeof q?.question === 'string' &&
        Array.isArray(q?.options) &&
        q.options.length >= 2 &&
        typeof q?.correctIndex === 'number' &&
        !(typeof q?.explanation === 'string' && q.explanation.startsWith('__KEY__:'))
    );
  } catch {
    return [];
  }
}

function parseAnswerFiles(raw?: string): ExamAnswerFile[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is ExamAnswerFile =>
        typeof f?.url === 'string' && f.url.length > 0 && typeof f?.name === 'string'
    );
  } catch {
    return [];
  }
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function parseAiReport(raw?: string): ExamAiReport | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ExamAiReport>;
    if (typeof parsed?.suggestedScore !== 'number' || !Array.isArray(parsed?.items)) return null;
    return {
      totalMarks: typeof parsed.totalMarks === 'number' ? parsed.totalMarks : 20,
      suggestedScore: parsed.suggestedScore,
      correctCount: typeof parsed.correctCount === 'number' ? parsed.correctCount : 0,
      wrongCount: typeof parsed.wrongCount === 'number' ? parsed.wrongCount : 0,
      partialCount: typeof parsed.partialCount === 'number' ? parsed.partialCount : 0,
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      items: parsed.items,
    };
  } catch {
    return null;
  }
}

function buildAutoNoteFromReport(report: ExamAiReport): string {
  const wrongLabels = report.items
    .filter((i) => i.status === 'wrong' || i.status === 'unanswered')
    .map((i) => i.questionLabel)
    .slice(0, 8);
  const parts = [
    `অটো যাচাই: সঠিক ${report.correctCount}টি, ভুল ${report.wrongCount}টি${report.partialCount > 0 ? `, আংশিক ${report.partialCount}টি` : ''}।`,
  ];
  if (wrongLabels.length > 0) {
    parts.push(`ভুল/বাকি: ${wrongLabels.join(', ')}।`);
  }
  if (report.summary) {
    parts.push(report.summary);
  }
  return parts.join(' ').slice(0, 600);
}

function safeCompactAiReportJson(report: ExamAiReport): string {
  const full = JSON.stringify(report);
  if (full.length <= 11800) return full;
  let trimmedItems = [...report.items];
  while (trimmedItems.length > 0) {
    trimmedItems.pop();
    const candidate = JSON.stringify({ ...report, items: trimmedItems });
    if (candidate.length <= 11800) return candidate;
  }
  return JSON.stringify({ ...report, summary: report.summary.slice(0, 300), items: [] }).slice(0, 11800);
}

function getOverduePingKey(examId: string, uidsKey: string): string {
  return `ssc_exam_overdue_ping_${examId}_${uidsKey}`;
}

function getPointsAwardKey(examId: string, userId: string): string {
  return `ssc_exam_pts_awarded_${examId}_${userId}`;
}

async function postExamBotMessage(authorUid: string, text: string): Promise<void> {
  const msgId = generateSafeId('exambot');
  await setDoc(doc(db, 'channels', 'exam-help', 'messages', msgId), {
    id: msgId,
    channelId: 'exam-help',
    authorId: authorUid,
    authorName: 'Exam Bot · অটোমেশন',
    text: text.slice(0, FIELD_LIMITS.MESSAGE_TEXT_MAX),
    isAiMessage: true,
    visibility: 'group',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function ExamHallView({
  onOpenPracticeQuiz,
  onSelectProfile,
  onActiveTimerChange,
}: ExamHallViewProps) {
  const { user, profile, isAdmin, isSiteOwner } = useAuth();
  const { resolveMember } = useMemberDirectory();

  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [mySubmissions, setMySubmissions] = useState<Map<string, ExamSubmission>>(new Map());
  const [classFilter, setClassFilter] = useState<SuggestionClassFilter>('All Classes');

  // Active exam view state
  const [activeExam, setActiveExam] = useState<ExamItem | null>(null);
  const [examQuestions, setExamQuestions] = useState<QuizQuestion[]>([]);
  const [mode, setMode] = useState<'list' | 'taking' | 'result'>('list');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [startedAtMs, setStartedAtMs] = useState(0);
  const [deadlineMs, setDeadlineMs] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState<ExamSubmission | null>(null);
  const [meritList, setMeritList] = useState<ExamSubmission[]>([]);
  const [loadingMerit, setLoadingMerit] = useState(false);
  const autoSubmittedRef = useRef(false);

  // Student answer sheet / photo / message state
  const [answerText, setAnswerText] = useState('');
  const [answerFiles, setAnswerFiles] = useState<ExamAnswerFile[]>([]);
  const [uploadingAnswer, setUploadingAnswer] = useState(false);
  const [answerUploadPct, setAnswerUploadPct] = useState(0);
  const [answerUploadErr, setAnswerUploadErr] = useState('');
  const [showMcqPaper, setShowMcqPaper] = useState(false);
  const [showMcqExtraBox, setShowMcqExtraBox] = useState(false);
  const answerCameraRef = useRef<HTMLInputElement>(null);
  const answerFileRef = useRef<HTMLInputElement>(null);

  // Lightbox zoom for images (question paper & answer sheets)
  const [zoomImageUrl, setZoomImageUrl] = useState<{ url: string; name: string } | null>(null);

  // Admin Grading & 8-Bot Automation State (inside result view)
  const [gradingSubId, setGradingSubId] = useState<string | null>(null);
  const [gradeScoreInput, setGradeScoreInput] = useState('');
  const [gradeNoteInput, setGradeNoteInput] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);
  const [gradeError, setGradeError] = useState('');
  const [aiDraftReport, setAiDraftReport] = useState<ExamAiReport | null>(null);
  const [singleBotSteps, setSingleBotSteps] = useState<AutomationBotStep[]>([]);
  const [singleBotWarnings, setSingleBotWarnings] = useState<string[]>([]);
  const [singleBotPoints, setSingleBotPoints] = useState<number | null>(null);
  const [singleBotMentionText, setSingleBotMentionText] = useState('');

  // Batch 8-Bot Automation Hub & Answer Key State
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchNotice, setBatchNotice] = useState('');
  const [batchSteps, setBatchSteps] = useState<AutomationBotStep[]>([]);
  const [showKeyEditor, setShowKeyEditor] = useState(false);
  const [editAnswerKeyText, setEditAnswerKeyText] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  // Live Exam Attendance & Mention Automation State
  const [attendanceList, setAttendanceList] = useState<ExamAttendanceRecord[]>([]);
  const [trackerNowMs, setTrackerNowMs] = useState(() => Date.now());
  const [sendingMention, setSendingMention] = useState(false);
  const [mentionNotice, setMentionNotice] = useState('');

  // Admin Create Exam Modal
  const [showCreate, setShowCreate] = useState(false);
  const [newExamMode, setNewExamMode] = useState<'mcq' | 'written'>('mcq');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSubject, setNewSubject] = useState(DEFAULT_SUBJECT);
  const [newClass, setNewClass] = useState<SuggestionClassFilter>('SSC Batch');
  const [newDuration, setNewDuration] = useState(15);
  const [newPassPercent, setNewPassPercent] = useState(40);
  const [newTotalMarks, setNewTotalMarks] = useState(20);
  const [newAnswerKeyText, setNewAnswerKeyText] = useState('');
  const [newPaperUrl, setNewPaperUrl] = useState('');
  const [newPaperName, setNewPaperName] = useState('');
  const [newPaperType, setNewPaperType] = useState<'image' | 'pdf' | 'file' | ''>('');
  const [uploadingPaper, setUploadingPaper] = useState(false);
  const [paperUploadPct, setPaperUploadPct] = useState(0);
  const paperCameraRef = useRef<HTMLInputElement>(null);
  const paperFileRef = useRef<HTMLInputElement>(null);
  const [draftQuestions, setDraftQuestions] = useState<QuizQuestion[]>([
    { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' },
  ]);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Load exams live
  useEffect(() => {
    if (!user) {
      setExams([]);
      return;
    }
    setLoading(true);
    const q = query(collection(db, 'exams'), where('visibility', '==', 'group'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ExamItem);
        list.sort((a, b) => {
          if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        setExams(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'exams');
      }
    );
    return unsub;
  }, [user]);

  const examIdsKey = useMemo(
    () =>
      exams
        .map((e) => e.id)
        .sort()
        .join(','),
    [exams]
  );

  // Check my submission status per exam (depends on actual exam IDs, not just length)
  useEffect(() => {
    if (!user || exams.length === 0) return;
    let cancelled = false;
    Promise.all(
      exams.map(async (ex) => {
        try {
          const snap = await getDocs(
            query(collection(db, 'exams', ex.id, 'submissions'), where('userId', '==', user.uid), limit(1))
          );
          if (!snap.empty) return [ex.id, snap.docs[0].data() as ExamSubmission] as const;
          return null;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const map = new Map<string, ExamSubmission>();
      for (const pair of pairs) {
        if (pair) map.set(pair[0], pair[1]);
      }
      setMySubmissions(map);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, examIdsKey]);

  // Keep activeExam synced live if admin edits or closes it
  useEffect(() => {
    if (!activeExam) return;
    const latest = exams.find((e) => e.id === activeExam.id);
    if (latest && (latest.status !== activeExam.status || latest.submissionsCount !== activeExam.submissionsCount)) {
      setActiveExam(latest);
    }
  }, [exams, activeExam]);

  // Real-time Merit List & Grade sync while in Result mode
  useEffect(() => {
    if (mode !== 'result' || !activeExam || !user) return;
    setLoadingMerit(true);
    const q = query(collection(db, 'exams', activeExam.id, 'submissions'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ExamSubmission);
        list.sort((a, b) => {
          const aGraded = a.graded !== false;
          const bGraded = b.graded !== false;
          if (aGraded !== bGraded) return aGraded ? -1 : 1;
          if (b.score !== a.score) return b.score - a.score;
          return (a.durationSeconds ?? 99999) - (b.durationSeconds ?? 99999);
        });
        setMeritList(list);
        const mine = list.find((s) => s.userId === user.uid);
        if (mine) {
          setActiveSubmission(mine);
          setMySubmissions((prev) => {
            const next = new Map(prev);
            next.set(activeExam.id, mine);
            return next;
          });
        }
        setLoadingMerit(false);
      },
      (err) => {
        setLoadingMerit(false);
        handleFirestoreError(err, OperationType.LIST, `exams/${activeExam.id}/submissions`);
      }
    );
    return unsub;
  }, [mode, activeExam?.id, user]);

  // Real-time Exam Attendance Tracker (who is taking, submitted, or overdue)
  useEffect(() => {
    if (mode !== 'result' || !activeExam || !user) {
      setAttendanceList([]);
      return;
    }
    const q = query(collection(db, 'exams', activeExam.id, 'attendance'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ExamAttendanceRecord);
        list.sort((a, b) => (a.startedAtMs || 0) - (b.startedAtMs || 0));
        setAttendanceList(list);
      },
      () => {
        // Non-blocking fallback
      }
    );
    return unsub;
  }, [mode, activeExam?.id, user]);

  // Tick live tracker clock every 5s in result view so overdue students transition automatically
  useEffect(() => {
    if (mode !== 'result' || !activeExam) return;
    setTrackerNowMs(Date.now());
    const id = window.setInterval(() => setTrackerNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [mode, activeExam?.id]);

  // Wall-clock deadline countdown (stays accurate even if screen locks or tab switches!)
  useEffect(() => {
    if (mode !== 'taking' || !activeExam || deadlineMs <= 0) return;
    const syncClock = () => {
      const remain = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setSecondsLeft(remain);
    };
    syncClock();
    const id = window.setInterval(syncClock, 500);
    document.addEventListener('visibilitychange', syncClock);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', syncClock);
    };
  }, [mode, activeExam?.id, deadlineMs]);

  // Push compact live timer to Header bar during active exam
  useEffect(() => {
    if (!onActiveTimerChange) return;
    if (mode === 'taking' && activeExam && deadlineMs > 0) {
      onActiveTimerChange({
        examId: activeExam.id,
        title: activeExam.title,
        secondsLeft,
        totalSeconds: Math.max(60, activeExam.durationMinutes * 60),
      });
    } else {
      onActiveTimerChange(null);
    }
  }, [mode, activeExam?.id, activeExam?.title, activeExam?.durationMinutes, deadlineMs, secondsLeft, onActiveTimerChange]);

  // Clear Header timer badge on unmount
  useEffect(() => {
    return () => {
      if (onActiveTimerChange) onActiveTimerChange(null);
    };
  }, [onActiveTimerChange]);

  // Auto-save exam draft to localStorage so refresh / tab switch never loses answers
  useEffect(() => {
    if (mode !== 'taking' || !activeExam || !user || deadlineMs <= 0) return;
    saveExamDraft(user.uid, activeExam.id, {
      startedAtMs,
      deadlineMs,
      answers,
      answerText,
      answerFiles,
      currentIdx,
    });
  }, [mode, activeExam?.id, user, startedAtMs, deadlineMs, answers, answerText, answerFiles, currentIdx]);

  // Auto-submit safely ONCE when wall-clock deadline hits zero (no infinite retry loop!)
  useEffect(() => {
    if (
      mode === 'taking' &&
      deadlineMs > 0 &&
      secondsLeft === 0 &&
      !submitting &&
      !autoSubmittedRef.current &&
      activeExam
    ) {
      autoSubmittedRef.current = true;
      void submitExamNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, deadlineMs, secondsLeft, submitting]);

  function startExam(exam: ExamItem) {
    const isWritten = exam.examMode === 'written';
    const qs = isWritten ? [] : parseQuestions(exam.questionsJson);
    if (!isWritten && qs.length === 0 && !exam.questionPaperUrl) return;

    const existing = mySubmissions.get(exam.id);
    if (existing) {
      if (user) clearExamDraft(user.uid, exam.id);
      setActiveExam(exam);
      setExamQuestions(qs);
      setActiveSubmission(existing);
      setGradingSubId(null);
      setSubmitError('');
      setMode('result');
      return;
    }
    if (exam.status !== 'live') {
      if (user) clearExamDraft(user.uid, exam.id);
      setActiveExam(exam);
      setExamQuestions(qs);
      setActiveSubmission(null);
      setGradingSubId(null);
      setSubmitError('');
      setMode('result');
      return;
    }

    autoSubmittedRef.current = false;
    setSubmitError('');
    setAnswerUploadErr('');
    setConfirmSubmitOpen(false);
    setActiveExam(exam);
    setExamQuestions(qs);
    setShowMcqPaper(Boolean(isWritten));
    setShowMcqExtraBox(false);

    // Helper to record live attendance safely without blocking exam entry
    const recordTakingAttendance = (startTs: number, endTs: number) => {
      if (!user) return;
      const safeName = (profile?.displayName || user.displayName || 'সদস্য').slice(0, 80);
      const safeUsername = (profile?.username || '').trim().toLowerCase().slice(0, 30);
      const safePhoto = profile?.photoURL && isSafePhotoUrl(profile.photoURL)
        ? profile.photoURL.slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX)
        : '';
      void setDoc(doc(db, 'exams', exam.id, 'attendance', user.uid), {
        userId: user.uid,
        displayName: safeName,
        ...(safeUsername ? { username: safeUsername } : {}),
        ...(safePhoto ? { photoURL: safePhoto } : {}),
        status: 'taking',
        startedAtMs: Math.max(1, Math.round(startTs)),
        deadlineMs: Math.max(Math.round(startTs), Math.round(endTs)),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-fatal
      });
    };

    // Resume saved draft automatically if available!
    const draft = user ? loadExamDraft(user.uid, exam.id) : null;
    if (draft && draft.deadlineMs > Date.now() - 60_000) {
      const normalizedAnswers = new Array(qs.length).fill(null).map((_, idx) => {
        const saved = draft.answers[idx];
        return typeof saved === 'number' ? saved : null;
      });
      setAnswers(normalizedAnswers);
      setAnswerText(draft.answerText);
      setAnswerFiles(draft.answerFiles);
      setCurrentIdx(Math.min(draft.currentIdx, Math.max(0, qs.length - 1)));
      setStartedAtMs(draft.startedAtMs);
      setDeadlineMs(draft.deadlineMs);
      setSecondsLeft(Math.max(0, Math.ceil((draft.deadlineMs - Date.now()) / 1000)));
      setMode('taking');
      recordTakingAttendance(draft.startedAtMs, draft.deadlineMs);
      return;
    }

    const now = Date.now();
    const end = now + exam.durationMinutes * 60 * 1000;
    setAnswers(new Array(qs.length).fill(null));
    setCurrentIdx(0);
    setAnswerText('');
    setAnswerFiles([]);
    setStartedAtMs(now);
    setDeadlineMs(end);
    setSecondsLeft(exam.durationMinutes * 60);
    setMode('taking');
    recordTakingAttendance(now, end);
  }

  async function handleUploadAnswerFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || !user) return;
    if (answerFiles.length >= 8) {
      setAnswerUploadErr('একসাথে সর্বোচ্চ ৮টি ছবি বা ফাইল যোগ করা যাবে।');
      return;
    }
    setAnswerUploadErr('');
    setUploadingAnswer(true);
    setAnswerUploadPct(0);

    try {
      const remaining = 8 - answerFiles.length;
      const filesToUpload = Array.from(fileList).slice(0, remaining);
      for (const file of filesToUpload) {
        const kindRaw = detectFileKind(file);
        const folder =
          kindRaw === 'image' ? 'photos' : file.name.toLowerCase().endsWith('.pdf') ? 'pdfs' : 'files';
        const uploaded = await uploadStudyAsset(file, folder, (pct) => setAnswerUploadPct(pct));
        const kind: ExamAnswerFile['kind'] =
          kindRaw === 'image' || isImageUrl(uploaded.url)
            ? 'image'
            : isPdfUrl(uploaded.url, uploaded.name)
            ? 'pdf'
            : 'file';
        setAnswerFiles((prev) => [
          ...prev,
          { url: uploaded.url, name: uploaded.name.slice(0, 120), kind },
        ]);
      }
    } catch (err) {
      setAnswerUploadErr(err instanceof Error ? err.message : 'ফাইল আপলোড করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      setUploadingAnswer(false);
      setAnswerUploadPct(0);
      if (answerCameraRef.current) answerCameraRef.current.value = '';
      if (answerFileRef.current) answerFileRef.current.value = '';
    }
  }

  async function handleUploadQuestionPaper(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file || !user) return;
    setCreateError('');
    setUploadingPaper(true);
    setPaperUploadPct(0);
    try {
      const kindRaw = detectFileKind(file);
      const folder =
        kindRaw === 'image' ? 'photos' : file.name.toLowerCase().endsWith('.pdf') ? 'pdfs' : 'files';
      const uploaded = await uploadStudyAsset(file, folder, (pct) => setPaperUploadPct(pct));
      const kind: 'image' | 'pdf' | 'file' =
        kindRaw === 'image' || isImageUrl(uploaded.url)
          ? 'image'
          : isPdfUrl(uploaded.url, uploaded.name)
          ? 'pdf'
          : 'file';
      setNewPaperUrl(uploaded.url);
      setNewPaperName(uploaded.name.slice(0, 120));
      setNewPaperType(kind);
      // Auto-fill title when uploading question paper if empty
      setNewTitle((prev) =>
        prev.trim()
          ? prev
          : `${newSubject} — ${newExamMode === 'written' ? 'লিখিত পরীক্ষা' : 'মডেল টেস্ট'}`
      );
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'প্রশ্নপত্র আপলোড করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      setUploadingPaper(false);
      setPaperUploadPct(0);
      if (paperCameraRef.current) paperCameraRef.current.value = '';
      if (paperFileRef.current) paperFileRef.current.value = '';
    }
  }

  async function submitExamNow() {
    if (!user || !activeExam || submitting) return;
    setSubmitting(true);
    setConfirmSubmitOpen(false);

    const isWritten = activeExam.examMode === 'written';
    const qs = examQuestions;
    let score = 0;
    let totalQuestions = 1;
    let percentage = 0;
    let passed = false;

    if (isWritten) {
      score = 0;
      totalQuestions = Math.max(1, Math.min(100, activeExam.questionCount || 20));
      percentage = 0;
      passed = false;
    } else {
      qs.forEach((q, idx) => {
        if (answers[idx] === q.correctIndex) score += 1;
      });
      totalQuestions = Math.max(1, qs.length);
      percentage = Math.round((score / totalQuestions) * 100);
      passed = percentage >= activeExam.passPercent;
    }

    const durationSeconds = Math.max(1, Math.min(18000, Math.round((Date.now() - startedAtMs) / 1000)));
    const answersJson = JSON.stringify(answers).slice(0, FIELD_LIMITS.EXAM_ANSWERS_JSON_MAX);
    const trimmedAnswerText = answerText.trim().slice(0, 4000);
    const answerFilesJson =
      answerFiles.length > 0 ? JSON.stringify(answerFiles).slice(0, 8000) : '';

    const submission: ExamSubmission = {
      id: user.uid,
      examId: activeExam.id,
      userId: user.uid,
      userName: (profile?.displayName || user.displayName || 'সদস্য').slice(0, 80),
      userPhoto: (profile?.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
      studentClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
      score,
      totalQuestions,
      percentage,
      passed,
      durationSeconds,
      answersJson,
      ...(trimmedAnswerText ? { answerText: trimmedAnswerText } : {}),
      ...(answerFilesJson ? { answerFilesJson } : {}),
      graded: !isWritten,
      teacherNote: '',
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
    };

    setSubmitError('');
    try {
      const safeName = (profile?.displayName || user.displayName || 'সদস্য').slice(0, 80);
      const safeUsername = (profile?.username || '').trim().toLowerCase().slice(0, 30);
      const safePhoto = profile?.photoURL && isSafePhotoUrl(profile.photoURL)
        ? profile.photoURL.slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX)
        : '';
      const attStartMs = Math.max(1, Math.round(startedAtMs || Date.now()));
      const attDeadlineMs = Math.max(attStartMs, Math.round(deadlineMs || Date.now()));

      const batch = writeBatch(db);
      batch.set(doc(db, 'exams', activeExam.id, 'submissions', user.uid), {
        ...submission,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', activeExam.id), {
        submissionsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'exams', activeExam.id, 'attendance', user.uid), {
        userId: user.uid,
        displayName: safeName,
        ...(safeUsername ? { username: safeUsername } : {}),
        ...(safePhoto ? { photoURL: safePhoto } : {}),
        status: 'submitted',
        startedAtMs: attStartMs,
        deadlineMs: attDeadlineMs,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // Automatic @mention announcement in #exam-help chat!
      const tag = buildMentionTag(safeName, safeUsername);
      const estTotal = (activeExam.submissionsCount || 0) + 1;
      void postExamBotMessage(
        user.uid,
        `✅ ${tag} (${safeName}) — "${activeExam.title}" পরীক্ষাটি সফলভাবে জমা দিয়েছেন! (মোট জমা: ${estTotal} জন)`
      ).catch(() => {
        // Non-blocking
      });

      clearExamDraft(user.uid, activeExam.id);
      setMySubmissions((prev) => {
        const next = new Map(prev);
        next.set(activeExam.id, submission);
        return next;
      });
      setActiveSubmission(submission);
      setDeadlineMs(0);
      setMode('result');
    } catch (err) {
      setSubmitError('ইন্টারনেট বা সার্ভারের সমস্যার কারণে উত্তর জমা হয়নি। নিচের "আবার জমা দাও" বাটনে ট্যাপ করো।');
      handleFirestoreError(err, OperationType.CREATE, `exams/${activeExam.id}/submissions/${user.uid}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveGrade(sub: ExamSubmission) {
    if (!isAdmin || !activeExam || savingGrade) return;
    const maxMarks = Math.max(1, sub.totalQuestions || activeExam.questionCount || 20);
    if (gradeScoreInput.trim() === '') {
      setGradeError('অনুগ্রহ করে প্রাপ্ত নম্বর লিখো।');
      return;
    }
    const parsedScore = Math.round(Number(gradeScoreInput));
    if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > maxMarks) {
      setGradeError(`নম্বর অবশ্যই ০ থেকে ${maxMarks}-এর মধ্যে হতে হবে।`);
      return;
    }
    const percentage = Math.round((parsedScore / maxMarks) * 100);
    const passed = percentage >= activeExam.passPercent;
    const cleanNote = gradeNoteInput.trim().slice(0, 600);
    const reportJson = aiDraftReport
      ? safeCompactAiReportJson(aiDraftReport)
      : sub.aiReportJson || '';

    setSavingGrade(true);
    setGradeError('');
    try {
      await updateDoc(doc(db, 'exams', activeExam.id, 'submissions', sub.userId), {
        score: parsedScore,
        totalQuestions: maxMarks,
        percentage,
        passed,
        graded: true,
        teacherNote: cleanNote,
        ...(reportJson ? { aiReportJson: reportJson } : {}),
      });

      const updatedSub: ExamSubmission = {
        ...sub,
        score: parsedScore,
        totalQuestions: maxMarks,
        percentage,
        passed,
        graded: true,
        teacherNote: cleanNote,
        ...(reportJson ? { aiReportJson: reportJson } : {}),
      };
      setMeritList((prev) => {
        const next = prev.map((item) => (item.userId === sub.userId ? updatedSub : item));
        next.sort((a, b) => {
          const aGraded = a.graded !== false;
          const bGraded = b.graded !== false;
          if (aGraded !== bGraded) return aGraded ? -1 : 1;
          if (b.score !== a.score) return b.score - a.score;
          return (a.durationSeconds ?? 99999) - (b.durationSeconds ?? 99999);
        });
        return next;
      });
      if (activeSubmission?.userId === sub.userId) {
        setActiveSubmission(updatedSub);
      }
      if (user?.uid === sub.userId) {
        setMySubmissions((prev) => {
          const next = new Map(prev);
          next.set(activeExam.id, updatedSub);
          return next;
        });
      }
      setGradingSubId(null);
      setAiDraftReport(null);
      setSingleBotSteps([]);
      setSingleBotWarnings([]);
      setSingleBotPoints(null);
      setSingleBotMentionText('');
    } catch (err) {
      setGradeError('নম্বর সেভ করা যায়নি। আবার চেষ্টা করো।');
      handleFirestoreError(err, OperationType.UPDATE, `exams/${activeExam.id}/submissions/${sub.userId}`);
    } finally {
      setSavingGrade(false);
    }
  }

  // Decode Answer Key cleanly for current active exam (auto-uses MCQ options or written KEY entries)
  const activeAnswerKey = useMemo(() => {
    if (!activeExam) return [];
    return decodeAnswerKeyFromExam(activeExam, examQuestions);
  }, [activeExam, examQuestions]);

  // Sync Answer Key editor text when switching active exam
  useEffect(() => {
    if (!activeExam) {
      setEditAnswerKeyText('');
      setShowKeyEditor(false);
      setBatchSteps([]);
      setBatchNotice('');
      return;
    }
    setEditAnswerKeyText(formatAnswerKeyToText(decodeAnswerKeyFromExam(activeExam, examQuestions)));
  }, [activeExam?.id, activeExam?.questionsJson, examQuestions]);

  function handleRunSingleBotPipeline(sub: ExamSubmission) {
    if (!activeExam || !isAdmin) return;
    const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
    const manualNum =
      activeExam.examMode === 'written' && activeAnswerKey.length === 0 && gradeScoreInput.trim() !== ''
        ? Number(gradeScoreInput)
        : null;
    const res = runExamAutomationPipeline({
      exam: activeExam,
      submission: sub,
      mcqQuestions: examQuestions,
      answerKey: activeAnswerKey,
      studentName: m.displayName,
      studentUsername: m.username,
      manualScoreOverride: manualNum,
    });
    setAiDraftReport(res.report);
    setSingleBotSteps(res.botSteps);
    setSingleBotWarnings(res.warnings);
    setSingleBotPoints(res.computedPoints);
    setSingleBotMentionText(res.mentionPointText);
    setGradeScoreInput(String(res.report.suggestedScore));
    setGradeNoteInput(buildAutoNoteFromReport(res.report));
    setGradeError('');
  }

  async function handleSaveAnswerKey() {
    if (!activeExam || !isAdmin || savingKey) return;
    setSavingKey(true);
    try {
      const entries = parseAnswerKeyText(editAnswerKeyText);
      const packed = encodeAnswerKeyIntoQuestionsJson(entries);
      if (packed.length > FIELD_LIMITS.EXAM_QUESTIONS_JSON_MAX) {
        setBatchNotice('উত্তরমালা অনেক বড় হয়ে গেছে — কিছু লাইন কমাও।');
        return;
      }
      await updateDoc(doc(db, 'exams', activeExam.id), {
        questionsJson: packed,
        updatedAt: serverTimestamp(),
      });
      setActiveExam((prev) => (prev ? { ...prev, questionsJson: packed } : prev));
      setShowKeyEditor(false);
      setBatchNotice(`✅ উত্তরমালা সেভ হয়েছে (${entries.length}টি প্রশ্ন) — এখন ৮-বট অটো যাচাই চালাতে পারো!`);
      window.setTimeout(() => setBatchNotice(''), 4500);
    } catch {
      setBatchNotice('উত্তরমালা সেভ করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      setSavingKey(false);
    }
  }

  async function handleMentionSingleStudentPoints(sub: ExamSubmission, customText?: string) {
    if (!user || !isAdmin || !activeExam || sendingMention) return;
    const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
    const maxMarks = Math.max(1, sub.totalQuestions || activeExam.questionCount || 20);
    const score =
      gradingSubId === sub.userId && gradeScoreInput.trim() !== ''
        ? Math.max(0, Math.min(maxMarks, Math.round(Number(gradeScoreInput) || 0)))
        : sub.score;
    const pct = Math.round((score / maxMarks) * 100);
    const passed = pct >= activeExam.passPercent;
    const gradeLetter = computeGradeLetter(pct, passed);
    const pts = singleBotPoints !== null && gradingSubId === sub.userId
      ? singleBotPoints
      : computeExamPoints(pct, passed);
    const tag = buildMentionTag(m.displayName, m.username);
    const msg =
      customText ||
      `🎉 ${tag} (${m.displayName}) — "${activeExam.title}" ফলাফল প্রকাশ!\n` +
      `📊 নম্বর: ${score}/${maxMarks} (${pct}%) · গ্রেড: ${gradeLetter} · ${passed ? '✅ উত্তীর্ণ' : '❌ অনুত্তীর্ণ'}\n` +
      `⭐ অর্জিত পয়েন্ট: +${pts} পয়েন্ট!`;

    setSendingMention(true);
    try {
      await postExamBotMessage(user.uid, msg);
      if (isSiteOwner) {
        const key = getPointsAwardKey(activeExam.id, sub.userId);
        if (localStorage.getItem(key) !== '1') {
          try {
            await updateDoc(doc(db, 'users', sub.userId), {
              points: increment(pts),
              updatedAt: serverTimestamp(),
            });
            localStorage.setItem(key, '1');
          } catch {
            // Non-blocking if profile not yet synced
          }
        }
      }
      setBatchNotice(`✅ ${tag}-কে মেনশন করে ফলাফল ও +${pts} পয়েন্ট #exam-help চ্যানেলে পাঠানো হয়েছে!`);
      window.setTimeout(() => setBatchNotice(''), 4500);
    } catch {
      setBatchNotice('চ্যাটে মেনশন পাঠানো যায়নি — একটু পরে আবার চেষ্টা করো।');
    } finally {
      setSendingMention(false);
    }
  }

  async function handleRunBatchAutomation() {
    if (!user || !isAdmin || !activeExam || batchRunning || meritList.length === 0) return;
    setBatchRunning(true);
    setBatchNotice('');
    try {
      const updatedList: ExamSubmission[] = [];
      let sampleSteps: AutomationBotStep[] = [];
      let warnCount = 0;

      for (const sub of meritList) {
        const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
        // For written exams without answer key, preserve admin's existing score while still running all 8 bots
        const manualOverride =
          activeExam.examMode === 'written' && activeAnswerKey.length === 0 ? sub.score : null;
        const pipe = runExamAutomationPipeline({
          exam: activeExam,
          submission: sub,
          mcqQuestions: examQuestions,
          answerKey: activeAnswerKey,
          studentName: m.displayName,
          studentUsername: m.username,
          manualScoreOverride: manualOverride,
        });
        const reportJson = safeCompactAiReportJson(pipe.report);
        const note = buildAutoNoteFromReport(pipe.report);
        const maxMarks = pipe.report.totalMarks;
        const nextSub: ExamSubmission = {
          ...sub,
          score: pipe.report.suggestedScore,
          totalQuestions: maxMarks,
          percentage: pipe.percentage,
          passed: pipe.passed,
          graded: true,
          teacherNote: note,
          aiReportJson: reportJson,
        };
        await updateDoc(doc(db, 'exams', activeExam.id, 'submissions', sub.userId), {
          score: nextSub.score,
          totalQuestions: nextSub.totalQuestions,
          percentage: nextSub.percentage,
          passed: nextSub.passed,
          graded: true,
          teacherNote: note,
          aiReportJson: reportJson,
        });
        updatedList.push(nextSub);
        sampleSteps = pipe.botSteps;
        if (pipe.warnings.length > 0) warnCount += 1;
      }

      updatedList.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.durationSeconds ?? 99999) - (b.durationSeconds ?? 99999);
      });
      setMeritList(updatedList);
      setBatchSteps(sampleSteps);
      setBatchNotice(
        `✅ ৮টি বট মোট ${updatedList.length}টি খাতা চেক, রিসেক ও যোগ করে সেভ করেছে!` +
        (warnCount > 0 ? ` (${warnCount}টি খাতায় সতর্কতা — চাইলে খাতা দেখো থেকে যাচাই করো)` : '')
      );
    } catch {
      setBatchNotice('সব খাতা অটো চেক করতে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করো।');
    } finally {
      setBatchRunning(false);
    }
  }

  async function handleAnnounceBatchPoints() {
    if (!user || !isAdmin || !activeExam || sendingMention || meritList.length === 0) return;
    setSendingMention(true);
    try {
      const gradedSorted = [...meritList].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.durationSeconds ?? 99999) - (b.durationSeconds ?? 99999);
      });
      const rows = gradedSorted.map((sub, idx) => {
        const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
        const rank = idx + 1;
        const pct = Math.round((sub.score / Math.max(1, sub.totalQuestions)) * 100);
        const passed = pct >= activeExam.passPercent;
        const gradeLetter = computeGradeLetter(pct, passed);
        const points = computeExamPoints(pct, passed, rank);
        return {
          userId: sub.userId,
          displayName: m.displayName,
          username: m.username,
          score: sub.score,
          totalMarks: sub.totalQuestions,
          percentage: pct,
          passed,
          gradeLetter,
          points,
          rank,
        };
      });

      const msg = buildBatchPointsAnnouncement({ exam: activeExam, rows });
      await postExamBotMessage(user.uid, msg);

      // If Site Owner clicks, also award real Firestore profile points safely once per student per exam
      let awardedReal = 0;
      if (isSiteOwner) {
        for (const r of rows) {
          const key = getPointsAwardKey(activeExam.id, r.userId);
          try {
            if (localStorage.getItem(key) === '1') continue;
            await updateDoc(doc(db, 'users', r.userId), {
              points: increment(r.points),
              updatedAt: serverTimestamp(),
            });
            localStorage.setItem(key, '1');
            awardedReal += 1;
          } catch {
            // Skip silently if a member profile cannot be incremented
          }
        }
      }

      setBatchNotice(
        `🎉 ${rows.length} জনকে @মেনশন করে মেধা তালিকা ও পয়েন্ট #exam-help চ্যানেলে ঘোষণা করা হয়েছে!` +
        (awardedReal > 0 ? ` (${awardedReal} জনের প্রোফাইলে পয়েন্ট যোগ হয়েছে)` : '')
      );
      window.setTimeout(() => setBatchNotice(''), 5500);
    } catch {
      setBatchNotice('পয়েন্ট ঘোষণা পাঠানো যায়নি। আবার চেষ্টা করো।');
    } finally {
      setSendingMention(false);
    }
  }

  // Derive live attendance groups for Exam Automation Tracker
  const liveTracker = useMemo(() => {
    const submittedMap = new Map<string, { displayName: string; username?: string }>();
    for (const s of meritList) {
      const m = resolveMember(s.userId, s.userName, s.userPhoto);
      submittedMap.set(s.userId, { displayName: m.displayName, username: m.username });
    }
    for (const a of attendanceList) {
      if (a.status === 'submitted' && !submittedMap.has(a.userId)) {
        const m = resolveMember(a.userId, a.displayName, a.photoURL);
        submittedMap.set(a.userId, { displayName: m.displayName, username: a.username || m.username });
      }
    }
    const takingActive: ExamAttendanceRecord[] = [];
    const overdue: ExamAttendanceRecord[] = [];
    for (const a of attendanceList) {
      if (a.status !== 'taking' || submittedMap.has(a.userId)) continue;
      if (a.deadlineMs <= trackerNowMs) {
        overdue.push(a);
      } else {
        takingActive.push(a);
      }
    }
    return {
      submitted: Array.from(submittedMap.entries()).map(([userId, info]) => ({ userId, ...info })),
      takingActive,
      overdue,
    };
  }, [attendanceList, meritList, trackerNowMs, resolveMember]);

  async function sendTrackerMentionUpdate(reason: 'overdue-auto' | 'manual') {
    if (!user || !isAdmin || !activeExam || sendingMention) return;
    const { submitted, takingActive, overdue } = liveTracker;
    if (reason === 'overdue-auto' && overdue.length === 0) return;

    const lines: string[] = [`📢 এক্সাম অটোমেশন আপডেট — "${activeExam.title}"`];
    if (overdue.length > 0) {
      const tags = overdue.map((a) => buildMentionTag(a.displayName, a.username)).join(' ');
      lines.push(`⏰ সময় শেষ! ${tags} — তোমাদের পরীক্ষার সময় শেষ হয়ে গেছে, এখনই উত্তরপত্র জমা দাও!`);
    }
    if (submitted.length > 0) {
      const doneNames = submitted.slice(0, 12).map((s) => s.displayName).join(', ');
      lines.push(`✅ জমা দিয়েছেন (${submitted.length} জন): ${doneNames}${submitted.length > 12 ? '...' : ''}`);
    }
    if (takingActive.length > 0) {
      const activeTags = takingActive.slice(0, 10).map((a) => buildMentionTag(a.displayName, a.username)).join(', ');
      lines.push(`⏳ এখনো পরীক্ষা দিচ্ছেন (${takingActive.length} জন): ${activeTags}`);
    }
    if (overdue.length === 0 && submitted.length === 0 && takingActive.length === 0) {
      lines.push('এখনো কেউ এই পরীক্ষাটি শুরু করেনি।');
    }

    setSendingMention(true);
    try {
      await postExamBotMessage(user.uid, lines.join('\n'));
      setMentionNotice('#exam-help চ্যানেলে মেনশন ও স্ট্যাটাস পাঠানো হয়েছে!');
      window.setTimeout(() => setMentionNotice(''), 4000);
    } catch {
      setMentionNotice('মেসেজ পাঠানো যায়নি — একটু পরে আবার চেষ্টা করো।');
      window.setTimeout(() => setMentionNotice(''), 4000);
    } finally {
      setSendingMention(false);
    }
  }

  // Automatically @mention overdue students in #exam-help ONCE per exam+student set
  useEffect(() => {
    if (mode !== 'result' || !isAdmin || !user || !activeExam) return;
    if (liveTracker.overdue.length === 0) return;
    const uidsKey = liveTracker.overdue
      .map((a) => a.userId)
      .sort()
      .join(',');
    const lsKey = getOverduePingKey(activeExam.id, uidsKey);
    try {
      if (localStorage.getItem(lsKey) === '1') return;
      localStorage.setItem(lsKey, '1');
    } catch {
      return;
    }
    void sendTrackerMentionUpdate('overdue-auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isAdmin, user, activeExam?.id, liveTracker.overdue.length]);

  function handleAutoFillFromBank(count: number) {
    const bankQs = getOfflineQuizQuestions(newSubject, '', 'Bangla', count);
    setDraftQuestions(
      bankQs.map((q) => ({
        question: q.question,
        options: [...q.options.slice(0, 4)],
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      }))
    );
    if (!newTitle.trim()) {
      setNewTitle(`${newSubject} — মডেল টেস্ট`);
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !isAdmin || creating) return;
    if (uploadingPaper) {
      setCreateError('প্রশ্নপত্র আপলোড শেষ হওয়া পর্যন্ত একটু অপেক্ষা করো।');
      return;
    }

    const cleanTitle = newTitle.trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
    if (cleanTitle.length < FIELD_LIMITS.EXAM_TITLE_MIN) {
      setCreateError('পরীক্ষার শিরোনাম অন্তত ৩ অক্ষরের হতে হবে।');
      return;
    }

    let validQs: QuizQuestion[] = [];
    let questionsJson = '[]';
    let questionCount = 0;

    if (newExamMode === 'mcq') {
      validQs = draftQuestions
        .map((q) => {
          const filteredOpts: string[] = [];
          let remappedCorrect = 0;
          q.options.forEach((rawOpt, origIdx) => {
            const trimmed = rawOpt.trim();
            if (!trimmed) return;
            if (origIdx === q.correctIndex) remappedCorrect = filteredOpts.length;
            filteredOpts.push(trimmed);
          });
          return {
            question: q.question.trim(),
            options: filteredOpts,
            correctIndex: remappedCorrect < filteredOpts.length ? remappedCorrect : 0,
            explanation: q.explanation.trim(),
          };
        })
        .filter((q) => q.question && q.options.length >= 2);

      if (validQs.length === 0) {
        setCreateError('অন্তত ১টি পূর্ণ MCQ প্রশ্ন ও উত্তর অপশন যোগ করো (অথবা উপরে "লিখিত / ছবি প্রশ্নপত্র" বেছে নাও)।');
        return;
      }
      questionsJson = JSON.stringify(validQs);
      if (questionsJson.length > FIELD_LIMITS.EXAM_QUESTIONS_JSON_MAX) {
        setCreateError('প্রশ্নগুলো অনেক বড় হয়ে গেছে—কিছু প্রশ্ন কমিয়ে দাও।');
        return;
      }
      questionCount = validQs.length;
    } else {
      if (!newPaperUrl && !newDesc.trim()) {
        setCreateError('ফোন থেকে প্রশ্নপত্রের ছবি/PDF আপলোড করো অথবা নিচে পরীক্ষার নির্দেশনা/প্রশ্ন লিখে দাও।');
        return;
      }
      questionCount = Math.max(1, Math.min(100, Math.round(Number(newTotalMarks) || 20)));
      if (newAnswerKeyText.trim()) {
        const keyEntries = parseAnswerKeyText(newAnswerKeyText);
        if (keyEntries.length > 0) {
          questionsJson = encodeAnswerKeyIntoQuestionsJson(keyEntries);
        }
      }
    }

    setCreating(true);
    setCreateError('');
    const examId = generateSafeId('exam');
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'exams', examId), {
        id: examId,
        title: cleanTitle,
        description: newDesc.trim().slice(0, FIELD_LIMITS.EXAM_DESC_MAX),
        subject: newSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
        studentClass: newClass,
        durationMinutes: Math.max(1, Math.min(180, Math.round(Number(newDuration) || 15))),
        passPercent: Math.max(0, Math.min(100, Math.round(Number(newPassPercent) || 40))),
        questionCount,
        questionsJson,
        examMode: newExamMode,
        ...(newPaperUrl ? { questionPaperUrl: newPaperUrl } : {}),
        ...(newPaperName ? { questionPaperName: newPaperName.slice(0, 140) } : {}),
        ...(newPaperType ? { questionPaperType: newPaperType } : {}),
        status: 'live',
        submissionsCount: 0,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'অ্যাডমিন').slice(0, 80),
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setShowCreate(false);
      setNewTitle('');
      setNewDesc('');
      setNewAnswerKeyText('');
      setNewPaperUrl('');
      setNewPaperName('');
      setNewPaperType('');
      setDraftQuestions([{ question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' }]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `exams/${examId}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleStatus(exam: ExamItem) {
    if (!isAdmin) return;
    const nextStatus = exam.status === 'live' ? 'closed' : 'live';
    try {
      await updateDoc(doc(db, 'exams', exam.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `exams/${exam.id}`);
    }
  }

  async function handleDeleteExam(exam: ExamItem) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'exams', exam.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${exam.id}`);
    }
  }

  const filteredExams = useMemo(() => {
    return exams.filter((ex) => {
      if (classFilter === 'All Classes') return true;
      return ex.studentClass === classFilter || ex.studentClass === 'All Classes';
    });
  }, [exams, classFilter]);

  // Shared Question Paper renderer (image zoom / PDF viewer / file download)
  function renderQuestionPaper(exam: ExamItem) {
    if (!exam.questionPaperUrl) return null;
    const paperIsImage = exam.questionPaperType === 'image' || isImageUrl(exam.questionPaperUrl);
    const paperIsPdf = exam.questionPaperType === 'pdf' || isPdfUrl(exam.questionPaperUrl, exam.questionPaperName);
    const dlUrl = toDownloadUrl(exam.questionPaperUrl);

    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-amber-900 dark:text-amber-300 inline-flex items-center gap-1.5">
            {paperIsImage ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
            {exam.questionPaperName || 'সংযুক্ত প্রশ্নপত্র'}
          </p>
          <div className="flex items-center gap-2">
            {paperIsImage && (
              <button
                type="button"
                onClick={() =>
                  setZoomImageUrl({
                    url: exam.questionPaperUrl!,
                    name: exam.questionPaperName || 'প্রশ্নপত্র',
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" /> বড় করে দেখো
              </button>
            )}
            <a
              href={dlUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={getDownloadAttr(exam.questionPaperUrl, exam.questionPaperName)}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-teal-800"
            >
              <Download className="h-3.5 w-3.5" /> ডাউনলোড
            </a>
          </div>
        </div>

        {paperIsImage ? (
          <button
            type="button"
            onClick={() =>
              setZoomImageUrl({
                url: exam.questionPaperUrl!,
                name: exam.questionPaperName || 'প্রশ্নপত্র',
              })
            }
            className="block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-zoom-in"
          >
            <img
              src={exam.questionPaperUrl}
              alt={exam.questionPaperName || 'প্রশ্নপত্র'}
              className="w-full max-h-[520px] object-contain mx-auto"
            />
          </button>
        ) : paperIsPdf ? (
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <PdfCanvasViewer url={exam.questionPaperUrl} fileName={exam.questionPaperName} />
          </div>
        ) : (
          <a
            href={exam.questionPaperUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> ফাইলটি খোলো
          </a>
        )}
      </div>
    );
  }

  // Reusable Student Answer Upload & Message Box
  function renderAnswerUploadBox(isRequiredStyle: boolean) {
    return (
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
        isRequiredStyle
          ? 'border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/20'
          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
      }`}>
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
            <Camera className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            {isRequiredStyle ? 'খাতার ছবি তোলো / ফাইল দাও / উত্তর লিখো' : 'খাতার ছবি বা মেসেজ যোগ করো (ঐচ্ছিক)'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            সরাসরি ফোনের ক্যামেরা দিয়ে খাতার ছবি তুলে দাও (সর্বোচ্চ ৮ পৃষ্ঠা), গ্যালারি থেকে PDF/ছবি আপলোড করো, অথবা নিচে লিখে মেসেজ করো।
          </p>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={answerCameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleUploadAnswerFiles(e.target.files)}
          className="hidden"
        />
        <input
          ref={answerFileRef}
          type="file"
          accept="image/*,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.ods,.odp,.rtf,.txt,.md,.csv,.epub,.zip,.rar,.7z,audio/*"
          multiple
          onChange={(e) => void handleUploadAnswerFiles(e.target.files)}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={uploadingAnswer || answerFiles.length >= 8}
            onClick={() => answerCameraRef.current?.click()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-xs sm:text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
          >
            <Camera className="h-4 w-4" />
            ক্যামেরা দিয়ে ছবি তোলো
          </button>
          <button
            type="button"
            disabled={uploadingAnswer || answerFiles.length >= 8}
            onClick={() => answerFileRef.current?.click()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:border-teal-600 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            গ্যালারি / PDF আপলোড
          </button>
        </div>

        {uploadingAnswer && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-semibold text-teal-700 dark:text-teal-400">
              <span>ফোন থেকে আপলোড হচ্ছে...</span>
              <span className="font-mono-num">{answerUploadPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-teal-600 transition-all duration-150"
                style={{ width: `${answerUploadPct}%` }}
              />
            </div>
          </div>
        )}

        {answerUploadErr && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{answerUploadErr}</p>
        )}

        {/* Uploaded Answer Pages Preview */}
        {answerFiles.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {answerFiles.map((f, idx) => (
              <div
                key={`${f.url}-${idx}`}
                className="relative group rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden"
              >
                {f.kind === 'image' ? (
                  <button
                    type="button"
                    onClick={() => setZoomImageUrl({ url: f.url, name: f.name })}
                    className="block w-full h-24 cursor-zoom-in"
                  >
                    <img src={f.url} alt={f.name} className="w-full h-full object-cover" />
                  </button>
                ) : (
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center justify-center h-24 p-2 text-center gap-1 text-slate-700 dark:text-slate-200"
                  >
                    <FileText className="h-6 w-6 text-teal-700 dark:text-teal-400" />
                    <span className="text-[10px] font-semibold line-clamp-2">{f.name}</span>
                  </a>
                )}
                <span className="absolute bottom-1 left-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  পৃষ্ঠা {idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => setAnswerFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute top-1 right-1 h-6 w-6 flex items-center justify-center rounded-full bg-rose-600 text-white shadow-sm cursor-pointer"
                  aria-label="মুছে ফেলো"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Written Answer / Message Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <MessageSquareText className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              লিখিত উত্তর / মেসেজ
            </span>
            <span className="font-mono-num text-[11px] text-slate-400">{answerText.length}/4000</span>
          </div>
          <textarea
            rows={isRequiredStyle ? 5 : 3}
            maxLength={4000}
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
            placeholder={
              isRequiredStyle
                ? 'এখানে তোমার উত্তর লিখো অথবা খাতার ছবি তুলে ওপরে আপলোড করো...'
                : 'চাইলে এখানে তোমার সমাধান বা কোনো মেসেজ লিখে দাও...'
            }
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>
    );
  }

  // Reusable Automation Report Card (used in both Admin Grading Panel & Student Result View)
  function renderAiReportCard(report: ExamAiReport, compactTitle: string) {
    return (
      <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/25 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-teal-900 dark:text-teal-200 inline-flex items-center gap-1.5">
            <Bot className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            {compactTitle}
          </p>
          <span className="rounded-md bg-teal-700 px-2 py-0.5 text-[11px] font-bold text-white font-mono-num">
            চূড়ান্ত নম্বর: {report.suggestedScore}/{report.totalMarks}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-emerald-100/80 dark:bg-emerald-950/60 py-1.5 px-2">
            <p className="font-mono-num text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
              {report.correctCount}
            </p>
            <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">সঠিক</p>
          </div>
          <div className="rounded-lg bg-rose-100/80 dark:bg-rose-950/60 py-1.5 px-2">
            <p className="font-mono-num text-sm font-extrabold text-rose-800 dark:text-rose-300">
              {report.wrongCount}
            </p>
            <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-400">ভুল / বাকি</p>
          </div>
          <div className="rounded-lg bg-amber-100/80 dark:bg-amber-950/60 py-1.5 px-2">
            <p className="font-mono-num text-sm font-extrabold text-amber-800 dark:text-amber-300">
              {report.partialCount}
            </p>
            <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">আংশিক</p>
          </div>
        </div>

        {report.summary && (
          <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed bg-white/80 dark:bg-slate-900/70 rounded-lg p-2.5 border border-indigo-100 dark:border-indigo-900/60">
            {report.summary}
          </p>
        )}

        {report.items.length > 0 && (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
            {report.items.map((item, idx) => {
              const badgeCls =
                item.status === 'correct'
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                  : item.status === 'partial'
                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                  : 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300';
              const badgeLabel =
                item.status === 'correct'
                  ? 'সঠিক'
                  : item.status === 'partial'
                  ? 'আংশিক'
                  : item.status === 'unanswered'
                  ? 'উত্তর নেই'
                  : 'ভুল';
              return (
                <div
                  key={`${item.questionLabel}-${idx}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-2.5 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{item.questionLabel}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badgeCls}`}>{badgeLabel}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-800 dark:text-slate-200">লেখা উত্তর:</strong> {item.studentAnswer}
                  </p>
                  {item.status !== 'correct' && (
                    <p className="text-emerald-800 dark:text-emerald-300">
                      <strong>সঠিক উত্তর:</strong> {item.expectedAnswer}
                    </p>
                  )}
                  {item.feedback && <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.feedback}</p>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // --- Mode: Taking Exam ---
  if (mode === 'taking' && activeExam) {
    const isWritten = activeExam.examMode === 'written';
    const q = examQuestions[currentIdx];
    const answeredCount = isWritten
      ? (answerFiles.length > 0 || answerText.trim().length > 0 ? 1 : 0)
      : answers.filter((a) => a !== null).length;
    const urgent = secondsLeft <= 60;
    const warn = secondsLeft <= 180 && !urgent;

    const totalDurSec = Math.max(60, activeExam.durationMinutes * 60);
    const remainPct = Math.max(0, Math.min(100, (secondsLeft / totalDurSec) * 100));

    return (
      <div className="mx-auto max-w-3xl px-3 sm:px-6 py-4 sm:py-6 pb-20 space-y-4">
        {/* Compact Sticky Top Timer Bar with live progress bar */}
        <div className="sticky top-[calc(7.6rem+env(safe-area-inset-top,0px))] md:top-16 z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md overflow-hidden shadow-sm">
          <div className="px-3.5 py-2 flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{activeExam.title}</p>
              <p className="text-[11px] text-slate-500">
                {isWritten
                  ? `লিখিত · পূর্ণমান ${activeExam.questionCount} · অটো-সেভ চালু`
                  : (
                    <>
                      উত্তর <span className="font-mono-num font-bold">{answeredCount}</span>/{examQuestions.length} · অটো-সেভ চালু
                    </>
                  )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono-num text-xs font-extrabold ${
                  urgent
                    ? 'bg-rose-600 text-white animate-pulse'
                    : warn
                    ? 'bg-amber-500 text-white'
                    : 'bg-teal-700 text-white'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatTimer(secondsLeft)}
              </div>
              <button
                type="button"
                disabled={submitting || uploadingAnswer || (isWritten && answerFiles.length === 0 && !answerText.trim())}
                onClick={() => setConfirmSubmitOpen(true)}
                className="hidden sm:inline-flex items-center rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
              >
                জমা দাও
              </button>
            </div>
          </div>
          <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-500 ${
                urgent ? 'bg-rose-600' : warn ? 'bg-amber-500' : 'bg-teal-600'
              }`}
              style={{ width: `${remainPct}%` }}
            />
          </div>
        </div>

        {/* Submission error & safe retry banner */}
        {submitError && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">{submitError}</p>
            <button
              type="button"
              disabled={submitting || uploadingAnswer}
              onClick={() => void submitExamNow()}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {submitting ? 'জমা হচ্ছে...' : 'আবার জমা দাও'}
            </button>
          </div>
        )}

        {/* Written Exam Interface */}
        {isWritten ? (
          <div className="space-y-4">
            {activeExam.description && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-1.5">
                <p className="text-xs font-bold text-teal-700 dark:text-teal-400">পরীক্ষার নির্দেশনা / প্রশ্ন</p>
                <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {activeExam.description}
                </p>
              </div>
            )}

            {renderQuestionPaper(activeExam)}

            {renderAnswerUploadBox(true)}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMode('list');
                  setActiveExam(null);
                }}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> বাতিল
              </button>
              <button
                type="button"
                disabled={uploadingAnswer || (answerFiles.length === 0 && !answerText.trim())}
                onClick={() => setConfirmSubmitOpen(true)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <ClipboardCheck className="h-4 w-4" /> উত্তরপত্র জমা দাও
              </button>
            </div>
          </div>
        ) : (
          /* MCQ Exam Interface */
          q && (
            <>
              {activeExam.questionPaperUrl && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowMcqPaper((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2 text-xs font-bold text-amber-900 dark:text-amber-300 cursor-pointer"
                  >
                    <ImageIcon className="h-4 w-4" />
                    {showMcqPaper ? 'প্রশ্নপত্র লুকাও' : 'সংযুক্ত প্রশ্নপত্র (ছবি/PDF) দেখো'}
                  </button>
                  {showMcqPaper && renderQuestionPaper(activeExam)}
                </div>
              )}

              {/* Question Navigator */}
              <div className="flex flex-wrap gap-1.5">
                {examQuestions.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setCurrentIdx(i)}
                    className={`h-9 w-9 rounded-lg text-xs font-bold font-mono-num cursor-pointer transition-colors ${
                      i === currentIdx
                        ? 'bg-teal-700 text-white'
                        : answers[i] !== null
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>

              {/* Current Question Card */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-5">
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  প্রশ্ন {currentIdx + 1} / {examQuestions.length}
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  {q.question}
                </h2>

                <div className="space-y-2.5">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[currentIdx] === optIdx;
                    const label = ['ক', 'খ', 'গ', 'ঘ'][optIdx] || String(optIdx + 1);
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => {
                            const next = [...prev];
                            next[currentIdx] = optIdx;
                            return next;
                          })
                        }
                        className={`w-full flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                          selected
                            ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-800 dark:text-slate-100 hover:border-teal-500'
                        }`}
                      >
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold shrink-0 ${
                            selected
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {label}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" /> আগেরটি
                  </button>

                  {currentIdx < examQuestions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIdx((i) => Math.min(examQuestions.length - 1, i + 1))}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                    >
                      পরবর্তী <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSubmitOpen(true)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <ClipboardCheck className="h-4 w-4" /> পরীক্ষা জমা দাও
                    </button>
                  )}
                </div>
              </section>

              {/* Optional Rough Work Photo / Message for MCQ Exam */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowMcqExtraBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {showMcqExtraBox
                    ? 'খাতার ছবি / মেসেজ বক্স লুকাও'
                    : `চাইলে খাতার ছবি বা মেসেজ যোগ করো${answerFiles.length > 0 || answerText.trim() ? ` (${answerFiles.length}টি ফাইল)` : ''}`}
                </button>
                {showMcqExtraBox && renderAnswerUploadBox(false)}
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  এখনই পরীক্ষা জমা দাও ({answeredCount}/{examQuestions.length} উত্তর দেওয়া হয়েছে)
                </button>
              </div>
            </>
          )
        )}

        {/* Confirm Submit Modal */}
        {confirmSubmitOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl text-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">পরীক্ষা জমা দেবে?</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isWritten ? (
                  <>
                    তুমি <strong className="font-mono-num">{answerFiles.length}</strong>টি ছবি/ফাইল
                    {answerText.trim() ? ' এবং লিখিত উত্তর' : ''} যুক্ত করেছ। জমা দিলে আর পরিবর্তন করা যাবে না।
                  </>
                ) : (
                  <>
                    তুমি <strong className="font-mono-num">{answeredCount}/{examQuestions.length}</strong>টি প্রশ্নের উত্তর দিয়েছ
                    {answerFiles.length > 0 ? ` (+${answerFiles.length}টি ছবি/ফাইল)` : ''}। জমা দিলে আর পরিবর্তন করা যাবে না।
                  </>
                )}
              </p>
              <div className="flex gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  ফিরে যাও
                </button>
                <button
                  type="button"
                  disabled={submitting || uploadingAnswer}
                  onClick={() => void submitExamNow()}
                  className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'জমা হচ্ছে...' : 'হ্যাঁ, জমা দাও'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Zoom Image Lightbox */}
        {zoomImageUrl && (
          <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950/95 p-3 sm:p-6" role="dialog" aria-modal="true">
            <div className="flex items-center justify-between gap-3 pb-3 text-white">
              <p className="text-xs sm:text-sm font-bold truncate">{zoomImageUrl.name}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={toDownloadUrl(zoomImageUrl.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={getDownloadAttr(zoomImageUrl.url, zoomImageUrl.name)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> ডাউনলোড
                </a>
                <button
                  type="button"
                  onClick={() => setZoomImageUrl(null)}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="বন্ধ করো"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto">
              <img
                src={zoomImageUrl.url}
                alt={zoomImageUrl.name}
                className="max-w-full max-h-full object-contain rounded-lg"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Mode: Result & Merit List (+ Admin Grading for Written/Photo Answers) ---
  if (mode === 'result' && activeExam) {
    const isWritten = activeExam.examMode === 'written';
    let pickedAnswers: Array<number | null> = [];
    if (activeSubmission?.answersJson) {
      try {
        pickedAnswers = JSON.parse(activeSubmission.answersJson) as Array<number | null>;
      } catch {
        pickedAnswers = [];
      }
    }
    const myAnswerFiles = parseAnswerFiles(activeSubmission?.answerFilesJson);
    const myIsUngraded = isWritten && activeSubmission && activeSubmission.graded === false;

    return (
      <div className="mx-auto max-w-4xl px-3 sm:px-6 py-6 pb-20 space-y-6">
        <button
          type="button"
          onClick={() => {
            setMode('list');
            setActiveExam(null);
            setActiveSubmission(null);
            setGradingSubId(null);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" /> এক্সাম হলে ফিরে যাও
        </button>

        {/* Score Summary Card */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">
              {isWritten ? 'লিখিত / ছবি পরীক্ষা' : 'MCQ পরীক্ষা'} · {activeExam.subject} · {CLASS_LABELS_BN[activeExam.studentClass] || activeExam.studentClass}
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              {activeExam.title}
            </h1>
            {activeSubmission ? (
              myIsUngraded ? (
                <p className="text-sm font-bold inline-flex items-center gap-1.5 pt-1 text-amber-700 dark:text-amber-400">
                  <Clock className="h-4 w-4" />
                  তোমার উত্তরপত্র জমা হয়েছে — অ্যাডমিন/শিক্ষক দেখলেই নম্বর এখানে দেখাবে!
                </p>
              ) : (
                <p className={`text-sm font-bold inline-flex items-center gap-1.5 pt-1 ${activeSubmission.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                  {activeSubmission.passed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                  {activeSubmission.passed ? 'অভিনন্দন! তুমি উত্তীর্ণ হয়েছ' : 'আরো একটু অনুশীলন করো — পরের বার ভালো করবে'}
                </p>
              )
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold pt-1">
                এই পরীক্ষাটি বন্ধ রয়েছে — নিচে মেধা তালিকা দেখো।
              </p>
            )}
            {activeSubmission?.teacherNote && (
              <div className="mt-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-950 dark:text-teal-100">
                <strong className="font-bold">শিক্ষকের মন্তব্য:</strong> {activeSubmission.teacherNote}
              </div>
            )}
          </div>

          {activeSubmission && (
            <div className="flex items-center gap-5 shrink-0">
              <div className="text-center">
                {myIsUngraded ? (
                  <>
                    <p className="font-display text-lg font-extrabold text-amber-600 dark:text-amber-400">
                      অপেক্ষমাণ
                    </p>
                    <p className="text-[11px] text-slate-500">পূর্ণমান {activeSubmission.totalQuestions}</p>
                  </>
                ) : (
                  <>
                    <p className="font-display text-3xl font-extrabold font-mono-num text-teal-700 dark:text-teal-400">
                      {activeSubmission.score}/{activeSubmission.totalQuestions}
                    </p>
                    <p className="text-[11px] text-slate-500">প্রাপ্ত নম্বর ({activeSubmission.percentage}%)</p>
                  </>
                )}
              </div>
              <div className="text-center">
                <p className="font-mono-num text-lg font-bold text-slate-900 dark:text-slate-100">
                  {formatTimer(activeSubmission.durationSeconds)}
                </p>
                <p className="text-[11px] text-slate-500">মোট সময়</p>
              </div>
            </div>
          )}
        </section>

        {/* Question Paper Reference */}
        {activeExam.questionPaperUrl && renderQuestionPaper(activeExam)}

        {/* Live Exam Attendance & Mention Automation Tracker */}
        {(isAdmin || liveTracker.takingActive.length > 0 || liveTracker.overdue.length > 0) && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <BellRing className="h-4 w-4 text-amber-600" />
                  লাইভ পরীক্ষার্থী ট্র্যাকার ও অটো মেনশন
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  কে পরীক্ষা দিচ্ছে, কার জমা হয়েছে আর কার সময় শেষ — সব অটো #exam-help চ্যানেলে মেনশন হয়।
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={sendingMention}
                  onClick={() => void sendTrackerMentionUpdate('manual')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                >
                  {sendingMention ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {liveTracker.overdue.length > 0
                    ? `বাকিদের @মেনশন করো (${liveTracker.overdue.length})`
                    : 'চ্যাটে স্ট্যাটাস পোস্ট করো'}
                </button>
              )}
            </div>

            {mentionNotice && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
                {mentionNotice}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-1">
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300 font-mono-num">
                  ✅ জমা হয়েছে ({liveTracker.submitted.length} জন)
                </p>
                {liveTracker.submitted.length === 0 ? (
                  <p className="text-[11px] text-slate-500">এখনো কেউ জমা দেয়নি</p>
                ) : (
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {liveTracker.submitted.slice(0, 8).map((s) => s.displayName).join(', ')}
                    {liveTracker.submitted.length > 8 ? ` +${liveTracker.submitted.length - 8} জন` : ''}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-1">
                <p className="text-xs font-bold text-blue-800 dark:text-blue-300 font-mono-num">
                  ⏳ পরীক্ষা দিচ্ছে ({liveTracker.takingActive.length} জন)
                </p>
                {liveTracker.takingActive.length === 0 ? (
                  <p className="text-[11px] text-slate-500">কেউ বর্তমানে লিখছে না</p>
                ) : (
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {liveTracker.takingActive
                      .slice(0, 8)
                      .map((a) => `${a.displayName} (${formatTimer(Math.max(0, Math.ceil((a.deadlineMs - trackerNowMs) / 1000)))})`)
                      .join(', ')}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 p-3 space-y-1">
                <p className="text-xs font-bold text-rose-800 dark:text-rose-300 font-mono-num inline-flex items-center gap-1">
                  {liveTracker.overdue.length > 0 && <AlertTriangle className="h-3.5 w-3.5" />}
                  সময় শেষ / বাকি ({liveTracker.overdue.length} জন)
                </p>
                {liveTracker.overdue.length === 0 ? (
                  <p className="text-[11px] text-slate-500">সবাই সময়ের মধ্যে আছে</p>
                ) : (
                  <p className="text-[11px] text-rose-800 dark:text-rose-300 leading-relaxed">
                    {liveTracker.overdue
                      .slice(0, 8)
                      .map((a) => buildMentionTag(a.displayName, a.username))
                      .join(' ')}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 8-Bot Automation Hub (Zero AI, Zero API Key) */}
        {isAdmin && (
          <section className="rounded-2xl border border-teal-200 dark:border-teal-900 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Bot className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  ৮-বট অটোমেশন হাব (AI ছাড়াই)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  পর্যবেক্ষক · পাঠক · যাচাইকারী · সংগ্রাহক · রিসেক · যোগকারী · ঘোষক · পয়েন্ট ও মেনশন বট — সব অটো চলে!
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isWritten && (
                  <button
                    type="button"
                    onClick={() => setShowKeyEditor((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-600 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    উত্তরমালা ({activeAnswerKey.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={batchRunning || meritList.length === 0}
                  onClick={() => void handleRunBatchAutomation()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {batchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {batchRunning ? '৮-বট চলছে...' : 'সব খাতা অটো চেক'}
                </button>
                <button
                  type="button"
                  disabled={sendingMention || meritList.length === 0}
                  onClick={() => void handleAnnounceBatchPoints()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {sendingMention ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  পয়েন্ট ও @মেনশন দাও
                </button>
              </div>
            </div>

            {showKeyEditor && isWritten && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-300">
                  লিখিত পরীক্ষার উত্তরমালা (Answer Key)
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  প্রতি লাইনে একটি উত্তর লিখো: <span className="font-mono-num">1. ক</span> বা <span className="font-mono-num">২. ঢাকা | dhaka (2)</span> — ব্র্যাকেটে মান দিলে ওই প্রশ্নে সেই নম্বর ধরবে!
                </p>
                <textarea
                  rows={4}
                  value={editAnswerKeyText}
                  onChange={(e) => setEditAnswerKeyText(e.target.value)}
                  placeholder={'1. ক\n2. খ\n3. ঢাকা | dhaka (2)\n4. ৪২ (3)'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-mono-num"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowKeyEditor(false)}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    বন্ধ
                  </button>
                  <button
                    type="button"
                    disabled={savingKey}
                    onClick={() => void handleSaveAnswerKey()}
                    className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    {savingKey ? 'সেভ হচ্ছে...' : 'উত্তরমালা সেভ করো'}
                  </button>
                </div>
              </div>
            )}

            {batchNotice && (
              <p className="text-xs font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-lg px-3 py-2">
                {batchNotice}
              </p>
            )}

            {/* 8-Bot Pipeline Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(batchSteps.length === 8
                ? batchSteps
                : ([
                    { id: 'observer', botNo: 1, name: 'পর্যবেক্ষক', role: 'দেখবে', status: 'ok', detail: 'খাতা ও হাজিরা' },
                    { id: 'parser', botNo: 2, name: 'পাঠক', role: 'বুঝবে', status: 'ok', detail: 'উত্তর আলাদা' },
                    { id: 'checker', botNo: 3, name: 'যাচাইকারী', role: 'যাচাই', status: 'ok', detail: 'মিল/অমিল' },
                    { id: 'collector', botNo: 4, name: 'সংগ্রাহক', role: 'তথ্য', status: 'ok', detail: 'সব একত্র' },
                    { id: 'rechecker', botNo: 5, name: 'রিসেক', role: 'রিসেক', status: 'ok', detail: 'ভুল/ফাঁকা চেক' },
                    { id: 'calculator', botNo: 6, name: 'যোগকারী', role: 'যোগ', status: 'ok', detail: 'নম্বর ও গ্রেড' },
                    { id: 'announcer', botNo: 7, name: 'ঘোষক', role: 'বলবে', status: 'ok', detail: 'চ্যাট আপডেট' },
                    { id: 'points', botNo: 8, name: 'পয়েন্ট বট', role: '@মেনশন', status: 'ok', detail: 'র‍্যাংক + পয়েন্ট' },
                  ] as AutomationBotStep[])
              ).map((step) => (
                <div
                  key={step.id}
                  className={`rounded-xl border px-2.5 py-2 space-y-0.5 ${
                    batchSteps.length === 8
                      ? step.status === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                        : 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                  }`}
                >
                  <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                    #{step.botNo} {step.name}
                  </p>
                  <p className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">{step.role}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">{step.detail}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Saved Automation Report on Student's own Result */}
        {(() => {
          const myAutoReport = parseAiReport(activeSubmission?.aiReportJson);
          if (!myAutoReport) return null;
          return renderAiReportCard(myAutoReport, 'অটোমেশন খাতা যাচাই রিপোর্ট (কোনটা সঠিক ও কোনটা ভুল)');
        })()}

        {/* My Submitted Photos / Answer Text */}
        {activeSubmission && (activeSubmission.answerText || myAnswerFiles.length > 0) && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              তোমার জমাকৃত উত্তরপত্র
            </h2>
            {myAnswerFiles.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {myAnswerFiles.map((f, idx) => (
                  <div
                    key={`${f.url}-${idx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800"
                  >
                    {f.kind === 'image' ? (
                      <button
                        type="button"
                        onClick={() => setZoomImageUrl({ url: f.url, name: f.name })}
                        className="block w-full h-28 cursor-zoom-in"
                      >
                        <img src={f.url} alt={f.name} className="w-full h-full object-cover" />
                      </button>
                    ) : (
                      <a
                        href={toDownloadUrl(f.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col items-center justify-center h-28 p-2 text-center gap-1 text-slate-700 dark:text-slate-200"
                      >
                        <FileText className="h-6 w-6 text-teal-700 dark:text-teal-400" />
                        <span className="text-[10px] font-semibold line-clamp-2">{f.name}</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
            {activeSubmission.answerText && (
              <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5">
                {activeSubmission.answerText}
              </p>
            )}
          </section>
        )}

        {/* Live Merit List (+ Admin Grading for Written/Photo Answers) */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-600" />
              মেধা তালিকা ও খাতা ({meritList.length} জন পরীক্ষার্থী)
            </h2>
            {isWritten && meritList.some((s) => s.graded === false) && (
              <span className="rounded-md bg-amber-100 dark:bg-amber-950 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                মূল্যায়ন বাকি {meritList.filter((s) => s.graded === false).length} জন
              </span>
            )}
          </div>
          {loadingMerit ? (
            <p className="p-6 text-center text-xs text-slate-500">মেধা তালিকা লোড হচ্ছে...</p>
          ) : meritList.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">এখনো কেউ পরীক্ষা জমা দেয়নি।</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {meritList.map((sub, idx) => {
                const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
                const subFiles = parseAnswerFiles(sub.answerFilesJson);
                const hasAttachmentOrText = Boolean(sub.answerText || subFiles.length > 0);
                const isUngraded = isWritten && sub.graded === false;
                const isGradingOpen = gradingSubId === sub.userId;

                return (
                  <div
                    key={sub.userId}
                    className={sub.userId === user?.uid ? 'bg-teal-50/40 dark:bg-teal-950/20' : ''}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectProfile(sub.userId)}
                        className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        <span className={`w-7 text-center font-mono-num text-sm font-bold shrink-0 ${!isUngraded && idx < 3 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                          {isUngraded ? '—' : `#${idx + 1}`}
                        </span>
                        {m.photoURL && isSafePhotoUrl(m.photoURL) ? (
                          <img src={m.photoURL} alt={m.displayName} className="h-8 w-8 rounded-full object-cover shrink-0" />
                        ) : (
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold shrink-0">
                            {m.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {m.displayName}
                            {sub.userId === user?.uid ? ' (তুমি)' : ''}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            সময়: {formatTimer(sub.durationSeconds)} ·{' '}
                            {isUngraded ? 'মূল্যায়ন বাকি' : sub.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
                            {isAdmin && hasAttachmentOrText ? ` · ${subFiles.length} ফাইল` : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {isUngraded ? (
                          <span className="rounded-lg bg-amber-100 dark:bg-amber-950 px-2 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                            বাকি
                          </span>
                        ) : (
                          <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400">
                            {sub.score}/{sub.totalQuestions}
                          </span>
                        )}

                        {isAdmin && (isWritten || hasAttachmentOrText) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isGradingOpen) {
                                setGradingSubId(null);
                              } else {
                                setGradingSubId(sub.userId);
                                setGradeScoreInput(String(sub.score));
                                setGradeNoteInput(sub.teacherNote || '');
                                setGradeError('');
                                setAiDraftReport(parseAiReport(sub.aiReportJson));
                                setSingleBotSteps([]);
                                setSingleBotWarnings([]);
                                setSingleBotPoints(null);
                                setSingleBotMentionText('');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-600/50 bg-teal-50 dark:bg-teal-950/50 px-2.5 py-1 text-[11px] font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 cursor-pointer"
                          >
                            <PenLine className="h-3 w-3" />
                            {isGradingOpen ? 'বন্ধ' : 'খাতা দেখো'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Admin Inline Grading Panel */}
                    {isAdmin && isGradingOpen && (
                      <div className="mx-4 mb-4 rounded-xl border border-teal-200 dark:border-teal-800 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
                        {subFiles.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {subFiles.map((f, fIdx) => (
                              <div
                                key={`${f.url}-${fIdx}`}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden"
                              >
                                {f.kind === 'image' ? (
                                  <button
                                    type="button"
                                    onClick={() => setZoomImageUrl({ url: f.url, name: `${m.displayName} - পৃষ্ঠা ${fIdx + 1}` })}
                                    className="block w-full h-28 cursor-zoom-in"
                                  >
                                    <img src={f.url} alt={f.name} className="w-full h-full object-cover" />
                                  </button>
                                ) : (
                                  <a
                                    href={toDownloadUrl(f.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex flex-col items-center justify-center h-28 p-2 text-center gap-1 text-slate-700 dark:text-slate-200"
                                  >
                                    <FileText className="h-6 w-6 text-teal-700 dark:text-teal-400" />
                                    <span className="text-[10px] font-semibold line-clamp-2">{f.name}</span>
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {sub.answerText && (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                            {sub.answerText}
                          </div>
                        )}

                        {!hasAttachmentOrText && (
                          <p className="text-xs text-slate-500">কোনো ছবি বা লিখিত মেসেজ যুক্ত করা হয়নি।</p>
                        )}

                        {/* 8-Bot Automation Trigger & Step-by-Step Result */}
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                              AI ছাড়াই ৮টি বট একসাথে উত্তর পড়বে, যাচাই করবে, রিসেক করবে, ফাইনাল যোগ ও পয়েন্ট হিসাব করবে।
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRunSingleBotPipeline(sub)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
                              >
                                <Bot className="h-3.5 w-3.5" />
                                ৮-বট অটো যাচাই চালাও
                              </button>
                              <button
                                type="button"
                                disabled={sendingMention}
                                onClick={() => void handleMentionSingleStudentPoints(sub, singleBotMentionText || undefined)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                <Send className="h-3 w-3" />
                                @মেনশন + পয়েন্ট
                              </button>
                            </div>
                          </div>

                          {singleBotSteps.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                              {singleBotSteps.map((step) => (
                                <div
                                  key={step.id}
                                  className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                                    step.status === 'ok'
                                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30'
                                      : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30'
                                  }`}
                                >
                                  <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                    #{step.botNo} {step.name}
                                  </p>
                                  <p className="text-slate-600 dark:text-slate-300 line-clamp-2">{step.detail}</p>
                                </div>
                              ))}
                            </div>
                          )}

                          {singleBotWarnings.length > 0 && (
                            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2 space-y-0.5">
                              {singleBotWarnings.map((w, wi) => (
                                <p key={wi} className="text-[11px] text-amber-900 dark:text-amber-300">
                                  • {w}
                                </p>
                              ))}
                            </div>
                          )}

                          {aiDraftReport &&
                            renderAiReportCard(aiDraftReport, '৮-বট অটোমেশন রিপোর্ট (সেভ করলে শিক্ষার্থীও দেখবে)')}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              প্রাপ্ত নম্বর (সর্বোচ্চ {sub.totalQuestions})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={sub.totalQuestions}
                              value={gradeScoreInput}
                              onChange={(e) => setGradeScoreInput(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-mono-num font-bold"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              শিক্ষকের মন্তব্য (ঐচ্ছিক)
                            </label>
                            <input
                              type="text"
                              maxLength={600}
                              value={gradeNoteInput}
                              onChange={(e) => setGradeNoteInput(e.target.value)}
                              placeholder="যেমন: খুব সুন্দর লিখেছ, ২ নং প্রশ্নে আরেকটু ব্যাখ্যা দিলে পূর্ণ নম্বর হতে!"
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
                            />
                          </div>
                        </div>

                        {gradeError && <p className="text-xs font-semibold text-rose-600">{gradeError}</p>}

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setGradingSubId(null);
                              setAiDraftReport(null);
                              setSingleBotSteps([]);
                              setSingleBotWarnings([]);
                              setSingleBotPoints(null);
                              setSingleBotMentionText('');
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                          >
                            বাতিল
                          </button>
                          <button
                            type="button"
                            disabled={savingGrade}
                            onClick={() => void handleSaveGrade(sub)}
                            className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                          >
                            {savingGrade ? 'সেভ হচ্ছে...' : 'নম্বর সেভ করো'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* MCQ Answer Review */}
        {!isWritten && activeSubmission && examQuestions.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">উত্তরপত্র পর্যালোচনা</h2>
            {examQuestions.map((q, idx) => {
              const picked = pickedAnswers[idx];
              const isRight = picked === q.correctIndex;
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {idx + 1}. {q.question}
                  </p>
                  <p className={`text-xs font-semibold ${isRight ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    তোমার উত্তর: {picked !== null && picked !== undefined ? q.options[picked] || '—' : 'দেওয়া হয়নি'}
                    {!isRight ? ` · সঠিক উত্তর: ${q.options[q.correctIndex] || '—'}` : ''}
                  </p>
                  {q.explanation && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{q.explanation}</p>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* Zoom Image Lightbox */}
        {zoomImageUrl && (
          <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950/95 p-3 sm:p-6" role="dialog" aria-modal="true">
            <div className="flex items-center justify-between gap-3 pb-3 text-white">
              <p className="text-xs sm:text-sm font-bold truncate">{zoomImageUrl.name}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={toDownloadUrl(zoomImageUrl.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={getDownloadAttr(zoomImageUrl.url, zoomImageUrl.name)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> ডাউনলোড
                </a>
                <button
                  type="button"
                  onClick={() => setZoomImageUrl(null)}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="বন্ধ করো"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto">
              <img
                src={zoomImageUrl.url}
                alt={zoomImageUrl.name}
                className="max-w-full max-h-full object-contain rounded-lg"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Mode: Exam Hall List ---
  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 pb-16 md:pb-12 space-y-5 sm:space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-amber-600 via-orange-700 to-slate-900 p-4 sm:p-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5">
        <div className="space-y-1.5 sm:space-y-2 max-w-2xl">
          <p className="text-xs font-semibold text-amber-100">SSC Success Point Family · লাইভ পরীক্ষা কক্ষ</p>
          <h1 className="font-display text-2xl sm:text-4xl font-bold leading-tight">
            এক্সাম হল (Exam Hall)
          </h1>
          <p className="text-xs sm:text-sm text-amber-50/90 leading-relaxed">
            MCQ অথবা সরাসরি ফোনের ক্যামেরা/PDF প্রশ্নপত্রে পরীক্ষা দাও। শিক্ষার্থীরাও খাতার ছবি তুলে বা লিখে উত্তর জমা দিতে পারবে, আর অ্যাডমিন খাতা দেখে নম্বর ও মন্তব্য দিতে পারবেন।
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-amber-900 hover:bg-amber-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              নতুন পরীক্ষা তৈরি করো
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPracticeQuiz}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/35 bg-white/15 px-4 text-sm font-semibold text-white hover:bg-white/25 cursor-pointer"
          >
            <Trophy className="h-4 w-4" />
            ফ্রি কুইজ প্র্যাকটিস
          </button>
        </div>
      </section>

      {/* Class Filter */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
          সকল পরীক্ষা ({filteredExams.length})
        </p>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value as SuggestionClassFilter)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
        >
          {SUGGESTION_CLASS_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {CLASS_LABELS_BN[c]}
            </option>
          ))}
        </select>
      </div>

      {/* Exams Grid */}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">পরীক্ষা লোড হচ্ছে...</p>
      ) : filteredExams.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <ClipboardCheck className="h-10 w-10 mx-auto text-amber-600/70 dark:text-amber-400/70" />
          <p className="font-bold text-slate-900 dark:text-slate-100">এখনো কোনো লাইভ পরীক্ষা চালু নেই</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isAdmin
              ? 'উপরের "নতুন পরীক্ষা তৈরি করো" বাটনে ট্যাপ করে MCQ অথবা ফোন থেকে প্রশ্নপত্রের ছবি তুলে প্রথম পরীক্ষাটি প্রকাশ করো!'
              : 'ওনার বা অ্যাডমিন নতুন পরীক্ষা প্রকাশ করলেই এখানে সবাই একসাথে পরীক্ষা দিতে পারবে। ততক্ষণ ফ্রি কুইজ প্র্যাকটিস করো!'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((exam) => {
            const mySub = mySubmissions.get(exam.id);
            const isLive = exam.status === 'live';
            const isWritten = exam.examMode === 'written';
            const isMyPending = isWritten && mySub && mySub.graded === false;
            const rawDraft = !mySub && isLive && user ? loadExamDraft(user.uid, exam.id) : null;
            const savedDraft = rawDraft && rawDraft.deadlineMs > Date.now() ? rawDraft : null;
            const draftRemainSec = savedDraft
              ? Math.max(0, Math.ceil((savedDraft.deadlineMs - Date.now()) / 1000))
              : 0;

            return (
              <article
                key={exam.id}
                className="flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                    <span className={`rounded-md px-2 py-0.5 ${isLive ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'}`}>
                      {isLive ? 'চলমান' : 'সমাপ্ত'}
                    </span>
                    <span className={`rounded-md px-2 py-0.5 ${isWritten ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300' : 'bg-violet-100 dark:bg-violet-950 text-violet-800 dark:text-violet-300'}`}>
                      {isWritten ? 'লিখিত / ছবি' : 'MCQ'}
                    </span>
                    {exam.questionPaperUrl && (
                      <span className="rounded-md bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 px-2 py-0.5">
                        প্রশ্নপত্র যুক্ত
                      </span>
                    )}
                    {savedDraft && (
                      <span className="rounded-md bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 px-2 py-0.5 font-mono-num">
                        চলছে · {formatTimer(draftRemainSec)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                    {CLASS_LABELS_BN[exam.studentClass] || exam.studentClass} · {exam.subject}
                  </p>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {exam.title}
                  </h2>
                  {exam.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{exam.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    {exam.durationMinutes} মিনিট
                  </span>
                  <span className="font-mono-num">
                    {isWritten ? `পূর্ণমান ${exam.questionCount}` : `${exam.questionCount}টি প্রশ্ন`}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    {exam.submissionsCount}
                  </span>
                </div>

                {mySub && (
                  <p className={`text-xs font-bold ${isMyPending ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {isMyPending
                      ? 'তোমার খাতা জমা হয়েছে (নম্বর অপেক্ষমাণ)'
                      : `তোমার ফলাফল: ${mySub.score}/${mySub.totalQuestions} (${mySub.percentage}%)`}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startExam(exam)}
                    className={`flex-1 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      mySub || !isLive
                        ? 'border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-amber-500'
                        : savedDraft
                        ? 'bg-teal-700 text-white hover:bg-teal-800'
                        : 'bg-amber-600 text-white hover:bg-amber-700'
                    }`}
                  >
                    {mySub
                      ? 'ফলাফল ও খাতা দেখো'
                      : isLive
                      ? savedDraft
                        ? 'পরীক্ষা চালিয়ে যাও'
                        : 'পরীক্ষা শুরু করো'
                      : 'মেধা তালিকা দেখো'}
                  </button>

                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(exam)}
                        className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                        title={isLive ? 'পরীক্ষা বন্ধ করো' : 'পরীক্ষা আবার চালু করো'}
                      >
                        <Lock className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteExam(exam)}
                        className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="মুছে ফেলো"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
                <p className="text-[10px] text-slate-400">
                  প্রকাশ করেছেন: {resolveMember(exam.authorId, exam.authorName).displayName} · {formatTimestampBn(exam.createdAt)}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {/* Admin Create Exam Modal */}
      {showCreate && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="animate-pop-in w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন পরীক্ষা তৈরি করো</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateExam(e)} className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4">
              {/* Exam Mode Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setNewExamMode('mcq')}
                  className={`rounded-lg py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    newExamMode === 'mcq'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  MCQ পরীক্ষা (অটো নম্বর)
                </button>
                <button
                  type="button"
                  onClick={() => setNewExamMode('written')}
                  className={`rounded-lg py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    newExamMode === 'written'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  লিখিত / ছবি প্রশ্নপত্র
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">পরীক্ষার শিরোনাম</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="যেমন: গণিত অধ্যায় ২ — সাপ্তাহিক মডেল টেস্ট"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {newExamMode === 'written' ? 'প্রশ্ন / নির্দেশনা (বিবরণ)' : 'সংক্ষিপ্ত নির্দেশনা (ঐচ্ছিক)'}
                  </label>
                  <textarea
                    rows={newExamMode === 'written' ? 3 : 2}
                    maxLength={FIELD_LIMITS.EXAM_DESC_MAX}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder={
                      newExamMode === 'written'
                        ? 'যেমন: নিচের ছবি দেখে খাতায় সমাধান করে ছবি তুলে জমা দাও। অথবা সরাসরি প্রশ্ন এখানে লিখে দাও...'
                        : 'যেমন: প্রতিটি প্রশ্নের মান ১, নির্ধারিত সময়ের মধ্যে সবগুলো উত্তর দাও।'
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-base sm:text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">বিষয় / বই</label>
                  <select
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">শ্রেণি / ব্যাচ</label>
                  <select
                    value={newClass}
                    onChange={(e) => setNewClass(e.target.value as SuggestionClassFilter)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm"
                  >
                    {SUGGESTION_CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>{CLASS_LABELS_BN[c]}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">সময় (মিনিট)</label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm font-mono-num"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">পাস নম্বর (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newPassPercent}
                    onChange={(e) => setNewPassPercent(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm font-mono-num"
                  />
                </div>
                {newExamMode === 'written' && (
                  <>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">পূর্ণমান (১–১০০)</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={newTotalMarks}
                        onChange={(e) => setNewTotalMarks(Number(e.target.value))}
                        className="w-full sm:w-40 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm font-mono-num"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                        <KeyRound className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        অটোমেশনের জন্য উত্তরমালা / Answer Key (ঐচ্ছিক)
                      </label>
                      <textarea
                        rows={3}
                        value={newAnswerKeyText}
                        onChange={(e) => setNewAnswerKeyText(e.target.value)}
                        placeholder={'প্রতি লাইনে ১টি উত্তর — যেমন:\n1. ক\n2. খ\n3. ঢাকা | dhaka (2)'}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-mono-num"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        এটা দিলে ৮-বট অটোমেশন AI ছাড়াই শিক্ষার্থীদের লিখিত উত্তর মিলিয়ে নম্বর, রিসেক ও পয়েন্ট হিসাব করে ফেলবে!
                      </p>
                    </div>
                  </>
                )}
              </div>

              {/* Upload Question Paper directly from phone camera / gallery / PDF */}
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-300 inline-flex items-center gap-1.5">
                  <Camera className="h-4 w-4" />
                  ফোন থেকে প্রশ্নপত্রের ছবি / PDF যোগ করো {newExamMode === 'mcq' ? '(ঐচ্ছিক)' : ''}
                </p>

                <input
                  ref={paperCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handleUploadQuestionPaper(e.target.files)}
                  className="hidden"
                />
                <input
                  ref={paperFileRef}
                  type="file"
                  accept="image/*,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.ods,.odp,.rtf,.txt,.md,.csv,.epub,.zip,.rar,.7z,audio/*"
                  onChange={(e) => void handleUploadQuestionPaper(e.target.files)}
                  className="hidden"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={uploadingPaper}
                    onClick={() => paperCameraRef.current?.click()}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" /> ক্যামেরা দিয়ে ছবি তোলো
                  </button>
                  <button
                    type="button"
                    disabled={uploadingPaper}
                    onClick={() => paperFileRef.current?.click()}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-amber-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-4 w-4 text-amber-600" /> গ্যালারি / PDF আপলোড
                  </button>
                </div>

                {uploadingPaper && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold text-amber-800 dark:text-amber-300">
                      <span>প্রশ্নপত্র আপলোড হচ্ছে...</span>
                      <span className="font-mono-num">{paperUploadPct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-amber-200 dark:bg-amber-900 overflow-hidden">
                      <div className="h-full bg-amber-600 transition-all" style={{ width: `${paperUploadPct}%` }} />
                    </div>
                  </div>
                )}

                {newPaperUrl && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {newPaperType === 'image' ? (
                        <img src={newPaperUrl} alt="প্রশ্নপত্র" className="h-10 w-10 rounded object-cover shrink-0" />
                      ) : (
                        <FileText className="h-5 w-5 text-amber-600 shrink-0" />
                      )}
                      <span className="text-xs font-semibold truncate">{newPaperName || 'সংযুক্ত প্রশ্নপত্র'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewPaperUrl('');
                        setNewPaperName('');
                        setNewPaperType('');
                      }}
                      className="p-1 text-rose-600 cursor-pointer shrink-0"
                      aria-label="প্রশ্নপত্র সরাও"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* MCQ Builder */}
              {newExamMode === 'mcq' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      MCQ প্রশ্নসমূহ ({draftQuestions.length})
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[5, 10, 20].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => handleAutoFillFromBank(cnt)}
                          className="rounded-lg border border-teal-600 px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                        >
                          অটো {cnt}টি
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setDraftQuestions((prev) => [
                            ...prev,
                            { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' },
                          ])
                        }
                        className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      >
                        + প্রশ্ন যোগ
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {draftQuestions.map((dq, qIdx) => (
                      <div key={qIdx} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">প্রশ্ন #{qIdx + 1}</span>
                          {draftQuestions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setDraftQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                              className="text-xs text-rose-600 cursor-pointer"
                            >
                              সরাও
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={dq.question}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) => (i === qIdx ? { ...item, question: e.target.value } : item))
                            )
                          }
                          placeholder="প্রশ্নটি লিখো..."
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {dq.options.map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-center gap-1.5">
                              <input
                                type="radio"
                                name={`correct_${qIdx}`}
                                checked={dq.correctIndex === optIdx}
                                onChange={() =>
                                  setDraftQuestions((prev) =>
                                    prev.map((item, i) => (i === qIdx ? { ...item, correctIndex: optIdx } : item))
                                  )
                                }
                                aria-label={`সঠিক অপশন ${optIdx + 1}`}
                              />
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) =>
                                  setDraftQuestions((prev) =>
                                    prev.map((item, i) =>
                                      i === qIdx
                                        ? {
                                            ...item,
                                            options: item.options.map((o, oi) => (oi === optIdx ? e.target.value : o)),
                                          }
                                        : item
                                    )
                                  )
                                }
                                placeholder={`অপশন ${optIdx + 1}`}
                                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-base sm:text-xs"
                              />
                            </div>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={dq.explanation}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) => (i === qIdx ? { ...item, explanation: e.target.value } : item))
                            )
                          }
                          placeholder="সংক্ষিপ্ত ব্যাখ্যা (ঐচ্ছিক)"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-base sm:text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}

              {createError && <p className="text-xs font-medium text-rose-600">{createError}</p>}

              <div className="flex flex-wrap justify-end gap-2 pt-3 pb-1 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={creating || uploadingPaper}
                  className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'প্রকাশ হচ্ছে...' : 'পরীক্ষা প্রকাশ করো'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
