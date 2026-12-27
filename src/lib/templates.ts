import { SuggestionCategory, SuggestionClassFilter } from '../types';

export interface SubjectNoteTemplate {
  id: string;
  subject: string;
  category: SuggestionCategory;
  studentClass: SuggestionClassFilter;
  titlePlaceholder: string;
  chapterPlaceholder: string;
  bodyTemplate: string;
}

const GENERAL_CQ_MCQ_TEMPLATE = (bookName: string) => `## ১. গুরুত্বপূর্ণ জ্ঞানমূলক প্রশ্ন (ক — ১ নম্বর)
1. [প্রশ্ন ১ লেখো] — **উত্তর:** [সংক্ষিপ্ত উত্তর]
2. [প্রশ্ন ২ লেখো] — **উত্তর:** [সংক্ষিপ্ত উত্তর]
3. [প্রশ্ন ৩ লেখো] — **উত্তর:** [সংক্ষিপ্ত উত্তর]

## ২. গুরুত্বপূর্ণ অনুধাবনমূলক প্রশ্ন (খ — ২ নম্বর)
1. [প্রশ্ন ১ লেখো] — ব্যাখ্যার মূল পয়েন্ট: [এখানে লেখো]
2. [প্রশ্ন ২ লেখো] — ব্যাখ্যার মূল পয়েন্ট: [এখানে লেখো]

## ৩. সম্ভাব্য সৃজনশীল (CQ — গ ও ঘ)
- **উদ্দীপক-১ এর মূল বিষয়:** [${bookName} এর কোন টপিক থেকে আসবে]
  - **গ (প্রয়োগ):** [কী নির্ণয় বা ব্যাখ্যা করতে হবে]
  - **ঘ (উচ্চতর দক্ষতা):** [মূল্যায়ন বা যুক্তির মূল দিক]

## ৪. কমন বহুনির্বাচনী (MCQ) ও মূল তথ্য
- [গুরুত্বপূর্ণ সাল/সংজ্ঞা/তথ্য ১]
- [গুরুত্বপূর্ণ সাল/সংজ্ঞা/তথ্য ২]

## ৫. পরীক্ষার শেষ মুহূর্তের টিপস
- [খাতায় উত্তর সাজানোর নিয়ম ও কমন ভুল এড়ানোর পরামর্শ]`;

