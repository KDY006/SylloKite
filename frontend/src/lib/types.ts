export interface HighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Citation {
  id: string;
  page: number;
  quote: string;
  match_level: "exact" | "block" | "page";
  rects: HighlightRect[];
}

export interface TocEntry {
  level: number;
  title: string;
  page: number;
}

export interface DocumentMeta {
  id: string;
  title: string;
  page_count: number;
  token_estimate: number;
  toc_json: TocEntry[];
  is_scanned_like: boolean;
  is_sample: boolean;
  status: string;
  created_at: string;
}

export interface Flashcard {
  q: string;
  a: string;
  page: number;
  citation: Citation;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answer_idx: number;
  explanation: string;
  page: number;
  citation: Citation;
}

export interface StudyPack {
  id: string;
  document_id: string;
  title: string;
  start_page: number;
  end_page: number;
  summary_md: string;
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
  view_count?: number;
  created_at?: string;
  is_public?: boolean;
  is_sample?: boolean;
  share_url?: string | null;
  cached?: boolean;
}

export interface ChatResponse {
  answer: string;
  mode: "direct" | "socratic";
  citations: Citation[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: "direct" | "socratic";
  citations?: Citation[];
}

export interface Profile {
  id: string;
  display_name: string;
  email: string;
  is_demo: boolean;
  preferred_locale: "en" | "vi";
  preferred_theme: "light" | "dark";
}

export type FolderColor = "yellow" | "mint" | "pink" | "sky";

export interface Folder {
  id: string;
  name: string;
  color: FolderColor;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LibraryDocument {
  id: string;
  title: string;
  page_count: number;
  created_at: string;
  status: string;
  is_scanned_like: boolean;
  is_seed_protected: boolean;
  folder_id?: string | null;
  study_packs: { count: number }[];
}

export interface QuizAttempt {
  id: string;
  pack_id: string;
  score: number;
  total_questions: number;
  completed_at: string;
  study_packs?: { title: string } | null;
}

export interface StudyHistory {
  chat_sessions: { id: string; document_id: string; title: string; updated_at: string }[];
  quiz_attempts: QuizAttempt[];
  flashcard_summary: { mastered: number; review: number };
  flashcards_to_review: {
    pack_id: string;
    document_id: string;
    card_index: number;
    pack_title: string;
    question: string;
    owned: boolean;
  }[];
  study_packs: { id: string; document_id: string; title: string; is_public: boolean; created_at: string }[];
}

export interface CardProgress {
  card_index: number;
  status: "review" | "mastered";
  review_count: number;
}
