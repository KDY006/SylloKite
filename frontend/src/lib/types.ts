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
  is_owner?: boolean;
  folder_id?: string | null;
}

export interface Flashcard {
  q: string;
  a: string;
  page: number;
  citation: Citation;
}

export type StudyPackTarget = "flashcards" | "questions" | "both";
export type QuestionType = "single" | "multiple" | "short";
export type ExamAnswerValue = number | number[] | string;

export interface QuizQuestion {
  type?: QuestionType;
  question: string;
  options?: string[];
  answer_idx?: number;
  answer_indices?: number[];
  sample_answer?: string;
  accepted_answers?: string[];
  explanation: string;
  page: number;
  citation: Citation;
}

export interface AiTokenUsage {
  prompt_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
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
  ai_fallback?: boolean;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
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

export interface AiTocNode {
  title: string;
  page: number;
  children?: AiTocNode[];
}

export interface MindmapNode {
  label: string;
  page?: number | null;
  document_id?: string | null;
  document_title?: string | null;
  children?: MindmapNode[];
}

export interface DocumentInsights {
  toc: AiTocNode[] | null;
  summary_md: string | null;
  mindmap: MindmapNode | null;
  updated_at: string | null;
  migrated: boolean;
}

export interface DocumentSummaryResponse {
  summary_md: string;
  scope: "document" | "page" | "range";
  page: number | null;
  start_page?: number | null;
  end_page?: number | null;
  cached: boolean;
  ai_fallback?: boolean;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export type SelectToAskAction = "explain" | "summarize" | "flashcard";

export type GroupRole = "owner" | "member";

export type NoteSwatchColor = "yellow" | "mint" | "blue" | "pink";
export type SlideNoteColor = NoteSwatchColor | "sky";

export interface NoteRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StudyGroupSummary {
  id: string;
  name: string;
  subject: string | null;
  invite_code: string;
  max_members: number;
  owner_id: string;
  role: GroupRole;
  member_count: number;
  document_count: number;
  created_at: string;
}

export interface StudyGroupMember {
  user_id: string;
  display_name: string;
  role: GroupRole;
  joined_at: string;
}

export interface StudyGroupDocument {
  document_id: string;
  title: string;
  page_count: number;
  owner_id?: string;
  shared_by: string;
  shared_by_name: string;
  shared_at: string;
  study_pack_count: number;
  share_owner_notes: boolean;
}

export interface StudyGroupFolder {
  folder_id: string;
  name: string;
  color: FolderColor;
  owner_id: string;
  shared_by: string;
  shared_by_name: string;
  shared_at: string;
  document_count: number;
  share_owner_notes: boolean;
}

export interface StudyGroupDetail {
  id: string;
  name: string;
  subject: string | null;
  invite_code: string;
  max_members: number;
  owner_id: string;
  role: GroupRole;
  created_at: string;
  members: StudyGroupMember[];
  folders?: StudyGroupFolder[];
  documents: StudyGroupDocument[];
}

export interface SlideNote {
  id: string;
  group_id: string | null;
  document_id: string;
  page_number: number;
  author_id: string;
  author_name: string;
  content: string;
  color: SlideNoteColor;
  selected_text: string | null;
  rects_json: NoteRect[] | null;
  source: "personal" | "group";
  created_at: string;
}

export interface AiQuotaStatus {
  model: string;
  fallback_model: string;
  rpd_used: number;
  rpd_limit: number;
  rpm_used: number;
  rpm_limit: number;
  is_byok: boolean;
}

export interface FolderChatCitation {
  index: number;
  document_id: string;
  document_title: string;
  page: number;
  quote: string;
}

export interface FolderChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface FolderChatResponse {
  answer: string;
  citations: FolderChatCitation[];
  used_document_ids: string[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface FolderChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: FolderChatCitation[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
}

export interface FolderStudySource {
  index: number;
  document_id: string;
  document_title: string;
}

export interface FolderSummaryResponse {
  summary_md: string;
  used_document_ids: string[];
  sources: FolderStudySource[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface FolderMindmapResponse {
  root: MindmapNode;
  used_document_ids: string[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface FolderStudyCitation {
  document_id: string;
  document_title: string;
  page: number;
  quote: string;
}

export interface FolderStudyFlashcard {
  q: string;
  a: string;
  citation: FolderStudyCitation;
}

export interface FolderStudyQuizQuestion {
  type?: QuestionType;
  question: string;
  options?: string[];
  answer_idx?: number;
  answer_indices?: number[];
  sample_answer?: string;
  accepted_answers?: string[];
  explanation: string;
  citation: FolderStudyCitation;
}

export interface FolderStudyPackResponse {
  title: string;
  summary: string;
  flashcards: FolderStudyFlashcard[];
  quizzes: FolderStudyQuizQuestion[];
  used_document_ids: string[];
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}

export interface FolderWorkspaceDetail {
  folder: Folder;
  documents: LibraryDocument[];
  is_owner: boolean;
  shared_groups: StudyGroupSummary[];
}

export interface FolderInsights {
  summary: FolderSummaryResponse | null;
  mindmap: FolderMindmapResponse | null;
  study_pack: FolderStudyPackResponse | null;
  updated_at: string | null;
  migrated: boolean;
}

export type StudyCoachActionType =
  | "review_cards"
  | "retake_quiz"
  | "focus_timer"
  | "open_workspace";

export interface StudyCoachPriority {
  title: string;
  reason: string;
  action_type: StudyCoachActionType;
  target_label: string;
}

export interface StudyCoachAdviceResponse {
  headline: string;
  summary: string;
  strengths: string[];
  priorities: StudyCoachPriority[];
  study_tip: string;
  generated_at: string;
  ai_fallback?: boolean;
  fallback_reason?: string | null;
  model_used?: string | null;
  usage?: AiTokenUsage | null;
}