export const SUBJECT_NOTE_TEMPLATES: SubjectNoteTemplate[] = [
  {
    id: 'tpl-bangla-1',
    subject: 'বাংলা ১ম পত্র (Bangla 1st)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'বাংলা ১ম পত্র — গদ্য/পদ্য সৃজনশীল (CQ), জ্ঞান-অনুধাবন ও MCQ সাজেশন',
    chapterPlaceholder: 'গদ্য / পদ্য / উপন্যাস / নাটক',
    bodyTemplate: `## ১. লেখক বা কবি পরিচিতি
- জন্ম ও মৃত্যু: [এখানে লেখো]
- উল্লেখযোগ্য রচনা ও উপাধি: [এখানে লেখো]

## ২. মূলভাব ও শিক্ষা (সহজ ভাষায়)
- [৩–৪ লাইনে মূল বক্তব্য]

## ৩. জ্ঞানমূলক (ক) ও অনুধাবনমূলক (খ) সাজেশন
1. **(ক)** [প্রশ্ন] — **উত্তর:** [উত্তর]
2. **(খ)** [প্রশ্ন] — মূলভাব: [ব্যাখ্যা]

## ৪. সৃজনশীল (CQ — গ ও ঘ) সম্ভাব্য টপিক
- [উদ্দীপকের ভাব ও তুলনামূলক বিশ্লেষণ]

## ৫. কমন বহুনির্বাচনী (MCQ) তথ্য
- [শব্দার্থ, চরিত্রের নাম, লাইন ও উৎস]`,
  },
  {
    id: 'tpl-bangla-2',
    subject: 'বাংলা ২য় পত্র (Bangla 2nd)',
    category: 'Writing & Grammar',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'বাংলা ২য় পত্র — ব্যাকরণ MCQ, অনুচ্ছেদ, ভাব-সম্প্রসারণ ও রচনা সাজেশন',
    chapterPlaceholder: 'ব্যাকরণ / নির্মিতি অংশ',
    bodyTemplate: `## ১. ব্যাকরণ অংশ (MCQ কমন টপিক)
- ধ্বনিতত্ত্ব, সন্ধি, সমাস, উপসর্গ, প্রত্যয়, কারক ও বিভক্তি, বাচ্য, উক্তি
- গুরুত্বপূর্ণ নিয়ম ও উদাহরণ: [এখানে লেখো]

## ২. নির্মিতি / রচনামূলক সাজেশন
- **অনুচ্ছেদ:** [১. ... ২. ... ৩. ...]
- **চিঠি / আবেদনপত্র:** [১. ... ২. ...]
- **প্রতিবেদন:** [১. ... ২. ...]
- **ভাব-সম্প্রসারণ:** [১. ... ২. ...]
- **সারাংশ / সারমর্ম:** [১. ... ২. ...]
- **প্রবন্ধ রচনা:** [১. ... ২. ... ৩. ...]

## ৩. কমন ভুল এড়ানোর টিপস
- [বানান ও সময় বণ্টনের পরামর্শ]`,
  },
  {
    id: 'tpl-english-1',
    subject: 'ইংরেজি ১ম পত্র (English 1st)',
    category: 'Suggestion',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'English 1st Paper — Seen Passage, Paragraph, Story & Letter Suggestion',
    chapterPlaceholder: 'Unit / Writing Part',
    bodyTemplate: `## 1. Important Seen Passages (MCQ & Open-ended Questions)
- Unit [X], Lesson [Y]: [Topic Name]
- Key Vocabulary & Synonyms: [Word = Meaning]

## 2. Unseen Passage & Information Transfer Tips
- [Scan dates, names, numbers first]

## 3. Writing Part Final Suggestion
- **Paragraph:** 1. [Topic] · 2. [Topic] · 3. [Topic]
- **Completing Story:** 1. [Title] · 2. [Title]
- **Email / Informal Letter:** 1. [Topic] · 2. [Topic]
- **Dialogue / Graph & Chart:** 1. [Topic] · 2. [Topic]`,
  },
  {
    id: 'tpl-english-2',
    subject: 'ইংরেজি ২য় পত্র (English 2nd)',
    category: 'Writing & Grammar',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'English 2nd Paper — Grammar Rules, CV, Application & Composition',
    chapterPlaceholder: 'Grammar / Composition',
    bodyTemplate: `## 1. Key Grammar Rules (Board Common)
- Right Form of Verbs / Narration / Voice Change / Completing Sentences / Tag Questions
- **Rule 1:** [Rule] — *Example:* [Example]
- **Rule 2:** [Rule] — *Example:* [Example]

## 2. Common Exam Mistakes
- ❌ [Wrong Sentence]
- ✅ [Correct Sentence]

## 3. Writing Part Suggestion
- **CV with Cover Letter:** 1. [Post] · 2. [Post]
- **Formal Letter / Application:** 1. [Topic] · 2. [Topic]
- **Composition:** 1. [Topic] · 2. [Topic] · 3. [Topic]`,
  },
  {
    id: 'tpl-math',
    subject: 'গণিত (General Math)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'সাধারণ গণিত — সূত্রাবলি, কমন সৃজনশীল (CQ) ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ২ / ৩ / ৮ / ৯ / ১৬ / ১৭',
    bodyTemplate: `## ১. জরুরি সূত্রাবলি
- $(a + b)^2 = a^2 + 2ab + b^2$
- $\\sin^2\\theta + \\cos^2\\theta = 1$

## ২. কমন সৃজনশীল (CQ) ও অনুশীলনীর গুরুত্বপূর্ণ অংক
- **ক (২ নম্বর):** [সহজ মান নির্ণয় / সংজ্ঞা]
- **খ (৪ নম্বর):** [মূল প্রমাণ বা সমাধান]
- **গ (৪ নম্বর):** [উচ্চতর প্রয়োগ]
- **বইয়ের দাগ নম্বর:** উদাহরণ [..] ও অনুশীলনী [..]

## ৩. MCQ শর্টকাট ও কমন প্রশ্ন
- [ক্যালকুলেটর বা শর্টকাট টিপস]`,
  },
  {
    id: 'tpl-higher-math',
    subject: 'উচ্চতর গণিত (Higher Math)',
    category: 'Formula',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'উচ্চতর গণিত — উপপাদ্য, সূত্র, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ২ / ৮ / ৯ / ১১ / ১৩ / ১৪',
    bodyTemplate: `## ১. মূল সূত্র ও উপপাদ্য
- [উপপাদ্য / অভেদ / স্থানাঙ্ক জ্যামিতির সূত্র]

## ২. সৃজনশীল (CQ) কমন অংশ
- **ক)** [সরল মান নির্ণয়]
- **খ)** [মূল প্রমাণ / সমাধান]
- **গ)** [বাস্তব প্রয়োগ / জ্যামিতিক প্রমাণ]

## ৩. বোর্ড পরীক্ষার গুরুত্বপূর্ণ MCQ ও টিপস
- [সম্ভাব্য শর্ত ও সাধারণ ভুল]`,
  },
  {
    id: 'tpl-physics',
    subject: 'পদার্থবিজ্ঞান (Physics)',
    category: 'Formula',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'পদার্থবিজ্ঞান — সূত্র, SI একক, গাণিতিক CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ২ / ৩ / ৪ / ৫ / ৮ / ১১',
    bodyTemplate: `## ১. জ্ঞানমূলক (ক) ও অনুধাবনমূলক (খ)
- [গুরুত্বপূর্ণ সংজ্ঞা ও ব্যাখ্যা প্রশ্ন]

## ২. সূত্র ও SI একক তালিকা
| রাশি | সূত্র | SI একক |
| --- | --- | --- |
| বেগ ($v$) | $s / t$ | m/s |
| বল ($F$) | $ma$ | N |
| কাজ ($W$) | $Fs$ | J |
| ক্ষমতা ($P$) | $W/t$ | W |

## ৩. গাণিতিক সৃজনশীল (CQ — গ ও ঘ) কমন টাইপ
- [গতি, বল, কাজ-শক্তি, বর্তনী বা দর্পণ/লেন্সের ম্যাথ]

## ৪. কমন MCQ পয়েন্ট
- [মাত্রা সমীকরণ, একক, গ্রাফ বিশ্লেষণ]`,
  },
  {
    id: 'tpl-chemistry',
    subject: 'রসায়ন (Chemistry)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'রসায়ন — বিক্রিয়া, সমীকরণ, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ৪ / ৫ / ৬ / ৭ / ১১',
    bodyTemplate: `## ১. গুরুত্বপূর্ণ মৌল, সংকেত ও যোজনী
- [সংকেত ও আণবিক ভর]

## ২. প্রধান রাসায়নিক বিক্রিয়া (সমতাকরণসহ)
- বিক্রিয়া ১: [বিক্রিয়ক → উৎপাদ]
- বিক্রিয়া ২: [বিক্রিয়ক → উৎপাদ]

## ৩. জ্ঞান (ক), অনুধাবন (খ) ও সৃজনশীল (গ, ঘ)
- **পার্থক্য / ব্যাখ্যা:** [যেমন: আয়নিক বনাম সমযোজী]
- **গাণিতিক অংশ:** মোল সংখ্যা, শতকরা সংযুতি, লিমিটিং বিক্রিয়ক

## ৪. MCQ শর্ট নোট
- [pH মান, পর্যায় সারণি, আকরিক ও জৈব যৌগ]`,
  },
  {
    id: 'tpl-biology',
    subject: 'জীববিজ্ঞান (Biology)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'জীববিজ্ঞান — চিত্রসহ CQ, জ্ঞান-অনুধাবন ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ২ / ৪ / ৬ / ৮ / ১১',
    bodyTemplate: `## ১. জ্ঞানমূলক (ক) ও অনুধাবনমূলক (খ)
- [বৈজ্ঞানিক নাম, সংজ্ঞা ও কারণ ব্যাখ্যা]

## ২. পরীক্ষার জন্য জরুরি চিত্র (চিহ্নিতকরণসহ)
- [কোন কোন চিত্র অনুশীলন করতে হবে]

## ৩. সৃজনশীল (গ ও ঘ) ও পার্থক্য নোট
- [ধাপসমূহ, কাজ, রোগের কারণ ও প্রতিকার]

## ৪. কমন MCQ তথ্য
- [সংখ্যা, অঙ্গাণু ও বৈশিষ্ট্য]`,
  },
  {
    id: 'tpl-gen-science',
    subject: 'সাধারণ বিজ্ঞান (General Science)',
    category: 'Important CQ/MCQ',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'সাধারণ বিজ্ঞান — অধ্যায়ভিত্তিক CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় নম্বর ও নাম',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('সাধারণ বিজ্ঞান'),
  },
  {
    id: 'tpl-ict',
    subject: 'তথ্য ও যোগাযোগ প্রযুক্তি (ICT)',
    category: 'MCQ',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'ICT — পূর্ণরূপ, কমন MCQ ও ব্যবহারিক সাজেশন',
    chapterPlaceholder: 'অধ্যায় ১ – ৫',
    bodyTemplate: `## ১. গুরুত্বপূর্ণ পূর্ণরূপ (Full Forms)
- **CPU:** Central Processing Unit
- **RAM / ROM:** Random Access / Read Only Memory
- **HTML / HTTP / URL:** [পূর্ণরূপ লেখো]

## ২. অধ্যায়ভিত্তিক কমন MCQ ও শর্ট নোট
1. [প্রশ্ন ১] — **উত্তর:** [উত্তর]
2. [প্রশ্ন ২] — **উত্তর:** [উত্তর]

## ৩. ব্যবহারিক ও সমস্যা সমাধানের টিপস
- [সফটওয়্যার শর্টকাট ও ট্রাবলশুটিং]`,
  },
  {
    id: 'tpl-bgs',
    subject: 'বাংলাদেশ ও বিশ্বপরিচয় (BGS)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'বাংলাদেশ ও বিশ্বপরিচয় — সাল, জ্ঞান-অনুধাবন ও CQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ১ – ১৬',
    bodyTemplate: `## ১. গুরুত্বপূর্ণ সাল, চুক্তি ও ঘটনাবলি
- **১৯৫২:** ভাষা আন্দোলন
- **১৯৬৯:** গণঅভ্যুত্থান
- **১৯৭১:** মহান মুক্তিযুদ্ধ

${GENERAL_CQ_MCQ_TEMPLATE('বাংলাদেশ ও বিশ্বপরিচয়')}`,
  },
  {
    id: 'tpl-history',
    subject: 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা — সৃজনশীল (CQ) ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও সভ্যতার নাম',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা'),
  },
  {
    id: 'tpl-geography',
    subject: 'ভূগোল ও পরিবেশ (Geography)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'ভূগোল ও পরিবেশ — চিত্র, মানচিত্র, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও টপিক',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('ভূগোল ও পরিবেশ'),
  },
  {
    id: 'tpl-civics',
    subject: 'পৌরনীতি ও নাগরিকতা (Civics)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'পৌরনীতি ও নাগরিকতা — CQ, জ্ঞান-অনুধাবন ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও টপিক',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('পৌরনীতি ও নাগরিকতা'),
  },
  {
    id: 'tpl-economics',
    subject: 'অর্থনীতি (Economics)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'অর্থনীতি — সূচি, রেখাচিত্র, সূত্র, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও টপিক',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('অর্থনীতি'),
  },
  {
    id: 'tpl-accounting',
    subject: 'হিসাববিজ্ঞান (Accounting)',
    category: 'Formula',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'হিসাববিজ্ঞান — সমীকরণ, জাবেদা, আর্থিক বিবরণী CQ ও MCQ',
    chapterPlaceholder: 'অধ্যায় ২ / ৬ / ৯ / ১০',
    bodyTemplate: `## ১. মৌলিক হিসাব সমীকরণ ও নিয়ম
- $A = L + E$ (সম্পদ = দায় + মালিকানাস্বত্ব)
| হিসাব | বৃদ্ধি | হ্রাস |
| --- | --- | --- |
| সম্পদ / ব্যয় | ডেবিট | ক্রেডিট |
| দায় / আয় / মূলধন | ক্রেডিট | ডেবিট |

## ২. কমন সৃজনশীল (CQ) ও গাণিতিক ছক
- [জাবেদা, খতিয়ান, রেওয়ামিল, নগদান বই ও আর্থিক বিবরণী টিপস]

## ৩. কমন MCQ পয়েন্ট
- [হিসাবের শ্রেণিবিভাগ ও নীতিমালা]`,
  },
  {
    id: 'tpl-finance',
    subject: 'ফিন্যান্স ও ব্যাংকিং (Finance)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'ফিন্যান্স ও ব্যাংকিং — অর্থের সময়মূল্য সূত্র, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ৩ / ৪ / ৫ / ৯',
    bodyTemplate: `## ১. জরুরি সূত্র (গাণিতিক অংশ)
- $FV = PV(1 + i)^n$
- $PV = FV / (1 + i)^n$

${GENERAL_CQ_MCQ_TEMPLATE('ফিন্যান্স ও ব্যাংকিং')}`,
  },
  {
    id: 'tpl-business',
    subject: 'ব্যবসায় উদ্যোগ (Business)',
    category: 'CQ / Srijonshil',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'ব্যবসায় উদ্যোগ — অধ্যায়ভিত্তিক CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও টপিক',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('ব্যবসায় উদ্যোগ'),
  },
  {
    id: 'tpl-agriculture',
    subject: 'কৃষি শিক্ষা (Agriculture)',
    category: 'Important CQ/MCQ',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'কৃষি শিক্ষা — কমন CQ, জ্ঞান-অনুধাবন ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পরিচ্ছেদ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('কৃষি শিক্ষা'),
  },
  {
    id: 'tpl-home-science',
    subject: 'গার্হস্থ্য বিজ্ঞান (Home Science)',
    category: 'Important CQ/MCQ',
    studentClass: 'SSC Batch',
    titlePlaceholder: 'গার্হস্থ্য বিজ্ঞান — CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('গার্হস্থ্য বিজ্ঞান'),
  },
  {
    id: 'tpl-islam',
    subject: 'ইসলাম ও নৈতিক শিক্ষা',
    category: 'Important CQ/MCQ',
    studentClass: 'All Classes',
    titlePlaceholder: 'ইসলাম ও নৈতিক শিক্ষা — আয়াত/হাদিস, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('ইসলাম ও নৈতিক শিক্ষা'),
  },
  {
    id: 'tpl-hindu',
    subject: 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
    category: 'Important CQ/MCQ',
    studentClass: 'All Classes',
    titlePlaceholder: 'হিন্দুধর্ম ও নৈতিক শিক্ষা — শ্লোক, CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('হিন্দুধর্ম ও নৈতিক শিক্ষা'),
  },
  {
    id: 'tpl-christian',
    subject: 'খ্রিষ্টধর্ম ও নৈতিক শিক্ষা',
    category: 'Important CQ/MCQ',
    studentClass: 'All Classes',
    titlePlaceholder: 'খ্রিষ্টধর্ম ও নৈতিক শিক্ষা — CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('খ্রিষ্টধর্ম ও নৈতিক শিক্ষা'),
  },
  {
    id: 'tpl-buddhist',
    subject: 'বৌদ্ধধর্ম ও নৈতিক শিক্ষা',
    category: 'Important CQ/MCQ',
    studentClass: 'All Classes',
    titlePlaceholder: 'বৌদ্ধধর্ম ও নৈতিক শিক্ষা — CQ ও MCQ সাজেশন',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('বৌদ্ধধর্ম ও নৈতিক শিক্ষা'),
  },
  {
    id: 'tpl-pe',
    subject: 'শারীরিক শিক্ষা ও স্বাস্থ্য',
    category: 'Short Note',
    studentClass: 'All Classes',
    titlePlaceholder: 'শারীরিক শিক্ষা, স্বাস্থ্য বিজ্ঞান ও খেলাধুলা — সংক্ষিপ্ত নোট ও MCQ',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('শারীরিক শিক্ষা ও স্বাস্থ্য'),
  },
  {
    id: 'tpl-career',
    subject: 'ক্যারিয়ার শিক্ষা (Career)',
    category: 'Short Note',
    studentClass: 'All Classes',
    titlePlaceholder: 'ক্যারিয়ার শিক্ষা — গুরুত্বপূর্ণ নোট ও প্রশ্নোত্তর',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('ক্যারিয়ার শিক্ষা'),
  },
  {
    id: 'tpl-arts',
    subject: 'চারু ও কারুকলা (Arts)',
    category: 'Short Note',
    studentClass: 'All Classes',
    titlePlaceholder: 'চারু ও কারুকলা — MCQ ও শর্ট নোট',
    chapterPlaceholder: 'অধ্যায় ও পাঠ',
    bodyTemplate: GENERAL_CQ_MCQ_TEMPLATE('চারু ও কারুকলা'),
  },
];

