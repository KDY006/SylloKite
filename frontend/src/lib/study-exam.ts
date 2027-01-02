import type { ExamAnswerValue, QuestionType } from "@/lib/types";

export interface UnifiedFlashcard {
  q: string;
  a: string;
  sourceLabel: string;
  jump: () => void;
}

export interface UnifiedStudyQuestion {
  type: QuestionType;
  question: string;
  options?: string[];
  answer_idx?: number;
  answer_indices?: number[];
  sample_answer?: string;
  accepted_answers?: string[];
  explanation: string;
  sourceLabel: string;
  jump: () => void;
}

export function normalizeShortAnswer(text: string): string {
  return String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripDiacritics(text: string): string {
  return text
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function gradeShortAnswer(
  submitted: string,
  acceptedAnswers?: string[],
  sampleAnswer = "",
): boolean {
  const normUser = normalizeShortAnswer(submitted);
  if (!normUser) return false;
  const foldUser = stripDiacritics(normUser);

  const candidates = [
    ...(acceptedAnswers ?? []).filter((a) => typeof a === "string" && a.trim().length > 0),
    ...(sampleAnswer.trim() ? [sampleAnswer.trim()] : []),
  ];

  for (const candidate of candidates) {
    const normCand = normalizeShortAnswer(candidate);
    if (!normCand) continue;
    if (normUser === normCand) return true;
    if (foldUser.length >= 2 && foldUser === stripDiacritics(normCand)) return true;
  }
  return false;
}

export function gradeStudyQuestion(
  q: UnifiedStudyQuestion,
  answer: ExamAnswerValue | undefined,
): boolean {
  const qType: QuestionType = q.type ?? "single";
  if (qType === "multiple") {
    if (!Array.isArray(answer)) return false;
    const expected = [...new Set(q.answer_indices ?? [])].sort((a, b) => a - b);
    const actual = [...new Set(answer)].sort((a, b) => a - b);
    return (
      expected.length > 0 &&
      expected.length === actual.length &&
      expected.every((val, idx) => val === actual[idx])
    );
  }
  if (qType === "short") {
    if (typeof answer !== "string") return false;
    return gradeShortAnswer(answer, q.accepted_answers, q.sample_answer ?? "");
  }
  return typeof answer === "number" && answer === (q.answer_idx ?? -1);
}

export function isQuestionAnswered(
  q: UnifiedStudyQuestion,
  answer: ExamAnswerValue | undefined,
): boolean {
  const qType: QuestionType = q.type ?? "single";
  if (qType === "multiple") {
    return Array.isArray(answer) && answer.length > 0;
  }
  if (qType === "short") {
    return typeof answer === "string" && answer.trim().length > 0;
  }
  return typeof answer === "number";
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Mode B: Auto-build 4-choice MCQ exam directly from existing flashcards (0 AI calls).
 * Uses each card's `q` as question, `a` as correct option, and 3 random other cards' `a` as distractors.
 */
export function buildFlashcardExamQuestions(
  cards: UnifiedFlashcard[],
): UnifiedStudyQuestion[] {
  if (cards.length < 4) return [];

  const shuffledOrder = shuffleArray(cards.map((_, idx) => idx));
  return shuffledOrder.map((cardIndex) => {
    const card = cards[cardIndex];
    const correctAnswer = card.a.trim();
    const otherAnswers = shuffleArray(
      cards
        .filter((_, idx) => idx !== cardIndex)
        .map((c) => c.a.trim())
        .filter((txt) => txt && txt.toLowerCase() !== correctAnswer.toLowerCase()),
    );

    const uniqueDistractors: string[] = [];
    for (const candidate of otherAnswers) {
      if (!uniqueDistractors.some((d) => d.toLowerCase() === candidate.toLowerCase())) {
        uniqueDistractors.push(candidate);
        if (uniqueDistractors.length === 3) break;
      }
    }
    // Fallback padding if deck had duplicate backs
    const allOthers = cards.filter((_, idx) => idx !== cardIndex).map((c) => c.a.trim());
    for (const fallbackOpt of allOthers) {
      if (uniqueDistractors.length >= 3) break;
      if (fallbackOpt) uniqueDistractors.push(fallbackOpt);
    }

    const tagged = shuffleArray([
      { text: correctAnswer, isCorrect: true },
      ...uniqueDistractors.slice(0, 3).map((text) => ({ text, isCorrect: false })),
    ]);

    const answerIdx = tagged.findIndex((item) => item.isCorrect);
    return {
      type: "single" as const,
      question: card.q,
      options: tagged.map((item) => item.text),
      answer_idx: answerIdx >= 0 ? answerIdx : 0,
      explanation: correctAnswer,
      sourceLabel: card.sourceLabel,
      jump: card.jump,
    };
  });
}

export function recommendedExamMinutes(questionCount: number): 5 | 10 | 15 {
  if (questionCount <= 6) return 5;
  if (questionCount <= 12) return 10;
  return 15;
}

export function formatExamClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function shortSourceFileName(title: string, maxLen = 20): string {
  const clean = title.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}
