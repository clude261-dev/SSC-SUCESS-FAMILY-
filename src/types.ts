export type StudentClass =
  | 'Class 6'
  | 'Class 7'
  | 'Class 8'
  | 'Class 9'
  | 'Class 10'
  | 'SSC Batch'
  | 'Mentor';

export type SuggestionClassFilter =
  | 'All Classes'
  | 'Class 6'
  | 'Class 7'
  | 'Class 8'
  | 'Class 9'
  | 'Class 10'
  | 'SSC Batch';

export type TargetGroup = 'Science' | 'Commerce' | 'Humanities' | 'General';

export type SuggestionCategory =
  | 'Suggestion'
  | 'CQ / Srijonshil'
  | 'MCQ'
  | 'Knowledge & Comprehension'
  | 'Important CQ/MCQ'
  | 'Writing & Grammar'
  | 'Board Question'
  | 'Model Test'
  | 'Short Note'
  | 'Formula';

export type ChannelId =
  | 'general'
  | 'suggestions'
  | 'math-science'
  | 'bangla-english'
  | 'ict-gk'
  | 'exam-help';

export type NoticePriority = 'Normal' | 'Important' | 'Exam';

export type MemberRole = 'owner' | 'admin' | 'member';
export type MemberStatus = 'active' | 'removed';

export type AppTab = 'home' | 'feed' | 'chat' | 'suggestions' | 'ai' | 'quiz' | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  studentClass: StudentClass;
  targetGroup: TargetGroup;
  bio?: string;
  points: number;
  quizzesCompleted: number;
  role: MemberRole;
  status?: MemberStatus;
  visibility: 'group';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudyTask {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  completed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  channelId: ChannelId;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorClass?: string;
  text: string;
  isAiMessage: boolean;
  replyToId?: string;
  replyToAuthor?: string;
  replyToSnippet?: string;
  visibility: 'group';
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface Suggestion {
  id: string;
  authorId: string;
  authorName: string;
  authorClass?: string;
  title: string;
  subject: string;
  studentClass: SuggestionClassFilter;
  category: SuggestionCategory;
  chapter?: string;
  content: string;
  pdfUrl?: string;
  pdfName?: string;
  imageUrl?: string;
  videoUrl?: string;
  extraLink?: string;
  extraLinkLabel?: string;
  upvotesCount: number;
  pinned: boolean;
  visibility: 'group' | 'private';
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface Bookmark {
  suggestionId: string;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface Notice {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  priority: NoticePriority;
  visibility: 'group';
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizResult {
  id: string;
  userId: string;
  userName: string;
  studentClass?: string;
  subject: string;
  score: number;
  totalQuestions: number;
  pointsEarned: number;
  visibility: 'group';
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
}

export type PostMediaType = 'none' | 'image' | 'video' | 'audio' | 'file';

export interface SocialPost {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorClass?: string;
  subject?: string;
  text: string;
  mediaType: PostMediaType;
  mediaUrl?: string;
  mediaName?: string;
  likesCount: number;
  commentsCount: number;
  visibility: 'group';
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
  updatedAt?: { seconds?: number; toDate?: () => Date } | null;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorClass?: string;
  text: string;
  createdAt?: { seconds?: number; toDate?: () => Date } | null;
}

export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 80,
  BIO_MAX: 240,
  TASK_TITLE_MAX: 140,
  SUBJECT_MAX: 60,
  MESSAGE_TEXT_MAX: 2000,
  REPLY_SNIPPET_MAX: 180,
  SUGGESTION_TITLE_MIN: 3,
  SUGGESTION_TITLE_MAX: 140,
  SUGGESTION_CHAPTER_MAX: 80,
  SUGGESTION_CONTENT_MIN: 0,
  SUGGESTION_CONTENT_MAX: 6000,
  NOTICE_TITLE_MIN: 3,
  NOTICE_TITLE_MAX: 140,
  NOTICE_BODY_MIN: 5,
  NOTICE_BODY_MAX: 2000,
  POST_TEXT_MAX: 3000,
  COMMENT_TEXT_MAX: 800,
} as const;

export const ALLOWED_ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}
