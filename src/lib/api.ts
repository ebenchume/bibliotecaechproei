// In-memory Bearer token store (never saved to localStorage/sessionStorage)
let currentToken: string | null = null;

export function setAuthToken(token: string | null): void {
  currentToken = token;
}

export function getAuthToken(): string | null {
  return currentToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);

  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }

  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });

  if (!res.ok) {
    let message = 'Ocorreu um erro ao comunicar com o servidor.';
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string') {
        message = data.error;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON responses
    }
    throw new ApiError(message, res.status);
  }

  return res.json() as Promise<T>;
}

export async function fetchAuthorizedBlob(url: string): Promise<Blob> {
  const headers = new Headers();
  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let message = 'Não foi possível obter o ficheiro PDF.';
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status);
  }
  return res.blob();
}
