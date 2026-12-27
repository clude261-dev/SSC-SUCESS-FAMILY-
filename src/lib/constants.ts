import { ChannelId, StudentClass, SuggestionCategory, SuggestionClassFilter, TargetGroup } from '../types';

export const ASSETS = {
  heroStudy: '/src/assets/images/hero_study_community_1798166618306.jpg',
  suggestionsLibrary: '/src/assets/images/banner_suggestions_library_1798166618822.jpg',
  aiTutor: '/src/assets/images/banner_ai_tutor_1798166619722.jpg',
  quizArena: '/src/assets/images/banner_quiz_arena_1798166619620.jpg',
} as const;

export const ADMIN_EMAIL = 'abraraminutshob@gmail.com';

export const STUDENT_CLASSES: StudentClass[] = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'SSC Batch',
  'Mentor',
];

export const CLASS_LABELS_BN: Record<string, string> = {
  'All Classes': 'সব ক্লাস',
  'Class 6': '৬ষ্ঠ শ্রেণি',
  'Class 7': '৭ম শ্রেণি',
  'Class 8': '৮ম শ্রেণি',
  'Class 9': '৯ম শ্রেণি',
  'Class 10': '১০ম শ্রেণি',
  'SSC Batch': 'SSC ব্যাচ',
  Mentor: 'মেন্টর / অ্যাডমিন',
};

export const TARGET_GROUPS: TargetGroup[] = ['Science', 'Commerce', 'Humanities', 'General'];

export const GROUP_LABELS_BN: Record<TargetGroup, string> = {
  Science: 'বিজ্ঞান বিভাগ',
  Commerce: 'ব্যবসায় শিক্ষা',
  Humanities: 'মানবিক বিভাগ',
  General: 'সাধারণ (৬ষ্ঠ–৮ম)',
};

export const SUGGESTION_CATEGORIES: SuggestionCategory[] = [
  'Suggestion',
  'CQ / Srijonshil',
  'MCQ',
  'Knowledge & Comprehension',
  'Important CQ/MCQ',
  'Writing & Grammar',
  'Board Question',
  'Model Test',
  'Short Note',
  'Formula',
];

export const CATEGORY_LABELS_BN: Record<SuggestionCategory, string> = {
  Suggestion: 'পূর্ণাঙ্গ সাজেশন',
  'CQ / Srijonshil': 'সৃজনশীল (CQ)',
  MCQ: 'বহুনির্বাচনী (MCQ)',
  'Knowledge & Comprehension': 'জ্ঞান ও অনুধাবন (ক ও খ)',
  'Important CQ/MCQ': 'গুরুত্বপূর্ণ CQ ও MCQ',
  'Writing & Grammar': 'ব্যাকরণ ও রচনামূলক',
  'Board Question': 'বোর্ড প্রশ্ন সমাধান',
  'Model Test': 'মডেল টেস্ট',
  'Short Note': 'শর্ট নোট',
  Formula: 'সূত্রাবলি',
};

export const SUGGESTION_CLASS_OPTIONS: SuggestionClassFilter[] = [
  'All Classes',
  'SSC Batch',
  'Class 10',
  'Class 9',
  'Class 8',
  'Class 7',
  'Class 6',
];

