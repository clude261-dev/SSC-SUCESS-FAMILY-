import { QuizQuestion } from '../types';

interface BankEntry {
  subjects: string[];
  bn: QuizQuestion;
  en: QuizQuestion;
}

const QUIZ_BANK: BankEntry[] = [
  // গণিত (General Math)
  {
    subjects: ['গণিত (General Math)', 'উচ্চতর গণিত (Higher Math)'],
    bn: {
      question: 'যদি sin θ = 3/5 হয় (0° < θ < 90°), তবে cos θ এর মান কত?',
      options: ['4/5', '3/4', '5/4', '5/3'],
      correctIndex: 0,
      explanation: 'cos θ = √(1 - sin²θ) = √(1 - 9/25) = √(16/25) = 4/5।',
    },
    en: {
      question: 'If sin θ = 3/5 (0° < θ < 90°), what is the value of cos θ?',
      options: ['4/5', '3/4', '5/4', '5/3'],
      correctIndex: 0,
      explanation: 'cos θ = √(1 - sin²θ) = √(1 - 9/25) = √(16/25) = 4/5.',
    },
  },
  {
    subjects: ['গণিত (General Math)'],
    bn: {
      question: 'a + b = 5 এবং ab = 6 হলে a² + b² এর মান কত?',
      options: ['11', '13', '19', '25'],
      correctIndex: 1,
      explanation: 'a² + b² = (a + b)² - 2ab = 5² - 2×6 = 25 - 12 = 13।',
    },
    en: {
      question: 'If a + b = 5 and ab = 6, what is a² + b²?',
      options: ['11', '13', '19', '25'],
      correctIndex: 1,
      explanation: 'a² + b² = (a + b)² - 2ab = 25 - 12 = 13.',
    },
  },
  {
    subjects: ['গণিত (General Math)'],
    bn: {
      question: 'একটি সমকোণী ত্রিভুজের সূক্ষ্মকোণদ্বয়ের সমষ্টি কত ডিগ্রি?',
      options: ['45°', '60°', '90°', '180°'],
      correctIndex: 2,
      explanation: 'ত্রিভুজের তিন কোণের সমষ্টি 180° এবং একটি কোণ 90°, তাই বাকি দুই কোণের সমষ্টি 90°।',
    },
    en: {
      question: 'What is the sum of the two acute angles in a right-angled triangle?',
      options: ['45°', '60°', '90°', '180°'],
      correctIndex: 2,
      explanation: 'Total angle sum is 180° and one angle is 90°, so the remaining two add up to 90°.',
    },
  },
  {
    subjects: ['গণিত (General Math)', 'উচ্চতর গণিত (Higher Math)'],
    bn: {
      question: 'tan 45° + cot 45° এর মান কত?',
      options: ['0', '1', '2', '√2'],
      correctIndex: 2,
      explanation: 'tan 45° = 1 এবং cot 45° = 1, সুতরাং 1 + 1 = 2।',
    },
    en: {
      question: 'What is the value of tan 45° + cot 45°?',
      options: ['0', '1', '2', '√2'],
      correctIndex: 2,
      explanation: 'tan 45° = 1 and cot 45° = 1, so tan 45° + cot 45° = 2.',
    },
  },
  {
    subjects: ['গণিত (General Math)'],
    bn: {
      question: '২, ৫, ৮, ১১, ... সমান্তর ধারার ১০ম পদ কত?',
      options: ['26', '29', '32', '35'],
      correctIndex: 1,
      explanation: 'n-তম পদ = a + (n - 1)d = 2 + (10 - 1)×3 = 2 + 27 = 29।',
    },
    en: {
      question: 'What is the 10th term of the arithmetic progression 2, 5, 8, 11, ...?',
      options: ['26', '29', '32', '35'],
      correctIndex: 1,
      explanation: 'nth term = a + (n - 1)d = 2 + 9×3 = 29.',
    },
  },
  {
    subjects: ['গণিত (General Math)'],
    bn: {
      question: 'log₁₀(1000) এর মান কত?',
      options: ['2', '3', '4', '10'],
      correctIndex: 1,
      explanation: '10³ = 1000 হওয়ায় log₁₀(1000) = 3।',
    },
    en: {
      question: 'What is the value of log₁₀(1000)?',
      options: ['2', '3', '4', '10'],
      correctIndex: 1,
      explanation: 'Since 10³ = 1000, log₁₀(1000) = 3.',
    },
  },
  {
    subjects: ['গণিত (General Math)'],
    bn: {
      question: 'বৃত্তের পরিধি ও ব্যাসের অনুপাতকে কী বলে?',
      options: ['e', 'π (পাই)', 'θ (থিটা)', 'r (ব্যাসার্ধ)'],
      correctIndex: 1,
      explanation: 'যেকোনো বৃত্তের পরিধি ও ব্যাসের ধ্রুবক অনুপাত হলো π ≈ 3.1416।',
    },
    en: {
      question: 'What is the constant ratio of a circle’s circumference to its diameter?',
      options: ['e', 'π (Pi)', 'θ (Theta)', 'r (Radius)'],
      correctIndex: 1,
      explanation: 'Circumference / diameter = π ≈ 3.1416 for every circle.',
    },
  },
  {
    subjects: ['উচ্চতর গণিত (Higher Math)'],
    bn: {
      question: 'f(x) = x² - 4x + 3 হলে f(1) এর মান কত?',
      options: ['0', '2', '4', '6'],
      correctIndex: 0,
      explanation: 'f(1) = 1² - 4(1) + 3 = 1 - 4 + 3 = 0।',
    },
    en: {
      question: 'If f(x) = x² - 4x + 3, what is f(1)?',
      options: ['0', '2', '4', '6'],
      correctIndex: 0,
      explanation: 'f(1) = 1 - 4 + 3 = 0.',
    },
  },
  {
    subjects: ['উচ্চতর গণিত (Higher Math)'],
    bn: {
      question: 'A(0, 0) ও B(3, 4) বিন্দুদ্বয়ের মধ্যবর্তী দূরত্ব কত একক?',
      options: ['3', '4', '5', '7'],
      correctIndex: 2,
      explanation: 'দূরত্ব = √((3-0)² + (4-0)²) = √(9 + 16) = √25 = 5 একক।',
    },
    en: {
      question: 'What is the distance between points A(0, 0) and B(3, 4)?',
      options: ['3', '4', '5', '7'],
      correctIndex: 2,
      explanation: 'Distance = √((3-0)² + (4-0)²) = √25 = 5 units.',
    },
  },
  {
    subjects: ['উচ্চতর গণিত (Higher Math)'],
    bn: {
      question: 'একটি ছক্কা একবার নিক্ষেপ করলে জোড় সংখ্যা আসার সম্ভাবনা কত?',
      options: ['1/6', '1/3', '1/2', '2/3'],
      correctIndex: 2,
      explanation: 'মোট ফলাফল ৬টি, জোড় সংখ্যা {2, 4, 6} অর্থাৎ ৩টি। সম্ভাবনা = 3/6 = 1/2।',
    },
    en: {
      question: 'What is the probability of rolling an even number on a fair die?',
      options: ['1/6', '1/3', '1/2', '2/3'],
      correctIndex: 2,
      explanation: 'There are 3 even faces (2, 4, 6) out of 6, so P = 3/6 = 1/2.',
    },
  },

  // পদার্থবিজ্ঞান (Physics)
  {
    subjects: ['পদার্থবিজ্ঞান (Physics)', 'সাধারণ বিজ্ঞান (General Science)'],
    bn: {
      question: 'বলের SI একক কোনটি?',
      options: ['জুল (J)', 'নিউটন (N)', 'ওয়াট (W)', 'প্যাসকেল (Pa)'],
      correctIndex: 1,
      explanation: 'বল F = ma; এর SI একক kg·m/s² বা নিউটন (N)।',
    },
    en: {
      question: 'What is the SI unit of force?',
      options: ['Joule (J)', 'Newton (N)', 'Watt (W)', 'Pascal (Pa)'],
      correctIndex: 1,
      explanation: 'Force F = ma has the SI unit kg·m/s², called the Newton (N).',
    },
  },
  {
    subjects: ['পদার্থবিজ্ঞান (Physics)'],
    bn: {
      question: 'ওহমের সূত্র অনুযায়ী নিচের কোন সম্পর্কটি সঠিক?',
      options: ['V = I / R', 'V = IR', 'I = VR', 'R = VI'],
      correctIndex: 1,
      explanation: 'স্থির তাপমাত্রায় পরিবাহীর দুই প্রান্তের বিভব পার্থক্য V = IR।',
    },
    en: {
      question: 'According to Ohm’s Law, which relation is correct?',
      options: ['V = I / R', 'V = IR', 'I = VR', 'R = VI'],
      correctIndex: 1,
      explanation: 'At constant temperature, potential difference V = I × R.',
    },
  },
  {
    subjects: ['পদার্থবিজ্ঞান (Physics)'],
    bn: {
      question: 'একটি বস্তুর ভর 2 kg এবং বেগ 3 m/s হলে গতিশক্তি কত জুল?',
      options: ['6 J', '9 J', '12 J', '18 J'],
      correctIndex: 1,
      explanation: 'গতিশক্তি T = ½mv² = ½ × 2 × 3² = 9 জুল।',
    },
    en: {
      question: 'A 2 kg object moves at 3 m/s. What is its kinetic energy?',
      options: ['6 J', '9 J', '12 J', '18 J'],
      correctIndex: 1,
      explanation: 'Kinetic energy KE = ½mv² = ½ × 2 × 9 = 9 J.',
    },
  },
  {
    subjects: ['পদার্থবিজ্ঞান (Physics)'],
    bn: {
      question: 'শূন্যস্থানে আলোর বেগ প্রতি সেকেন্ডে কত?',
      options: ['3 × 10⁶ m/s', '3 × 10⁷ m/s', '3 × 10⁸ m/s', '3 × 10⁹ m/s'],
      correctIndex: 2,
      explanation: 'শূন্যস্থানে আলোর বেগ c = 3 × 10⁸ m/s (প্রায় ৩ লক্ষ কি.মি./সে.)।',
    },
    en: {
      question: 'What is the speed of light in vacuum?',
      options: ['3 × 10⁶ m/s', '3 × 10⁷ m/s', '3 × 10⁸ m/s', '3 × 10⁹ m/s'],
      correctIndex: 2,
      explanation: 'Light travels at approximately 3 × 10⁸ m/s in vacuum.',
    },
  },
  {
    subjects: ['পদার্থবিজ্ঞান (Physics)', 'সাধারণ বিজ্ঞান (General Science)'],
    bn: {
      question: 'ক্ষমতার (Power) SI একক কোনটি?',
      options: ['নিউটন', 'জুল', 'ওয়াট', 'ভোল্ট'],
      correctIndex: 2,
      explanation: 'ক্ষমতা P = W/t; প্রতি সেকেন্ডে ১ জুল কাজ করাকে ১ ওয়াট বলে।',
    },
    en: {
      question: 'What is the SI unit of power?',
      options: ['Newton', 'Joule', 'Watt', 'Volt'],
      correctIndex: 2,
      explanation: 'Power P = W/t is measured in Watts (J/s).',
    },
  },

  // রসায়ন (Chemistry)
  {
    subjects: ['রসায়ন (Chemistry)', 'সাধারণ বিজ্ঞান (General Science)'],
    bn: {
      question: 'বিশুদ্ধ পানির pH মান কত?',
      options: ['5', '6', '7', '9'],
      correctIndex: 2,
      explanation: 'বিশুদ্ধ পানি নিরপেক্ষ হওয়ায় এর pH মান 7।',
    },
    en: {
      question: 'What is the pH of pure water?',
      options: ['5', '6', '7', '9'],
      correctIndex: 2,
      explanation: 'Pure water is neutral, so its pH is 7.',
    },
  },
  {
    subjects: ['রসায়ন (Chemistry)'],
    bn: {
      question: 'সোডিয়ামের (Na) পারমাণবিক সংখ্যা কত?',
      options: ['9', '10', '11', '12'],
      correctIndex: 2,
      explanation: 'পর্যায় সারণিতে সোডিয়াম (Na)-এর পারমাণবিক সংখ্যা 11।',
    },
    en: {
      question: 'What is the atomic number of Sodium (Na)?',
      options: ['9', '10', '11', '12'],
      correctIndex: 2,
      explanation: 'Sodium has 11 protons, so its atomic number is 11.',
    },
  },
  {
    subjects: ['রসায়ন (Chemistry)'],
    bn: {
      question: '১ মোল যেকোনো পদার্থে অণুর সংখ্যা (অ্যাভোগাড্রো সংখ্যা) কত?',
      options: ['6.02 × 10²¹', '6.02 × 10²²', '6.02 × 10²³', '6.02 × 10²⁴'],
      correctIndex: 2,
      explanation: 'অ্যাভোগাড্রো সংখ্যা Nₐ = 6.02 × 10²³।',
    },
    en: {
      question: 'How many particles are in 1 mole (Avogadro’s number)?',
      options: ['6.02 × 10²¹', '6.02 × 10²²', '6.02 × 10²³', '6.02 × 10²⁴'],
      correctIndex: 2,
      explanation: 'Avogadro’s constant is 6.02 × 10²³ particles per mole.',
    },
  },
  {
    subjects: ['রসায়ন (Chemistry)'],
    bn: {
      question: 'খাবার লবণের রাসায়নিক সংকেত কোনটি?',
      options: ['NaOH', 'NaCl', 'KCl', 'CaCO₃'],
      correctIndex: 1,
      explanation: 'খাবার লবণ হলো সোডিয়াম ক্লোরাইড (NaCl)।',
    },
    en: {
      question: 'What is the chemical formula of table salt?',
      options: ['NaOH', 'NaCl', 'KCl', 'CaCO₃'],
      correctIndex: 1,
      explanation: 'Table salt is sodium chloride (NaCl).',
    },
  },
  {
    subjects: ['রসায়ন (Chemistry)'],
    bn: {
      question: 'নিচের কোনটি নিষ্ক্রিয় গ্যাস?',
      options: ['অক্সিজেন (O₂)', 'নাইট্রোজেন (N₂)', 'আর্গন (Ar)', 'হাইড্রোজেন (H₂)'],
      correctIndex: 2,
      explanation: 'আর্গন (Ar) পর্যায় সারণির ১৮ নম্বর গ্রুপের একটি নিষ্ক্রিয় গ্যাস।',
    },
    en: {
      question: 'Which of the following is a noble gas?',
      options: ['Oxygen (O₂)', 'Nitrogen (N₂)', 'Argon (Ar)', 'Hydrogen (H₂)'],
      correctIndex: 2,
      explanation: 'Argon (Ar) belongs to Group 18, the noble gases.',
    },
  },

  // জীববিজ্ঞান (Biology)
  {
    subjects: ['জীববিজ্ঞান (Biology)', 'সাধারণ বিজ্ঞান (General Science)'],
    bn: {
      question: 'কোষের ‘পাওয়ার হাউস’ বা শক্তিঘর কাকে বলা হয়?',
      options: ['রাইবোজোম', 'মাইটোকন্ড্রিয়া', 'নিউক্লিয়াস', 'গলজি বস্তু'],
      correctIndex: 1,
      explanation: 'মাইটোকন্ড্রিয়াতে শ্বসনের মাধ্যমে শক্তি (ATP) উৎপন্ন হয়।',
    },
    en: {
      question: 'Which organelle is known as the powerhouse of the cell?',
      options: ['Ribosome', 'Mitochondria', 'Nucleus', 'Golgi body'],
      correctIndex: 1,
      explanation: 'Mitochondria generate ATP energy through cellular respiration.',
    },
  },
  {
    subjects: ['জীববিজ্ঞান (Biology)'],
    bn: {
      question: 'মানবদেহের স্বাভাবিক কোষে ক্রোমোজোম সংখ্যা কতটি?',
      options: ['২৩টি', '৪৪টি', '৪৬টি', '৪৮টি'],
      correctIndex: 2,
      explanation: 'মানবদেহের দেহকোষে ২৩ জোড়া বা মোট ৪৬টি ক্রোমোজোম থাকে।',
    },
    en: {
      question: 'How many chromosomes are in a normal human somatic cell?',
      options: ['23', '44', '46', '48'],
      correctIndex: 2,
      explanation: 'Humans have 23 pairs, making 46 chromosomes in total.',
    },
  },
  {
    subjects: ['জীববিজ্ঞান (Biology)'],
    bn: {
      question: 'উদ্ভিদ কোন প্রক্রিয়ায় সূর্যালোকের সাহায্যে খাদ্য তৈরি করে?',
      options: ['শ্বসন', 'সালোকসংশ্লেষণ', 'প্রস্বেদন', 'অভিস্রবণ'],
      correctIndex: 1,
      explanation: 'ক্লোরোফিল ও সূর্যালোকের উপস্থিতিতে সালোকসংশ্লেষণ প্রক্রিয়ায় খাদ্য তৈরি হয়।',
    },
    en: {
      question: 'By which process do green plants prepare food using sunlight?',
      options: ['Respiration', 'Photosynthesis', 'Transpiration', 'Osmosis'],
      correctIndex: 1,
      explanation: 'Plants synthesize glucose via photosynthesis using chlorophyll and sunlight.',
    },
  },
  {
    subjects: ['জীববিজ্ঞান (Biology)', 'সাধারণ বিজ্ঞান (General Science)'],
    bn: {
      question: 'মানুষের রক্তে অক্সিজেন পরিবহন করে কোনটি?',
      options: ['শ্বেত রক্তকণিকা', 'অণুচক্রিকা', 'হিমোগ্লোবিন (লোহিত রক্তকণিকা)', 'রক্তরস'],
      correctIndex: 2,
      explanation: 'লোহিত রক্তকণিকার হিমোগ্লোবিন অক্সিজেন পরিবহন করে।',
    },
    en: {
      question: 'Which component carries oxygen in human blood?',
      options: ['White blood cells', 'Platelets', 'Hemoglobin (RBC)', 'Plasma'],
      correctIndex: 2,
      explanation: 'Hemoglobin inside red blood cells binds and transports oxygen.',
    },
  },

  // তথ্য ও যোগাযোগ প্রযুক্তি (ICT)
  {
    subjects: ['তথ্য ও যোগাযোগ প্রযুক্তি (ICT)'],
    bn: {
      question: 'HTML এর পূর্ণরূপ কী?',
      options: [
        'Hyper Text Markup Language',
        'High Tech Modern Language',
        'Hyperlink Transfer Machine Language',
        'Home Tool Markup Language',
      ],
      correctIndex: 0,
      explanation: 'ওয়েব পেজের কাঠামো তৈরি করতে Hyper Text Markup Language (HTML) ব্যবহৃত হয়।',
    },
    en: {
      question: 'What does HTML stand for?',
      options: [
        'Hyper Text Markup Language',
        'High Tech Modern Language',
        'Hyperlink Transfer Machine Language',
        'Home Tool Markup Language',
      ],
      correctIndex: 0,
      explanation: 'HTML stands for Hyper Text Markup Language.',
    },
  },
  {
    subjects: ['তথ্য ও যোগাযোগ প্রযুক্তি (ICT)'],
    bn: {
      question: 'কম্পিউটারের ‘মস্তিষ্ক’ (Brain) কাকে বলা হয়?',
      options: ['RAM', 'Hard Disk', 'CPU', 'Monitor'],
      correctIndex: 2,
      explanation: 'Central Processing Unit (CPU) কম্পিউটারের সব নির্দেশ প্রক্রিয়া করে।',
    },
    en: {
      question: 'Which part is called the brain of the computer?',
      options: ['RAM', 'Hard Disk', 'CPU', 'Monitor'],
      correctIndex: 2,
      explanation: 'The Central Processing Unit (CPU) executes all instructions.',
    },
  },
  {
    subjects: ['তথ্য ও যোগাযোগ প্রযুক্তি (ICT)'],
    bn: {
      question: '১ বাইট (Byte) সমান কত বিট (Bit)?',
      options: ['৪ বিট', '৮ বিট', '১৬ বিট', '৩২ বিট'],
      correctIndex: 1,
      explanation: '১ বাইট = ৮ বিট।',
    },
    en: {
      question: '1 Byte equals how many Bits?',
      options: ['4 Bits', '8 Bits', '16 Bits', '32 Bits'],
      correctIndex: 1,
      explanation: '1 Byte consists of exactly 8 Bits.',
    },
  },
  {
    subjects: ['তথ্য ও যোগাযোগ প্রযুক্তি (ICT)'],
    bn: {
      question: 'নিচের কোনটি অস্থায়ী (Volatile) মেমোরি?',
      options: ['ROM', 'SSD', 'RAM', 'DVD'],
      correctIndex: 2,
      explanation: 'বিদ্যুৎ চলে গেলে RAM-এর ডেটা মুছে যায়, তাই এটি অস্থায়ী মেমোরি।',
    },
    en: {
      question: 'Which of the following is volatile memory?',
      options: ['ROM', 'SSD', 'RAM', 'DVD'],
      correctIndex: 2,
      explanation: 'RAM loses stored data when power is turned off.',
    },
  },

  // বাংলা ১ম ও ২য় পত্র
  {
    subjects: ['বাংলা ১ম পত্র (Bangla 1st)'],
    bn: {
      question: '‘বিদ্রোহী’ কবিতাটি কে রচনা করেছেন?',
      options: ['রবীন্দ্রনাথ ঠাকুর', 'কাজী নজরুল ইসলাম', 'জসীমউদ্দীন', 'মাইকেল মধুসূদন দত্ত'],
      correctIndex: 1,
      explanation: 'জাতীয় কবি কাজী নজরুল ইসলামের বিখ্যাত কবিতা ‘বিদ্রোহী’।',
    },
    en: {
      question: 'Who wrote the famous Bengali poem “Bidrohi”?',
      options: ['Rabindranath Tagore', 'Kazi Nazrul Islam', 'Jasimuddin', 'Michael Madhusudan Dutt'],
      correctIndex: 1,
      explanation: '“Bidrohi” was written by Bangladesh’s national poet Kazi Nazrul Islam.',
    },
  },
  {
    subjects: ['বাংলা ১ম পত্র (Bangla 1st)', 'বাংলা ২য় পত্র (Bangla 2nd)'],
    bn: {
      question: 'বাংলা ভাষায় মোট স্বরবর্ণ কয়টি?',
      options: ['৯টি', '১০টি', '১১টি', '১২টি'],
      correctIndex: 2,
      explanation: 'বাংলা বর্ণমালায় মোট ১১টি স্বরবর্ণ এবং ৩৯টি ব্যঞ্জনবর্ণ আছে।',
    },
    en: {
      question: 'How many vowels (স্বরবর্ণ) are in the Bengali alphabet?',
      options: ['9', '10', '11', '12'],
      correctIndex: 2,
      explanation: 'There are 11 vowels and 39 consonants in the Bengali alphabet.',
    },
  },
  {
    subjects: ['বাংলা ২য় পত্র (Bangla 2nd)'],
    bn: {
      question: '‘বিদ্যালয়’ শব্দটির সঠিক সন্ধি-বিচ্ছেদ কোনটি?',
      options: ['বিদ্য + আলয়', 'বিদ্যা + আলয়', 'বিদ + আলয়', 'বিদ্যা + লয়'],
      correctIndex: 1,
      explanation: 'স্বরসন্ধির নিয়মে আ + আ = আ → বিদ্যা + আলয় = বিদ্যালয়।',
    },
    en: {
      question: 'Which is the correct Sandhi separation of “বিদ্যালয়”?',
      options: ['বিদ্য + আলয়', 'বিদ্যা + আলয়', 'বিদ + আলয়', 'বিদ্যা + লয়'],
      correctIndex: 1,
      explanation: 'By vowel sandhi rule (আ + আ = আ): বিদ্যা + আলয় = বিদ্যালয়.',
    },
  },
  {
    subjects: ['বাংলা ২য় পত্র (Bangla 2nd)'],
    bn: {
      question: '‘সিংহাসন’ কোন সমাসের উদাহরণ?',
      options: ['দ্বন্দ্ব', 'মধ্যপদলোপী কর্মধারয়', 'বহুব্রীহি', 'অব্যয়ীভাব'],
      correctIndex: 1,
      explanation: '‘সিংহ চিহ্নিত আসন’ — মধ্যপদ ‘চিহ্নিত’ লোপ পাওয়ায় এটি মধ্যপদলোপী কর্মধারয় সমাস।',
    },
    en: {
      question: 'What type of Samas is the word “সিংহাসন”?',
      options: ['Dvandva', 'Madhyapadalopi Karmadharaya', 'Bahuvrihi', 'Avyayibhava'],
      correctIndex: 1,
      explanation: '“সিংহ চিহ্নিত আসন” drops the middle word “চিহ্নিত”, making it Madhyapadalopi Karmadharaya.',
    },
  },

  // ইংরেজি ১ম ও ২য় পত্র
  {
    subjects: ['ইংরেজি ২য় পত্র (English 2nd)', 'ইংরেজি ১ম পত্র (English 1st)'],
    bn: {
      question: 'সঠিক বাক্যটি বেছে নাও: He ___ to school every day.',
      options: ['go', 'goes', 'going', 'gone'],
      correctIndex: 1,
      explanation: 'Subject third person singular (He) এবং অভ্যাসগত কাজ হলে verb-এর সাথে s/es যোগ হয় → goes।',
    },
    en: {
      question: 'Choose the correct verb: He ___ to school every day.',
      options: ['go', 'goes', 'going', 'gone'],
      correctIndex: 1,
      explanation: 'Third-person singular subjects in simple present tense take -s/-es (goes).',
    },
  },
  {
    subjects: ['ইংরেজি ২য় পত্র (English 2nd)'],
    bn: {
      question: 'সঠিক Tag Question কোনটি? Let’s play cricket, ___?',
      options: ['do we', 'shall we', 'will we', 'are we'],
      correctIndex: 1,
      explanation: 'বাক্যটি Let’s / Let us দিয়ে শুরু হলে Tag Question হয় “shall we?”।',
    },
    en: {
      question: 'Complete the tag question: Let’s play cricket, ___?',
      options: ['do we', 'shall we', 'will we', 'are we'],
      correctIndex: 1,
      explanation: 'Sentences starting with “Let’s” always take the tag “shall we?”.',
    },
  },
  {
    subjects: ['ইংরেজি ২য় পত্র (English 2nd)'],
    bn: {
      question: '“I wish I ___ a bird.” — শূন্যস্থানে কী বসবে?',
      options: ['am', 'was', 'were', 'be'],
      correctIndex: 2,
      explanation: 'অবাস্তব ইচ্ছা প্রকাশ করতে I wish এর পর সবসময় “were” বসে।',
    },
    en: {
      question: 'Fill in the blank: I wish I ___ a bird.',
      options: ['am', 'was', 'were', 'be'],
      correctIndex: 2,
      explanation: 'Unreal wishes use the subjunctive form “were”.',
    },
  },
  {
    subjects: ['ইংরেজি ১ম পত্র (English 1st)'],
    bn: {
      question: '“A friend in need is a friend indeed” প্রবাদটির অর্থ কী?',
      options: ['অসময়ের বন্ধুই প্রকৃত বন্ধু', 'বন্ধুত্ব চিরস্থায়ী', 'সবাই বন্ধু নয়', 'ভালো বন্ধু দুর্লভ'],
      correctIndex: 0,
      explanation: 'বিপদের সময় যে বন্ধু পাশে থাকে, সেই প্রকৃত বন্ধু।',
    },
    en: {
      question: 'What does “A friend in need is a friend indeed” mean?',
      options: [
        'A friend who helps during hard times is a true friend',
        'Friendship lasts forever',
        'Everyone is a friend',
        'Friends are hard to find',
      ],
      correctIndex: 0,
      explanation: 'True friendship is proven when you need help.',
    },
  },

  // বাংলাদেশ ও বিশ্বপরিচয়, ইতিহাস, ভূগোল, পৌরনীতি, অর্থনীতি
  {
    subjects: ['বাংলাদেশ ও বিশ্বপরিচয় (BGS)', 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা', 'পৌরনীতি ও নাগরিকতা (Civics)'],
    bn: {
      question: 'বাংলাদেশের মহান স্বাধীনতা দিবস কবে?',
      options: ['২১ ফেব্রুয়ারি', '২৬ মার্চ', '১৬ ডিসেম্বর', '১৭ এপ্রিল'],
      correctIndex: 1,
      explanation: '১৯৭১ সালের ২৬ মার্চ বাংলাদেশের স্বাধীনতা ঘোষণা করা হয়।',
    },
    en: {
      question: 'When is Independence Day observed in Bangladesh?',
      options: ['21 February', '26 March', '16 December', '17 April'],
      correctIndex: 1,
      explanation: 'Bangladesh celebrates Independence Day on 26 March (1971).',
    },
  },
  {
    subjects: ['বাংলাদেশ ও বিশ্বপরিচয় (BGS)', 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা'],
    bn: {
      question: 'বাংলাদেশের প্রথম অস্থায়ী সরকার (মুজিবনগর সরকার) কবে শপথ গ্রহণ করে?',
      options: ['২৬ মার্চ ১৯৭১', '১০ এপ্রিল ১৯৭১', '১৭ এপ্রিল ১৯৭১', '১৬ ডিসেম্বর ১৯৭১'],
      correctIndex: 2,
      explanation: '১৭ এপ্রিল ১৯৭১ সালে মেহেরপুরের বৈদ্যনাথতলায় (মুজিবনগর) শপথ গ্রহণ অনুষ্ঠিত হয়।',
    },
    en: {
      question: 'When did the Mujibnagar Government take its oath?',
      options: ['26 March 1971', '10 April 1971', '17 April 1971', '16 December 1971'],
      correctIndex: 2,
      explanation: 'The provisional government took oath on 17 April 1971 at Mujibnagar.',
    },
  },
  {
    subjects: ['ভূগোল ও পরিবেশ (Geography)', 'বাংলাদেশ ও বিশ্বপরিচয় (BGS)'],
    bn: {
      question: 'বাংলাদেশের দীর্ঘতম নদী কোনটি?',
      options: ['পদ্মা', 'মেঘনা', 'যমুনা', 'সুরমা'],
      correctIndex: 1,
      explanation: 'মেঘনা (সুরমা-মেঘনা ব্যবস্থা) বাংলাদেশের সবচেয়ে দীর্ঘ ও প্রশস্ততম নদী।',
    },
    en: {
      question: 'Which is the longest/widest river system in Bangladesh?',
      options: ['Padma', 'Meghna', 'Jamuna', 'Surma'],
      correctIndex: 1,
      explanation: 'The Surma–Meghna river system is the longest and widest in Bangladesh.',
    },
  },
  {
    subjects: ['অর্থনীতি (Economics)', 'ফিন্যান্স ও ব্যাংকিং (Finance)'],
    bn: {
      question: 'চাহিদা বিধির মূল কথা কী (অন্যান্য অবস্থা স্থির থাকলে)?',
      options: [
        'দাম বাড়লে চাহিদা বাড়ে',
        'দাম বাড়লে চাহিদা কমে',
        'দাম ও চাহিদা সম্পর্কহীন',
        'দাম কমলে চাহিদা কমে',
      ],
      correctIndex: 1,
      explanation: 'দাম ও চাহিদার মধ্যে বিপরীত সম্পর্ক বিদ্যমান—দাম বাড়লে চাহিদা কমে।',
    },
    en: {
      question: 'What does the Law of Demand state (ceteris paribus)?',
      options: [
        'Higher price increases demand',
        'Higher price decreases quantity demanded',
        'Price and demand are unrelated',
        'Lower price decreases demand',
      ],
      correctIndex: 1,
      explanation: 'Price and quantity demanded move inversely when other factors stay constant.',
    },
  },

  // হিসাববিজ্ঞান, ফিন্যান্স ও ব্যাংকিং, ব্যবসায় উদ্যোগ
  {
    subjects: ['হিসাববিজ্ঞান (Accounting)'],
    bn: {
      question: 'মৌলিক হিসাব সমীকরণ কোনটি?',
      options: ['A = L - E', 'A = L + E', 'L = A + E', 'E = A + L'],
      correctIndex: 1,
      explanation: 'সম্পদ (Assets) = দায় (Liabilities) + মালিকানা স্বত্ব (Owner’s Equity)।',
    },
    en: {
      question: 'Which is the basic accounting equation?',
      options: ['A = L - E', 'A = L + E', 'L = A + E', 'E = A + L'],
      correctIndex: 1,
      explanation: 'Assets = Liabilities + Owner’s Equity.',
    },
  },
  {
    subjects: ['ফিন্যান্স ও ব্যাংকিং (Finance)', 'ব্যবসায় উদ্যোগ (Business)'],
    bn: {
      question: 'বাংলাদেশের কেন্দ্রীয় ব্যাংকের নাম কী?',
      options: ['সোনালী ব্যাংক', 'বাংলাদেশ ব্যাংক', 'জনতা ব্যাংক', 'কৃষি ব্যাংক'],
      correctIndex: 1,
      explanation: 'বাংলাদেশ ব্যাংক দেশের মুদ্রানীতি ও ব্যাংকিং খাতের কেন্দ্রীয় নিয়ন্ত্রক সংস্থা।',
    },
    en: {
      question: 'What is the name of the central bank of Bangladesh?',
      options: ['Sonali Bank', 'Bangladesh Bank', 'Janata Bank', 'Krishi Bank'],
      correctIndex: 1,
      explanation: 'Bangladesh Bank is the central bank regulating monetary policy.',
    },
  },

  // কৃষি শিক্ষা ও ধর্ম
  {
    subjects: ['কৃষি শিক্ষা (Agriculture)'],
    bn: {
      question: 'মাটির pH মান কত হলে সাধারণত ফসল উৎপাদনের জন্য সবচেয়ে উপযোগী?',
      options: ['3.0 – 4.0', '6.0 – 7.0', '8.5 – 9.5', '10.0 – 11.0'],
      correctIndex: 1,
      explanation: 'অধিকাংশ ফসলের জন্য সামান্য অম্লীয় বা নিরপেক্ষ মাটি (pH 6.0–7.0) উত্তম।',
    },
    en: {
      question: 'Which soil pH range is generally ideal for most crops?',
      options: ['3.0 – 4.0', '6.0 – 7.0', '8.5 – 9.5', '10.0 – 11.0'],
      correctIndex: 1,
      explanation: 'Slightly acidic to neutral soil (pH 6.0–7.0) supports optimal nutrient uptake.',
    },
  },
  {
    subjects: ['ইসলাম ও নৈতিক শিক্ষা'],
    bn: {
      question: 'ইসলামের মূল ভিত্তি বা স্তম্ভ কয়টি?',
      options: ['৩টি', '৪টি', '৫টি', '৬টি'],
      correctIndex: 2,
      explanation: 'ইসলামের মূল স্তম্ভ ৫টি—কালিমা, সালাত, সাওম, যাকাত ও হজ।',
    },
    en: {
      question: 'How many pillars (fundamental foundations) are in Islam?',
      options: ['3', '4', '5', '6'],
      correctIndex: 2,
      explanation: 'There are 5 pillars: Shahadah, Salah, Zakah, Sawm, and Hajj.',
    },
  },
];

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function shuffleOptions(q: QuizQuestion): QuizQuestion {
  const tagged = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
  const mixed = shuffle(tagged);
  return {
    question: q.question,
    options: mixed.map((x) => x.text),
    correctIndex: mixed.findIndex((x) => x.isCorrect),
    explanation: q.explanation,
  };
}

export function getOfflineQuizQuestions(
  subject: string,
  _topic: string,
  language: 'Bangla' | 'English',
  count: number
): QuizQuestion[] {
  const targetCount = Math.min(Math.max(Math.round(Number(count) || 10), 1), 30);
  const matching = shuffle(QUIZ_BANK.filter((item) => item.subjects.includes(subject)));
  const others = shuffle(QUIZ_BANK.filter((item) => !item.subjects.includes(subject)));

  // Prioritize subject-specific questions first, then top up with mixed SSC questions if needed
  const selected = [...matching, ...others].slice(0, targetCount);
  return selected.map((entry) => shuffleOptions(language === 'English' ? entry.en : entry.bn));
}
