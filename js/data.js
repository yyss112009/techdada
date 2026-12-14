/**
 * Tech Dada - Data Repository & Storage Manager (English Edition)
 * Includes Standards, Mediums, Notes, Problems, and Notifications
 */

const CLOUD_CONFIG = {
  // Paste your Firebase Realtime Database URL below (example: "https://your-project-default-rtdb.firebaseio.com")
  // so every device automatically syncs student problems, targeted replies, notifications, and PDF notes.
  firebaseDbUrl: "https://techdada1-default-rtdb.asia-southeast1.firebasedatabase.app",
  adminEmail: "yogeshchitte1109@gmail.com",
  publicSiteUrl: "https://yyss112009.github.io/techdada/"
};

const DEFAULT_STANDARDS = [
  {
    id: "std-8",
    name: "8th Standard",
    badge: "Foundation Level",
    color: "from-blue-600 to-cyan-500",
    icon: "backpack",
    desc: "Comprehensive study notes for General Science, Mathematics, English, and Social Sciences with chapter-wise solved exercises.",
    totalNotes: 0
  },
  {
    id: "std-9",
    name: "9th Standard",
    badge: "Pre-Board Prep",
    color: "from-emerald-600 to-teal-500",
    icon: "book-open",
    desc: "In-depth notes on Science & Technology, Algebra, Geometry, and Languages designed for strong conceptual clarity.",
    totalNotes: 0
  },
  {
    id: "std-10",
    name: "10th Standard",
    badge: "SSC Board Special",
    color: "from-purple-600 to-pink-500",
    icon: "graduation-cap",
    desc: "Board Exam Master Pack: Formula sheets, previous years' question banks, topper handwritten notes, and high-weightage topics.",
    totalNotes: 0
  }
];

const MEDIUMS = [
  {
    id: "marathi",
    name: "Marathi Medium",
    subtitle: "Complete State Board curriculum explained simply in Marathi",
    tagline: "Marathi medium textbooks, question papers & notes",
    icon: "book-marked",
    color: "from-amber-500 to-orange-600"
  },
  {
    id: "semi-english",
    name: "Semi-English Medium",
    subtitle: "Maths & Science in English, Social Sciences in Marathi",
    tagline: "Semi-English medium syllabus & handwritten guides",
    icon: "globe",
    color: "from-indigo-500 to-blue-600"
  }
];

const INITIAL_NOTES = [];

const INITIAL_PROBLEMS = [];

const INITIAL_NOTIFICATIONS = [];

/**
 * Storage Helper using LocalStorage with fallback
 */
class AppStorage {
  static get(key, defaultValue) {
    try {
      const data = localStorage.getItem(`techdada_en_${key}`);
      return data ? JSON.parse(data) : defaultValue;
    } catch (e) {
      console.warn("LocalStorage read error, using default", e);
      return defaultValue;
    }
  }

  static set(key, value) {
    try {
      localStorage.setItem(`techdada_en_${key}`, JSON.stringify(value));
    } catch (e) {
      console.warn("LocalStorage write error", e);
    }
  }

  static init() {
    if (!localStorage.getItem("techdada_en_standards")) {
      this.set("standards", DEFAULT_STANDARDS);
    }
    if (!localStorage.getItem("techdada_en_notes")) {
      this.set("notes", INITIAL_NOTES);
    }
    if (!localStorage.getItem("techdada_en_problems")) {
      this.set("problems", INITIAL_PROBLEMS);
    }
    if (!localStorage.getItem("techdada_en_notifications")) {
      this.set("notifications", INITIAL_NOTIFICATIONS);
    }
  }

  static reset() {
    this.set("standards", DEFAULT_STANDARDS);
    this.set("notes", INITIAL_NOTES);
    this.set("problems", INITIAL_PROBLEMS);
    this.set("notifications", INITIAL_NOTIFICATIONS);
  }
}

// Global container
window.TechDadaData = {
  CLOUD_CONFIG,
  DEFAULT_STANDARDS,
  MEDIUMS,
  INITIAL_NOTES,
  INITIAL_PROBLEMS,
  INITIAL_NOTIFICATIONS,
  AppStorage
};
