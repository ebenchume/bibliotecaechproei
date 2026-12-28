import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api.ts';
import { GRADES, type User } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AuthPageProps {
  onAuthenticated: (token: string, user: User) => void;
}

type AuthMode = 'login' | 'register' | 'bootstrap';

const HERO_IMAGE = '/src/assets/images/hero_library_massinga_1798465544930.jpg';

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [adminExists, setAdminExists] = useState(true);
  const [hasEnvAdminPasscode, setHasEnvAdminPasscode] = useState(false);

  // Shared form fields
  const [studentNumber, setStudentNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [grade, setGrade] = useState<string>('10.ª');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  const [heroError, setHeroError] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ adminExists: boolean; hasEnvAdminPasscode: boolean }>('/api/auth/status')
      .then((data) => {
        if (!active) return;
        setAdminExists(data.adminExists);
        setHasEnvAdminPasscode(data.hasEnvAdminPasscode);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.needsReload) {
          setError(err.message);
          setNeedsReload(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNeedsReload(false);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ studentNumber, password }),
        });
        onAuthenticated(res.token, res.user);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ studentNumber, fullName, grade, password }),
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/bootstrap-admin', {
          method: 'POST',
          body: JSON.stringify({
            studentNumber: studentNumber || 'ADMIN',
            fullName,
            password,
          }),
        });
        setAdminExists(true);
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocorreu um erro. Tente novamente.');
      setNeedsReload(err instanceof ApiError && Boolean(err.needsReload));
    } finally {
      setLoading(false);
    }
  };

  const canShowBootstrap = !adminExists && !hasEnvAdminPasscode;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <BookOpen className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              BiblioEchpro
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 lg:py-12 grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        {/* Left editorial hero */}
        <section className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div>
            <p className="text-sm font-medium text-blue-700">
              Vila de Massinga · Inhambane, Moçambique
            </p>
            <h1 className="mt-2 text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.1]">
              Biblioteca Online da Escola Secundária echpro, ei
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
              Procure manuais da 8.ª à 12.ª classe, leitura diária e apontamentos em PDF,
              leia directamente no telemóvel e guarde livros para estudar mesmo sem internet.
            </p>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-blue-900 aspect-[16/9] lg:aspect-auto lg:min-h-[300px] lg:flex-1">
            {!heroError ? (
              <img
                src={HERO_IMAGE}
                alt="Alunos a ler na biblioteca da Escola Secundária echpro, ei em Massinga"
                referrerPolicy="no-referrer"
                onError={() => setHeroError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center p-8 text-blue-100">
                <BookOpen className="h-14 w-14 opacity-70" />
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent p-5 sm:p-6 text-white">
              <p className="text-sm font-medium">
                Acesso reservado a alunos, professores e equipa da biblioteca.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-slate-200 pt-5 text-sm">
            <div>
              <p className="font-display font-bold text-slate-900">8.ª à 12.ª</p>
              <p className="text-xs text-slate-600 mt-0.5">Classes organizadas</p>
            </div>
            <div>
              <p className="font-display font-bold text-slate-900">Leitor PDF</p>
              <p className="text-xs text-slate-600 mt-0.5">Zoom e modo nocturno</p>
            </div>
            <div>
              <p className="font-display font-bold text-slate-900">Offline</p>
              <p className="text-xs text-slate-600 mt-0.5">Leve para telemóveis</p>
            </div>
          </div>
        </section>

        {/* Right authentication card */}
        <section className="lg:col-span-5 flex flex-col justify-center">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 min-h-[42px] rounded-md px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-blue-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 min-h-[42px] rounded-md px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-blue-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Criar conta
              </button>
            </div>

            <div className="mt-6">
              <h2 className="text-xl font-bold text-slate-900">
                {mode === 'login'
                  ? 'Aceder à Biblioteca'
                  : mode === 'register'
                    ? 'Registo de Aluno'
                    : 'Configuração Inicial do Bibliotecário'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {mode === 'login'
                  ? 'Use o seu número de estudante e a sua palavra-passe.'
                  : mode === 'register'
                    ? 'Guardamos apenas os dados essenciais para a leitura escolar.'
                    : 'Defina pela primeira vez a conta principal de administração da biblioteca.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 space-y-2.5"
              >
                <p>{error}</p>
                {needsReload && (
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-100/60 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Recarregar página
                  </button>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="studentNumber"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  {mode === 'bootstrap'
                    ? 'Identificador do administrador'
                    : 'Número de estudante ou utilizador'}
                </label>
                <input
                  id="studentNumber"
                  type="text"
                  required
                  value={studentNumber}
                  onChange={(e) => setStudentNumber(e.target.value)}
                  placeholder={
                    mode === 'bootstrap'
                      ? 'Ex.: ADMIN'
                      : mode === 'login'
                        ? 'Ex.: 2026001 ou ADMIN'
                        : 'Ex.: 2026001'
                  }
                  autoComplete="username"
                  className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 outline-none font-mono"
                />
              </div>

              {(mode === 'register' || mode === 'bootstrap') && (
                <div>
                  <label
                    htmlFor="fullName"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Nome completo
                  </label>
                  <input
                    id="fullName"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={
                      mode === 'bootstrap' ? 'Ex.: Maria Chissano' : 'Ex.: João Macamo'
                    }
                    autoComplete="name"
                    className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 outline-none"
                  />
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="grade"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Classe
                  </label>
                  <select
                    id="grade"
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3.5 text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 outline-none"
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g} Classe
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Palavra-passe
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'login' ? 1 : 6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'login' ? 'Digite a sua palavra-passe' : 'Mínimo 6 caracteres'
                    }
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-12 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                    aria-label={showPassword ? 'Esconder palavra-passe' : 'Mostrar palavra-passe'}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-lg bg-blue-700 px-5 py-3 text-base font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {loading
                  ? 'A processar...'
                  : mode === 'login'
                    ? 'Entrar na biblioteca'
                    : mode === 'register'
                      ? 'Criar conta de aluno'
                      : 'Guardar administrador'}
              </button>
            </form>

            {canShowBootstrap && mode !== 'bootstrap' && (
              <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
                  <div className="text-sm text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Primeira utilização da biblioteca
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed">
                      Ainda não existe uma conta de bibliotecário configurada.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('bootstrap');
                        setStudentNumber('ADMIN');
                        setError('');
                      }}
                      className="mt-2 font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      Configurar conta do administrador
                    </button>
                  </div>
                </div>
              </div>
            )}

            {mode === 'bootstrap' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className="mt-4 w-full text-center text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Voltar à entrada
              </button>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-5 text-center text-sm text-slate-600">
        Desenvolvido por echpro, ei
      </footer>
    </div>
  );
}
