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

function describeNonJsonHttpError(status: number, url: string): string {
  const path = url.split('?')[0] || url;
  if (status === 413) {
    return 'O ficheiro ou pedido é demasiado grande para o servidor (máx. recomendado: 3 a 10 MB para PDFs).';
  }
  if (status === 404) {
    return `Serviço da biblioteca não encontrado (HTTP 404 em ${path}). Recarregue a página ou actualize a publicação.`;
  }
  if (status === 401 || status === 403) {
    return `Sem autorização para concluir o pedido (HTTP ${status}). Inicie sessão novamente.`;
  }
  if (status === 502 || status === 503 || status === 504) {
    return `O servidor ainda está a iniciar ou temporariamente indisponível (HTTP ${status}). Aguarde alguns segundos e tente novamente.`;
  }
  return `Ocorreu um erro ao comunicar com o servidor (HTTP ${status} em ${path}).`;
}

async function fetchWithRetry(url: string, options: RequestInit): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase();
  try {
    const res = await fetch(url, options);
    if (method === 'GET' && (res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 700));
      return await fetch(url, options);
    }
    return res;
  } catch {
    throw new ApiError(
      'Sem ligação ao servidor. Verifique a internet e tente novamente.',
      0,
    );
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

  const res = await fetchWithRetry(url, { ...options, headers });

  if (!res.ok) {
    let message = '';
    try {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data && typeof data.error === 'string' && data.error.trim()) {
          message = data.error;
        }
      }
    } catch {
      // Ignore JSON parse errors on non-JSON responses
    }
    throw new ApiError(message || describeNonJsonHttpError(res.status, url), res.status);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      `O servidor devolveu uma página HTML em vez de dados JSON (em ${url.split('?')[0]}). Recarregue a página e tente novamente.`,
      res.status || 502,
    );
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(
      'Não foi possível ler a resposta do servidor. Tente novamente.',
      res.status || 502,
    );
  }
}

export async function fetchAuthorizedBlob(url: string): Promise<Blob> {
  const headers = new Headers();
  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }
  const res = await fetchWithRetry(url, { headers });
  if (!res.ok) {
    let message = '';
    try {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data && typeof data.error === 'string' && data.error.trim()) {
          message = data.error;
        }
      }
    } catch {
      // ignore
    }
    throw new ApiError(message || describeNonJsonHttpError(res.status, url), res.status);
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new ApiError(
      'O servidor devolveu uma página HTML em vez do ficheiro PDF. Recarregue a página e tente novamente.',
      502,
    );
  }
  return res.blob();
}
