import { useState, type FormEvent } from 'react';
import { Clock, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { User } from '../types.ts';

interface ContactsPageProps {
  user: User;
}

export function ContactsPage({ user }: ContactsPageProps) {
  const [senderName, setSenderName] = useState(user.fullName);
  const [senderContact, setSenderContact] = useState('');
  const [subject, setSubject] = useState('Apoio à conta / biblioteca');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSuccess('');
    setError('');
    setSending(true);
    try {
      await apiFetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ senderName, senderContact, subject, message }),
      });
      setMessage('');
      setSenderContact('');
      setSuccess('Mensagem enviada com sucesso. O bibliotecário responderá brevemente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Contactos e Direitos de Autor
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Fale com a biblioteca da Escola Secundária echpro, ei ou reporte qualquer questão sobre uma obra.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12 items-start">
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Escola Secundária echpro, ei</h2>
            <ul className="space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-3">
                <MapPin className="h-4.5 w-4.5 text-blue-700 shrink-0 mt-0.5" />
                <span>Vila de Massinga, Província de Inhambane, Moçambique</span>
              </li>
              <li className="flex items-start gap-3">
                <Clock className="h-4.5 w-4.5 text-blue-700 shrink-0 mt-0.5" />
                <span>Segunda a sexta-feira · 07h30 às 17h00</span>
              </li>
              <li className="flex items-start gap-3">
                <Phone className="h-4.5 w-4.5 text-blue-700 shrink-0 mt-0.5" />
                <a
                  href="tel:827473434"
                  className="font-mono text-slate-800 hover:text-blue-700 hover:underline transition-colors"
                >
                  827473434
                </a>
              </li>
              <li className="flex items-start gap-3">
                <Mail className="h-4.5 w-4.5 text-blue-700 shrink-0 mt-0.5" />
                <a
                  href="mailto:ebenchume@sapo.mz"
                  className="text-slate-800 hover:text-blue-700 hover:underline transition-colors break-all"
                >
                  ebenchume@sapo.mz
                </a>
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5">
            <div className="flex items-center gap-2 text-blue-800 font-bold text-sm">
              <ShieldCheck className="h-5 w-5" />
              <h2>Compromisso de Direitos de Autor</h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">
              Esta biblioteca publica apenas obras de domínio público, de licença aberta (como
              Creative Commons) ou expressamente autorizadas pelos autores ou editoras, mantendo o
              registo da fonte em cada ficha de livro. Caso identifique algum conteúdo a rever,
              envie-nos uma mensagem pelo formulário ao lado.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-slate-900">Enviar mensagem ao bibliotecário</h2>

          {success && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {success}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="c-name" className="block text-sm font-medium text-slate-700 mb-1">
                Nome
              </label>
              <input
                id="c-name"
                type="text"
                required
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="c-contact" className="block text-sm font-medium text-slate-700 mb-1">
                Telefone ou email
              </label>
              <input
                id="c-contact"
                type="text"
                required
                value={senderContact}
                onChange={(e) => setSenderContact(e.target.value)}
                placeholder="Ex.: 84 xxx xxxx ou email"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="c-subject" className="block text-sm font-medium text-slate-700 mb-1">
              Assunto
            </label>
            <select
              id="c-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="Apoio à conta / biblioteca">Apoio à conta ou palavra-passe</option>
              <option value="Pedido de livro">Sugestão ou pedido de livro</option>
              <option value="Direitos de autor">Questão de direitos de autor</option>
              <option value="Outro assunto">Outro assunto</option>
            </select>
          </div>

          <div>
            <label htmlFor="c-msg" className="block text-sm font-medium text-slate-700 mb-1">
              Mensagem
            </label>
            <textarea
              id="c-msg"
              rows={5}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escreva aqui o seu pedido ou comentário..."
              className="w-full rounded-lg border border-slate-300 p-3 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="min-h-[48px] rounded-lg bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
          >
            {sending ? 'A enviar...' : 'Enviar mensagem'}
          </button>
        </form>
      </div>
    </div>
  );
}
