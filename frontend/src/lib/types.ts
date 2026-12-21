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
  edit_token?: string;
  share_url?: string;
  cached?: boolean;
}

export interface ChatResponse {
  answer: string;
  mode: "direct" | "socratic";
  citations: Citation[];
}