export const SUBJECTS = [
  'বাংলা ১ম পত্র (Bangla 1st)',
  'বাংলা ২য় পত্র (Bangla 2nd)',
  'ইংরেজি ১ম পত্র (English 1st)',
  'ইংরেজি ২য় পত্র (English 2nd)',
  'গণিত (General Math)',
  'উচ্চতর গণিত (Higher Math)',
  'পদার্থবিজ্ঞান (Physics)',
  'রসায়ন (Chemistry)',
  'জীববিজ্ঞান (Biology)',
  'সাধারণ বিজ্ঞান (General Science)',
  'তথ্য ও যোগাযোগ প্রযুক্তি (ICT)',
  'বাংলাদেশ ও বিশ্বপরিচয় (BGS)',
  'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
  'ভূগোল ও পরিবেশ (Geography)',
  'পৌরনীতি ও নাগরিকতা (Civics)',
  'অর্থনীতি (Economics)',
  'হিসাববিজ্ঞান (Accounting)',
  'ফিন্যান্স ও ব্যাংকিং (Finance)',
  'ব্যবসায় উদ্যোগ (Business)',
  'কৃষি শিক্ষা (Agriculture)',
  'গার্হস্থ্য বিজ্ঞান (Home Science)',
  'ইসলাম ও নৈতিক শিক্ষা',
  'হিন্দুধর্ম ও নৈতিক শিক্ষা',
  'খ্রিষ্টধর্ম ও নৈতিক শিক্ষা',
  'বৌদ্ধধর্ম ও নৈতিক শিক্ষা',
  'শারীরিক শিক্ষা ও স্বাস্থ্য',
  'ক্যারিয়ার শিক্ষা (Career)',
  'চারু ও কারুকলা (Arts)',
  'অতিরিক্ত (Additional)',
];

export const DEFAULT_SUBJECT = 'গণিত (General Math)';

export interface ChatChannelMeta {
  id: ChannelId;
  name: string;
  shortName: string;
  description: string;
}

export const CHAT_CHANNELS: ChatChannelMeta[] = [
  {
    id: 'general',
    name: 'সাধারণ আড্ডা ও আলোচনা',
    shortName: 'সাধারণ আড্ডা',
    description: 'সব ক্লাসের বন্ধুদের সাথে পড়ালেখা, রুটিন ও প্রতিদিনের আপডেট।',
  },
  {
    id: 'suggestions',
    name: 'সাজেশন ও নোটস শেয়ার',
    shortName: 'সাজেশন রুম',
    description: 'গুরুত্বপূর্ণ প্রশ্ন, শর্ট সাজেশন এবং পরীক্ষার প্রস্তুতির লিংক।',
  },
  {
    id: 'math-science',
    name: 'গণিত ও বিজ্ঞান সমাধান',
    shortName: 'গণিত ও বিজ্ঞান',
    description: 'গণিত, পদার্থ, রসায়ন ও জীববিজ্ঞানের যেকোনো অংক বা সমস্যার সমাধান।',
  },
  {
    id: 'bangla-english',
    name: 'বাংলা ও ইংরেজি গ্রামার',
    shortName: 'বাংলা ও ইংরেজি',
    description: 'Right form of verbs, Narration, ব্যাকরণ ও রাইটিং টিপস।',
  },
  {
    id: 'ict-gk',
    name: 'আইসিটি ও কুইজ চ্যালেঞ্জ',
    shortName: 'আইসিটি ও কুইজ',
    description: 'ICT ব্যবহারিক টিপস, সংক্ষিপ্ত প্রশ্ন ও প্রতিদিনের কুইজ আলোচনা।',
  },
  {
    id: 'exam-help',
    name: 'পরীক্ষার জরুরি হেল্প ডেস্ক',
    shortName: 'হেল্প ডেস্ক',
    description: 'পরীক্ষার আগে যেকোনো জরুরি প্রশ্ন @নাম লিখে বন্ধু বা অ্যাডমিনদের কাছে জিজ্ঞেস করো।',
  },
];

export const DEFAULT_EXAM_DATE_ISO = '2027-02-15T09:00:00+06:00';

export const STARTER_AI_PROMPTS = [
  'ত্রিকোণমিতির সবচেয়ে গুরুত্বপূর্ণ ১০টি সূত্র সহজভাবে বুঝিয়ে দাও',
  'SSC পদার্থবিজ্ঞান গতি অধ্যায়ের গুরুত্বপূর্ণ সৃজনশীল ও MCQ টিপস দাও',
  'Right Form of Verbs এর ৫টি কমন নিয়ম উদাহরণসহ শেখাও',
  'ক্লাস ৯-১০ এর জন্য ৭ দিনের একটি স্মার্ট রিভিশন রুটিন তৈরি করে দাও',
];

