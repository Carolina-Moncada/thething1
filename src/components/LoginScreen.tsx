import React, {useEffect, useState} from 'react';
import {AlertCircle, Building2, KeyRound, Lock, Play, ShieldCheck, User} from 'lucide-react';
import type {AuthSession} from '../types/erp.ts';
import {PWAInstallButton} from './PWAInstallButton.tsx';

interface LoginScreenProps {
  onAuthenticated: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({onAuthenticated}) => {
  const [masterConfigured, setMasterConfigured] = useState<boolean | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupName, setSetupName] = useState('Administrador Master');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data: {masterConfigured?: boolean}) => {
        setMasterConfigured(Boolean(data.masterConfigured));
      })
      .catch(() => {
        setMasterConfigured(true);
      });
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username: username.trim(), password}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        user?: AuthSession['user'];
        assignedStore?: AuthSession['assignedStore'];
      };
      if (!res.ok || !data.ok || !data.token || !data.user) {
        setError(data.error || 'Usuário ou senha inválidos.');
        return;
      }
      onAuthenticated({
        token: data.token,
        user: data.user,
        assignedStore: data.assignedStore ?? null,
      });
    } catch {
      setError('Sem conexão com o servidor para validar o acesso.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 6) {
      setError('A senha Master deve ter no mínimo 6 caracteres.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('As senhas digitadas não conferem.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup-master', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          displayName: setupName.trim() || 'Administrador Master',
          password: setupPassword,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        user?: AuthSession['user'];
        assignedStore?: AuthSession['assignedStore'];
      };
      if (!res.ok || !data.ok || !data.token || !data.user) {
        setError(data.error || 'Não foi possível definir a senha Master.');
        return;
      }
      onAuthenticated({
        token: data.token,
        user: data.user,
        assignedStore: data.assignedStore ?? null,
      });
    } catch {
      setError('Erro de conexão ao registrar o usuário Master.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/demo', {method: 'POST'});
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        user?: AuthSession['user'];
        assignedStore?: AuthSession['assignedStore'];
      };
      if (!res.ok || !data.ok || !data.token || !data.user) {
        setError(data.error || 'Não foi possível iniciar o modo Demo.');
        return;
      }
      onAuthenticated({
        token: data.token,
        user: data.user,
        assignedStore: data.assignedStore ?? null,
      });
    } catch {
      setError('Erro ao iniciar sessão Demo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Coluna Esquerda — Contexto da Plataforma */}
        <div className="lg:col-span-5 bg-slate-900 text-slate-100 p-8 flex flex-col justify-between gap-8">
          <div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-display text-xl font-bold tracking-tight text-white">
                StockLedger
              </span>
            </div>
            <h1 className="mt-8 font-display text-2xl font-semibold tracking-tight text-white text-balance">
              Gestão modular multi-lojas com base em Google Sheets
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Controle estoque, vendas, compras e indicadores em tempo real com operação offline-first por unidade.
            </p>
          </div>

          <div className="space-y-4 border-t border-slate-800 pt-6 text-xs text-slate-300">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Master (Administrador)</p>
                <p className="text-slate-400 mt-0.5">
                  Cadastra lojas, usuários e cria, edita ou exclui planilhas no Google Sheets.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Usuários das Lojas</p>
                <p className="text-slate-400 mt-0.5">
                  Acesso isolado à base da própria loja com sincronização offline.
                </p>
              </div>
            </div>
            <div className="pt-2">
              <PWAInstallButton />
            </div>
          </div>
        </div>

        {/* Coluna Direita — Formulário de Login ou Primeiro Acesso Master */}
        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          {masterConfigured === null ? (
            <div className="space-y-4">
              <div className="h-6 w-44 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-10 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-10 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : !masterConfigured ? (
            <form onSubmit={handleSetupMaster} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Configuração Inicial do Sistema
                </p>
                <h2 className="mt-1 font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Definir senha do usuário Master
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Crie a senha principal para liberar o painel administrativo, cadastrar lojas e vincular planilhas do Google Sheets.
                </p>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome de Exibição
                </label>
                <input
                  type="text"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nova Senha Master (mín. 6 caracteres)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Defina sua senha administrativa"
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirmar Senha Master
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="Repita a senha Master"
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Salvando...' : 'Ativar Conta Master e Entrar'}
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Acessar Plataforma
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Entre com seu login <strong>master</strong> ou com as credenciais da sua loja.
                </p>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Usuário
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="master ou usuário da loja"
                      className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {loading ? 'Autenticando...' : 'Entrar'}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="shrink mx-3 text-xs text-slate-400">ou testar ambiente</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleDemoLogin}
                className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>Entrar como Usuário Demo (Sandbox)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
