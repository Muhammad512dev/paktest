const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const GUEST_SESSION_KEY = 'guest_paper_session';

export interface GuestPaperAccess {
  tokenBalance: number;
  papersGeneratedToday: number;
  papersRemainingToday: number;
  dailyLimit: number;
  tokensPerPaper: number;
  tokensPerAd: number;
  rewardAdsAvailable: boolean;
}

export interface GuestQuestion {
  id: string;
  text: string;
  textUrdu?: string | null;
  type: string;
  subject: string;
  classLevel: string;
  topic: string;
  marks: number;
  options: string[];
  optionsUrdu: string[];
  imageUrl?: string | null;
  chapter?: string | null;
}

export interface GuestPaper {
  title: string;
  classLevel: string;
  subject: string;
  totalMarks: number;
  questions: GuestQuestion[];
  tokenBalance: number;
  papersRemainingToday: number;
}

export class GuestApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const request = async <T>(path: string, token?: string, init: RequestInit = {}): Promise<T> => {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GuestApiError(payload?.error || `Request failed (${response.status})`, response.status);
  }
  return payload as T;
};

export const getGuestPaperAccess = (token: string): Promise<GuestPaperAccess> =>
  request('/api/guest/paper-access', token);

export const startGuestPaperSession = async (): Promise<{ token: string; access: GuestPaperAccess }> => {
  let token = localStorage.getItem(GUEST_SESSION_KEY);
  if (token) {
    try {
      return { token, access: await getGuestPaperAccess(token) };
    } catch (error) {
      if (!(error instanceof GuestApiError) || (error.status !== 401 && error.status !== 403)) throw error;
      localStorage.removeItem(GUEST_SESSION_KEY);
    }
  }

  const session = await request<{ token: string }>('/api/guest/session', undefined, { method: 'POST' });
  token = session.token;
  localStorage.setItem(GUEST_SESSION_KEY, token);
  return { token, access: await getGuestPaperAccess(token) };
};

export const getGuestPaperOptions = (token: string): Promise<{ classes: string[]; subjects: string[] }> =>
  request('/api/guest/paper-options', token);

export const getGuestQuestions = (token: string, classLevel: string, subject: string): Promise<GuestQuestion[]> => {
  const params = new URLSearchParams({ classLevel, subject });
  return request(`/api/guest/questions?${params.toString()}`, token);
};

export const generateGuestPaper = (
  token: string,
  title: string,
  questionIds: string[]
): Promise<GuestPaper> =>
  request('/api/guest/papers', token, {
    method: 'POST',
    body: JSON.stringify({ title, questionIds })
  });