export const PREVIEW_SUGGESTIONS = [
  {
    title: 'SSC সাধারণ গণিত — অধ্যায় ৩ ও ৯ ফাইনাল সাজেশন',
    subject: 'গণিত (General Math)',
    studentClass: 'SSC Batch',
    category: 'সাজেশন',
    chapter: 'বীজগাণিতিক রাশি ও ত্রিকোণমিতি',
    excerpt: 'বোর্ড পরীক্ষায় বারবার আসা মান নির্ণয় এবং দূরত্ব-উচ্চতার কমন অংকগুলোর শর্ট লিস্ট ও দ্রুত সমাধানের কৌশল।',
  },
  {
    title: 'পদার্থবিজ্ঞান — গতি, বল ও কাজের সকল সূত্র এক পাতায়',
    subject: 'পদার্থবিজ্ঞান (Physics)',
    studentClass: 'Class 10',
    category: 'সূত্রাবলি',
    chapter: 'অধ্যায় ২, ৩ ও ৪',
    excerpt: 'পরীক্ষার আগের রাতে মাত্র ৫ মিনিটে রিভিশন দেওয়ার জন্য সব গুরুত্বপূর্ণ সমীকরণ ও SI একক সাজানো রয়েছে।',
  },
  {
    title: 'English 2nd Paper — Completing Sentences & Tag Questions',
    subject: 'ইংরেজি ২য় পত্র (English 2nd)',
    studentClass: 'Class 9',
    category: 'ব্যাকরণ ও রচনামূলক',
    chapter: 'Grammar Part',
    excerpt: 'বোর্ড প্রশ্নে সবচেয়ে বেশি আসে এমন ১৫টি রুল এবং প্রতিটি রুলের সাথে ২টি করে প্র্যাকটিস উদাহরণ।',
  },
];

export const PREVIEW_NOTICES = [
  {
    title: 'SSC Success Point Family-তে সবাইকে স্বাগতম',
    body: 'সব বিষয়ের গোছানো নোটস, অধ্যায়ভিত্তিক টেমপ্লেট, কমিউনিটি পোস্ট ফিড, লাইভ আলোচনা এবং ডেইলি MCQ কুইজ—পড়ালেখার প্রতিটি ধাপ এখন আরও সহজ। গুগল দিয়ে লগইন করেই শুরু করো!',
    priority: 'Important',
  },
  {
    title: 'সাপ্তাহিক লাইভ MCQ কুইজ চ্যালেঞ্জ',
    body: 'প্রতিদিন কুইজ ট্যাবে গিয়ে নিজের পছন্দের বিষয়ের ফ্রি MCQ কুইজ দাও এবং লিডারবোর্ডে পয়েন্ট বাড়াও।',
    priority: 'Normal',
  },
];

export function formatTimestampBn(ts?: { seconds?: number; toDate?: () => Date } | null): string {
  if (!ts) return 'এইমাত্র';
  let date: Date;
  if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (typeof ts.seconds === 'number') {
    date = new Date(ts.seconds * 1000);
  } else {
    return 'এইমাত্র';
  }
  return date.toLocaleString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

export function getTsMillis(ts?: { seconds?: number; toDate?: () => Date; toMillis?: () => number } | null): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function formatDayLabelBn(ts?: { seconds?: number; toDate?: () => Date; toMillis?: () => number } | null): string {
  const ms = getTsMillis(ts);
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const msgKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (msgKey === todayKey) return 'আজ';
  const yesterday = new Date(now.getTime() - 86400000);
  const yKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
  if (msgKey === yKey) return 'গতকাল';
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

export function formatMessageTime(ts?: { seconds?: number; toDate?: () => Date } | null): string {
  if (!ts) return '';
  let date: Date;
  if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (typeof ts.seconds === 'number') {
    date = new Date(ts.seconds * 1000);
  } else {
    return '';
  }
  return date.toLocaleTimeString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