export const STARTER_PACK_NOTES: Array<{
  title: string;
  subject: string;
  studentClass: SuggestionClassFilter;
  category: SuggestionCategory;
  chapter: string;
  content: string;
}> = [
  {
    title: 'সাধারণ গণিত — বীজগণিত ও ত্রিকোণমিতির জরুরি সূত্রাবলি',
    subject: 'গণিত (General Math)',
    studentClass: 'SSC Batch',
    category: 'Formula',
    chapter: 'অধ্যায় ৩ ও অধ্যায় ৯',
    content: `## বীজগাণিতিক রাশির মূল সূত্র
- $(a+b)^2 = a^2 + 2ab + b^2$
- $(a-b)^2 = a^2 - 2ab + b^2$
- $a^2 - b^2 = (a+b)(a-b)$
- $(a+b)^3 = a^3 + 3a^2b + 3ab^2 + b^3$

## ত্রিকোণমিতির ৩টি প্রধান অভেদ
- $\\sin^2\\theta + \\cos^2\\theta = 1$
- $1 + \\tan^2\\theta = \\sec^2\\theta$
- $1 + \\cot^2\\theta = \\csc^2\\theta$`,
  },
  {
    title: 'পদার্থবিজ্ঞান — গতি ও বলের সব সূত্র এক নজরে',
    subject: 'পদার্থবিজ্ঞান (Physics)',
    studentClass: 'Class 10',
    category: 'Formula',
    chapter: 'অধ্যায় ২ ও ৩',
    content: `## গতির ৪টি সমীকরণ
- $v = u + at$
- $s = \\frac{u+v}{2} t$
- $s = ut + \\frac{1}{2}at^2$
- $v^2 = u^2 + 2as$

## বল ও ভরবেগের সূত্র
| রাশি | সূত্র | একক |
| --- | --- | --- |
| ভরবেগ ($p$) | $mv$ | kg·m/s |
| বল ($F$) | $ma$ | N |
| কাজ ($W$) | $Fs$ | J (জুল) |
| ক্ষমতা ($P$) | $W/t$ | W (ওয়াট) |`,
  },
  {
    title: 'English 2nd Paper — Right Form of Verbs (Core Rules)',
    subject: 'ইংরেজি ২য় পত্র (English 2nd)',
    studentClass: 'Class 9',
    category: 'Writing & Grammar',
    chapter: 'Grammar Essentials',
    content: `## ৫টি সবচেয়ে বেশি আসা নিয়ম
1. **Universal Truth / Habit:** Present Indefinite tense বসে। (*The sun rises in the east.*)
2. **Yesterday / Ago / Last:** Past Indefinite tense বসে। (*He visited Cox's Bazar last week.*)
3. **Already / Just / Recently:** Present Perfect tense বসে। (*She has just finished her work.*)
4. **While + Verb:** Direct থাকলে \`verb+ing\`, Subject থাকলে Past Continuous বসে।
5. **Preposition এর পর:** \`to\` ছাড়া অন্য সব preposition এর পর \`verb+ing\` বসে।`,
  },
  {
    title: 'বাংলা ২য় পত্র — ভাব-সম্প্রসারণ ও সারাংশ লেখার সঠিক কৌশল',
    subject: 'বাংলা ২য় পত্র (Bangla 2nd)',
    studentClass: 'SSC Batch',
    category: 'Writing & Grammar',
    chapter: 'নির্মিতি অংশ',
    content: `## ভাব-সম্প্রসারণ লেখার ৩ ধাপ
1. **মূলভাব:** কবিতা বা প্রবচনের মূল কথাটি ৩–৪ লাইনে স্পষ্টভাবে লেখো।
2. **সম্প্রসারিত ভাব:** যুক্তি, বাস্তব উদাহরণ ও প্রাসঙ্গিক তথ্য দিয়ে ২ অনুচ্ছেদে ব্যাখ্যা করো।
3. **মন্তব্য:** শিক্ষণীয় উপসংহারে ৩–৪ লাইনে শেষ করো।`,
  },
  {
    title: 'রসায়ন — পর্যায় সারণি ও রাসায়নিক বন্ধন সৃজনশীল (CQ) নোট',
    subject: 'রসায়ন (Chemistry)',
    studentClass: 'Class 10',
    category: 'CQ / Srijonshil',
    chapter: 'অধ্যায় ৪ ও ৫',
    content: `## দ্রুত মনে রাখার পয়েন্ট
- একই পর্যায়ে বাম থেকে ডানে গেলে **পারমাণবিক আকার কমে** এবং **তড়িৎ ঋণাত্মকতা বাড়ে**।
- একই গ্রুপে উপর থেকে নিচে গেলে **পারমাণবিক আকার বাড়ে**।

## আয়নিক বনাম সমযোজী বন্ধন
- **আয়নিক:** ধাতু + অধাতু (ইলেকট্রন আদান-প্রদান), গলনাঙ্ক বেশি।
- **সমযোজী:** অধাতু + অধাতু (ইলেকট্রন শেয়ার), সাধারণত পানিতে অদ্রবণীয়।`,
  },
  {
    title: 'তথ্য ও যোগাযোগ প্রযুক্তি (ICT) — গুরুত্বপূর্ণ পূর্ণরূপ ও MCQ নোট',
    subject: 'তথ্য ও যোগাযোগ প্রযুক্তি (ICT)',
    studentClass: 'All Classes',
    category: 'MCQ',
    chapter: 'অধ্যায় ১ – ৫',
    content: `## পরীক্ষায় কমন পূর্ণরূপসমূহ
- **ICT:** Information and Communication Technology
- **HTTP:** HyperText Transfer Protocol
- **URL:** Uniform Resource Locator
- **LAN:** Local Area Network
- **ROM:** Read Only Memory
- **RAM:** Random Access Memory`,
  },
  {
    title: 'পড়াশোনায় মনোযোগ ও অতিরিক্ত স্টাডি গাইড',
    subject: 'অতিরিক্ত (Additional)',
    studentClass: 'All Classes',
    category: 'Short Note',
    chapter: 'স্টাডি টিপস ও গাইড',
    content: `## মূল পয়েন্টসমূহ
- **লক্ষ্য ঠিক করো:** প্রতিদিন কোন অধ্যায়টি শেষ করবে আগে লিখে রাখো।
- **পোমোডোরো কৌশল:** ২৫ মিনিট মনোযোগ দিয়ে পড়ো, তারপর ৫ মিনিট বিরতি নাও।
- **ফোন দূরে রাখো:** পড়ার সময় নোটিফিকেশন বন্ধ রাখো।`,
  },
];
