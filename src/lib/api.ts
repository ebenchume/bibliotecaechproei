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
  needsReload?: boolean;
  constructor(message: string, status: number, needsReload = false) {
    super(message);
    this.status = status;
    this.needsReload = needsReload;
  }
}

const SESSION_EXPIRED_MESSAGE =
  'A sessão de acesso expirou ou os cookies do navegador estão bloqueados. Recarregue a página e tente novamente.';

function isProxyAuthRedirect(res: Response): boolean {
  if (res.type === 'opaqueredirect') return true;
  if (res.redirected && res.url) {
    return (
      res.url.includes('__cookie_check.html') ||
      res.url.includes('applet-auth-bridge')
    );
  }
  return false;
}

function describeNonJsonHttpError(status: number, url: string): string {
  const path = url.split('?')[0] || url;
  if (status === 405) {
    return `O endereço recusou o pedido (HTTP 405 em ${path}). Recarregue a página (ou abra a aplicação num separador próprio) e verifique se o servidor está activo.`;
  }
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
  const requestInit: RequestInit = {
    credentials: 'include',
    redirect: 'manual',
    ...options,
  };
  try {
    const res = await fetch(url, requestInit);
    if (isProxyAuthRedirect(res)) {
      throw new ApiError(SESSION_EXPIRED_MESSAGE, 401, true);
    }
    if (method === 'GET' && (res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 700));
      const retryRes = await fetch(url, requestInit);
      if (isProxyAuthRedirect(retryRes)) {
        throw new ApiError(SESSION_EXPIRED_MESSAGE, 401, true);
      }
      return retryRes;
    }
    return res;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      'Sem ligação ao servidor. Verifique a internet e tente novamente.',
      0,
    );
  }
}

async function describeHtmlResponse(res: Response): Promise<string> {
  let title = '';
  try {
    const text = await res.text();
    const match = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (match && match[1]) {
      title = match[1].replace(/\s+/g, ' ').trim().slice(0, 60);
    }
  } catch {
    // ignore body read errors
  }
  const serverHeader = res.headers.get('server') || '';
  const contentType = (res.headers.get('content-type') || '').split(';')[0] || '';
  const parts = [
    typeof window !== 'undefined' ? `host: ${window.location.host}` : '',
    `http: ${res.status}`,
    contentType ? `tipo: ${contentType}` : '',
    serverHeader ? `srv: ${serverHeader}` : '',
    title ? `página: "${title}"` : '',
  ].filter(Boolean);
  return parts.length > 0 ? ` [${parts.join(', ')}]` : '';
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const method = (options.method || 'GET').toUpperCase();

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (currentToken) {
    headers.set('Authorization', `Bearer ${currentToken}`);
  }

  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetchWithRetry(url, { ...options, headers });

  // Retry once on unexpected HTML for idempotent GET requests (e.g. during server warmup)
  if (
    method === 'GET' &&
    res.ok &&
    !(res.headers.get('content-type') || '').includes('application/json')
  ) {
    await new Promise((r) => setTimeout(r, 600));
    res = await fetchWithRetry(url, { ...options, headers });
  }

  if (!res.ok) {
    let message = '';
    const contentType = res.headers.get('content-type') || '';
    try {
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data && typeof data.error === 'string' && data.error.trim()) {
          message = data.error;
        }
      }
    } catch {
      // Ignore JSON parse errors on non-JSON responses
    }
    if (!message && res.status === 405) {
      const serverHeader = res.headers.get('server') || '';
      const allowHeader = res.headers.get('allow') || '';
      const details = [
        typeof window !== 'undefined' ? `host: ${window.location.host}` : '',
        contentType ? `tipo: ${contentType.split(';')[0]}` : '',
        serverHeader ? `srv: ${serverHeader}` : '',
        allowHeader ? `allow: ${allowHeader}` : '',
      ]
        .filter(Boolean)
        .join(', ');
      const baseMsg = describeNonJsonHttpError(res.status, url);
      throw new ApiError(details ? `${baseMsg} [${details}]` : baseMsg, res.status, true);
    }
    throw new ApiError(
      message || describeNonJsonHttpError(res.status, url),
      res.status,
      res.status === 405,
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const diag = await describeHtmlResponse(res);
    throw new ApiError(
      `O servidor devolveu uma página HTML em vez de dados JSON (em ${url.split('?')[0]}). Recarregue a página e tente novamente.${diag}`,
      res.status || 502,
      true,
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
    throw new ApiError(
      message || describeNonJsonHttpError(res.status, url),
      res.status,
      res.status === 405,
    );
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new ApiError(
      'O servidor devolveu uma página HTML em vez do ficheiro PDF. Recarregue a página e tente novamente.',
      502,
      true,
    );
  }
  return res.blob();
}
