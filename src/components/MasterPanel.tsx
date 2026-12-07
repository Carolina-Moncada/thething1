import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CloudUpload,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {createSeedData} from '../data/seedData.ts';
import {formatDateTime} from '../lib/format.ts';
import {getGoogleAccessToken, googleSignIn} from '../lib/googleAuth.ts';
import {
  createStoreSpreadsheet,
  deleteSpreadsheetFile,
  inspectSpreadsheet,
  pullSnapshotFromSpreadsheet,
  pushSnapshotToSpreadsheet,
  renameSpreadsheet,
} from '../lib/googleSheetsDb.ts';
import {writeSnapshotToIDB} from '../lib/offlineDb.ts';
import type {ERPStateSnapshot, StoreConfig, UserAccount} from '../types/erp.ts';

interface MasterPanelProps {
  authToken: string;
  activeStoreId: string;
  googleConnected: boolean;
  googleEmail: string | null;
  onGoogleConnected: (email: string) => void;
  onSelectActiveStore: (store: StoreConfig) => void;
  onStoresUpdated: (stores: StoreConfig[]) => void;
}

type ConfirmAction =
  | {type: 'push_sheet'; store: StoreConfig}
  | {type: 'pull_sheet'; store: StoreConfig}
  | {type: 'unlink_sheet'; store: StoreConfig}
  | {type: 'delete_drive_sheet'; store: StoreConfig}
  | {type: 'delete_store'; store: StoreConfig}
  | {type: 'delete_user'; user: UserAccount};

export const MasterPanel: React.FC<MasterPanelProps> = ({
  authToken,
  activeStoreId,
  googleConnected,
  googleEmail,
  onGoogleConnected,
  onSelectActiveStore,
  onStoresUpdated,
}) => {
  const [tab, setTab] = useState<'stores' | 'users'>('stores');
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  // Store / Google Sheet Drawer
  const [storeDrawerOpen, setStoreDrawerOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<StoreConfig | null>(null);
  const [storeName, setStoreName] = useState('');
  const [storeCode, setStoreCode] = useState('');
  const [storeCity, setStoreCity] = useState('');
  const [sheetMode, setSheetMode] = useState<'none' | 'create' | 'link'>('create');
  const [sheetTitleInput, setSheetTitleInput] = useState('');
  const [sheetUrlOrId, setSheetUrlOrId] = useState('');

  // User Drawer
  const [userDrawerOpen, setUserDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uDisplayName, setUDisplayName] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uStoreId, setUStoreId] = useState('');
  const [uActive, setUActive] = useState(true);

  // Explicit Confirmation Modal (Mandatory for destructive / Google Sheets write actions)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/master/overview', {
        headers: {Authorization: `Bearer ${authToken}`},
      });
      const data = (await res.json()) as {
        ok?: boolean;
        stores?: StoreConfig[];
        users?: UserAccount[];
      };
      if (res.ok && data.ok && data.stores && data.users) {
        setStores(data.stores);
        setUsers(data.users);
        onStoresUpdated(data.stores);
      }
    } catch {
      setFeedback({type: 'err', text: 'Falha ao carregar lojas e usuários do servidor.'});
    } finally {
      setLoading(false);
    }
  }, [authToken, onStoresUpdated]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleConnectGoogle = async () => {
    setFeedback(null);
    try {
      const res = await googleSignIn();
      onGoogleConnected(res.user.email || 'Conta Google conectada');
      setFeedback({type: 'ok', text: 'Google Sheets e Drive conectados com sucesso.'});
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Autenticação Google cancelada.',
      });
    }
  };

  const openNewStoreDrawer = () => {
    setEditingStore(null);
    setStoreName('');
    setStoreCode(`LOJA-${Math.floor(10 + Math.random() * 89)}`);
    setStoreCity('');
    setSheetMode(googleConnected ? 'create' : 'none');
    setSheetTitleInput('');
    setSheetUrlOrId('');
    setStoreDrawerOpen(true);
  };

  const openEditStoreDrawer = (store: StoreConfig) => {
    setEditingStore(store);
    setStoreName(store.name);
    setStoreCode(store.code);
    setStoreCity(store.city);
    setSheetMode(store.spreadsheetId ? 'link' : googleConnected ? 'create' : 'none');
    setSheetTitleInput(store.spreadsheetTitle || `StockLedger — ${store.name}`);
    setSheetUrlOrId(store.spreadsheetId || '');
    setStoreDrawerOpen(true);
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyMessage('Salvando loja e configurando planilha...');

    try {
      let spreadsheetId: string | null = editingStore?.spreadsheetId ?? null;
      let spreadsheetTitle: string | null = editingStore?.spreadsheetTitle ?? null;
      let spreadsheetUrl: string | null = editingStore?.spreadsheetUrl ?? null;

      if (sheetMode === 'create') {
        const token = getGoogleAccessToken();
        if (!token) {
          throw new Error('Conecte sua conta Google primeiro para criar uma nova planilha.');
        }
        const desiredTitle = sheetTitleInput.trim() || `StockLedger — ${storeName.trim()}`;
        let seedSnapshot: ERPStateSnapshot = createSeedData();
        if (editingStore) {
          const stateRes = await fetch(`/api/state?storeId=${encodeURIComponent(editingStore.id)}`, {
            headers: {Authorization: `Bearer ${authToken}`},
          });
          if (stateRes.ok) {
            seedSnapshot = (await stateRes.json()) as ERPStateSnapshot;
          }
        }
        const created = await createStoreSpreadsheet(token, desiredTitle, seedSnapshot);
        spreadsheetId = created.spreadsheetId;
        spreadsheetTitle = created.title;
        spreadsheetUrl = created.url;
      } else if (sheetMode === 'link') {
        const trimmed = sheetUrlOrId.trim();
        if (!trimmed) {
          throw new Error('Informe o ID ou URL da planilha do Google Sheets.');
        }
        const token = getGoogleAccessToken();
        if (token) {
          const meta = await inspectSpreadsheet(token, trimmed);
          spreadsheetId = meta.spreadsheetId;
          spreadsheetTitle = meta.title;
          spreadsheetUrl = meta.url;

          if (
            editingStore &&
            editingStore.spreadsheetId === meta.spreadsheetId &&
            sheetTitleInput.trim() &&
            sheetTitleInput.trim() !== meta.title
          ) {
            await renameSpreadsheet(token, meta.spreadsheetId, sheetTitleInput.trim());
            spreadsheetTitle = sheetTitleInput.trim();
          }
        } else {
          // Permite vincular ID manualmente mesmo antes de conectar OAuth no navegador
          const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
          spreadsheetId = match?.[1] || trimmed;
          spreadsheetTitle = sheetTitleInput.trim() || `Base ${storeName.trim()}`;
          spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
        }
      } else if (sheetMode === 'none' && !editingStore) {
        spreadsheetId = null;
        spreadsheetTitle = null;
        spreadsheetUrl = null;
      }

      if (editingStore) {
        const res = await fetch(`/api/master/stores/${encodeURIComponent(editingStore.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            name: storeName.trim(),
            code: storeCode.trim(),
            city: storeCity.trim(),
            spreadsheetId,
            spreadsheetTitle,
            spreadsheetUrl,
          }),
        });
        const data = (await res.json()) as {ok?: boolean; error?: string};
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao atualizar loja.');
        setFeedback({type: 'ok', text: `Loja ${storeName.trim()} atualizada.`});
      } else {
        const res = await fetch('/api/master/stores', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            name: storeName.trim(),
            code: storeCode.trim(),
            city: storeCity.trim(),
            spreadsheetId,
            spreadsheetTitle,
            spreadsheetUrl,
          }),
        });
        const data = (await res.json()) as {ok?: boolean; error?: string};
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao cadastrar loja.');
        setFeedback({type: 'ok', text: `Loja ${storeName.trim()} cadastrada.`});
      }

      setStoreDrawerOpen(false);
      await loadOverview();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar loja.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setFeedback(null);
    setBusyMessage('Executando operação...');

    try {
      if (action.type === 'push_sheet') {
        const token = getGoogleAccessToken();
        if (!token) throw new Error('Conecte sua conta Google primeiro.');
        if (!action.store.spreadsheetId) throw new Error('Loja sem planilha vinculada.');

        const stateRes = await fetch(`/api/state?storeId=${encodeURIComponent(action.store.id)}`, {
          headers: {Authorization: `Bearer ${authToken}`},
        });
        if (!stateRes.ok) throw new Error('Não foi possível ler a base local da loja.');
        const snapshot = (await stateRes.json()) as ERPStateSnapshot;

        await pushSnapshotToSpreadsheet(token, action.store.spreadsheetId, snapshot);
        await fetch(`/api/stores/${encodeURIComponent(action.store.id)}/sheet-synced`, {
          method: 'POST',
          headers: {Authorization: `Bearer ${authToken}`},
        });
        setFeedback({
          type: 'ok',
          text: `Dados da loja ${action.store.name} gravados no Google Sheets.`,
        });
      } else if (action.type === 'pull_sheet') {
        const token = getGoogleAccessToken();
        if (!token) throw new Error('Conecte sua conta Google primeiro.');
        if (!action.store.spreadsheetId) throw new Error('Loja sem planilha vinculada.');

        const imported = await pullSnapshotFromSpreadsheet(token, action.store.spreadsheetId);
        await writeSnapshotToIDB(action.store.id, imported);
        await fetch('/api/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            storeId: action.store.id,
            operations: [],
            snapshot: imported,
          }),
        });
        await fetch(`/api/stores/${encodeURIComponent(action.store.id)}/sheet-synced`, {
          method: 'POST',
          headers: {Authorization: `Bearer ${authToken}`},
        });
        setFeedback({
          type: 'ok',
          text: `Base da loja ${action.store.name} importada do Google Sheets.`,
        });
      } else if (action.type === 'unlink_sheet') {
        const res = await fetch(`/api/master/stores/${encodeURIComponent(action.store.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            spreadsheetId: null,
            spreadsheetTitle: null,
            spreadsheetUrl: null,
            lastSheetSyncAt: null,
          }),
        });
        if (!res.ok) throw new Error('Erro ao desvincular planilha.');
        setFeedback({type: 'ok', text: `Planilha desvinculada de ${action.store.name}.`});
      } else if (action.type === 'delete_drive_sheet') {
        const token = getGoogleAccessToken();
        if (!token) throw new Error('Conecte sua conta Google para excluir o arquivo no Drive.');
        if (action.store.spreadsheetId) {
          await deleteSpreadsheetFile(token, action.store.spreadsheetId);
        }
        await fetch(`/api/master/stores/${encodeURIComponent(action.store.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            spreadsheetId: null,
            spreadsheetTitle: null,
            spreadsheetUrl: null,
            lastSheetSyncAt: null,
          }),
        });
        setFeedback({
          type: 'ok',
          text: `Planilha excluída do Google Drive e desvinculada de ${action.store.name}.`,
        });
      } else if (action.type === 'delete_store') {
        const res = await fetch(`/api/master/stores/${encodeURIComponent(action.store.id)}`, {
          method: 'DELETE',
          headers: {Authorization: `Bearer ${authToken}`},
        });
        const data = (await res.json()) as {ok?: boolean; error?: string};
        if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível excluir a loja.');
        setFeedback({type: 'ok', text: `Loja ${action.store.name} removida.`});
      } else if (action.type === 'delete_user') {
        const res = await fetch(`/api/master/users/${encodeURIComponent(action.user.id)}`, {
          method: 'DELETE',
          headers: {Authorization: `Bearer ${authToken}`},
        });
        if (!res.ok) throw new Error('Não foi possível excluir o usuário.');
        setFeedback({type: 'ok', text: `Usuário ${action.user.username} removido.`});
      }

      await loadOverview();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao executar operação.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const openNewUserDrawer = () => {
    const nonDemoStore = stores.find((s) => s.id !== 'store-demo') ?? stores[0];
    setEditingUser(null);
    setUUsername('');
    setUDisplayName('');
    setUPassword('');
    setUStoreId(nonDemoStore?.id ?? '');
    setUActive(true);
    setUserDrawerOpen(true);
  };

  const openEditUserDrawer = (user: UserAccount) => {
    setEditingUser(user);
    setUUsername(user.username);
    setUDisplayName(user.displayName);
    setUPassword('');
    setUStoreId(user.storeId || stores[0]?.id || '');
    setUActive(user.active);
    setUserDrawerOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingUser) {
        const res = await fetch(`/api/master/users/${encodeURIComponent(editingUser.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            displayName: uDisplayName.trim(),
            storeId: uStoreId,
            active: uActive,
            password: uPassword.trim() || undefined,
          }),
        });
        const data = (await res.json()) as {ok?: boolean; error?: string};
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao atualizar usuário.');
        setFeedback({type: 'ok', text: `Usuário ${editingUser.username} atualizado.`});
      } else {
        const res = await fetch('/api/master/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            username: uUsername.trim(),
            displayName: uDisplayName.trim(),
            password: uPassword,
            storeId: uStoreId,
          }),
        });
        const data = (await res.json()) as {ok?: boolean; error?: string};
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao criar usuário.');
        setFeedback({type: 'ok', text: `Usuário ${uUsername.trim()} cadastrado.`});
      }

      setUserDrawerOpen(false);
      await loadOverview();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar usuário.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Cartão de Conexão Google Sheets & Drive */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <FileSpreadsheet className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Integração Google Sheets por Loja
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {googleConnected
                ? `Conectado como ${googleEmail}. Crie, edite, sincronize ou exclua as planilhas das lojas diretamente no Google Drive.`
                : 'Conecte sua conta Google para criar novas planilhas automaticamente, editar bases ou excluir arquivos no Google Drive.'}
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {googleConnected ? (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>Google Conectado</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleConnectGoogle}
              className="inline-flex items-center gap-2.5 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <svg className="w-4 h-4" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>Entrar com Google (Sheets)</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback / Loading */}
      {busyMessage && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-teal-700" />
          <span>{busyMessage}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
              : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Barra de Navegação do Painel Master */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setTab('stores')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'stores'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Lojas e Planilhas ({stores.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'users'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Usuários das Lojas ({users.length})
          </button>
        </div>

        {tab === 'stores' ? (
          <button
            type="button"
            onClick={openNewStoreDrawer}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Cadastrar Loja</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={openNewUserDrawer}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Cadastrar Usuário</span>
          </button>
        )}
      </div>

      {/* Conteúdo Tab 1: Lojas e Planilhas */}
      {loading ? (
        <div className="h-48 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
      ) : tab === 'stores' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {stores.map((store) => {
            const isSelected = store.id === activeStoreId;
            const userCount = users.filter((u) => u.storeId === store.id).length;

            return (
              <div
                key={store.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {store.name}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                        {store.code} · {store.city} · {userCount} usuário(s)
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectActiveStore(store)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 dark:bg-teal-700 text-white'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isSelected ? 'Loja Ativa' : 'Operar Loja'}
                    </button>
                  </div>

                  {/* Planilha Google Sheets Vinculada */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    {store.spreadsheetId ? (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            Planilha: {store.spreadsheetTitle || store.spreadsheetId}
                          </span>
                          {store.spreadsheetUrl && (
                            <a
                              href={store.spreadsheetUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                            >
                              <span>Abrir Sheet</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-slate-500 truncate">
                          ID: {store.spreadsheetId}
                          {store.lastSheetSyncAt && ` · Sinc.: ${formatDateTime(store.lastSheetSyncAt)}`}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Nenhuma planilha Google Sheets vinculada a esta loja.
                      </p>
                    )}
                  </div>
                </div>

                {/* Ações CRUD da Loja e Planilha */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {store.spreadsheetId && (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({type: 'push_sheet', store})}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                          <span>Gravar no Sheet</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({type: 'pull_sheet', store})}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Importar Sheet</span>
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditStoreDrawer(store)}
                      title="Editar loja ou alterar planilha"
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar / Planilha</span>
                    </button>

                    {store.spreadsheetId && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({type: 'delete_drive_sheet', store})}
                        title="Excluir planilha no Google Drive"
                        className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {store.id !== 'store-demo' && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({type: 'delete_store', store})}
                        title="Excluir loja"
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Conteúdo Tab 2: Usuários das Lojas */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {users.length === 0 ? (
            <div className="p-12 text-center">
              <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nenhum usuário de loja cadastrado
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Cadastre operadores para cada loja com login, senha e acesso restrito à respectiva filial.
              </p>
              <button
                type="button"
                onClick={openNewUserDrawer}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Cadastrar Primeiro Usuário</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                    <th className="py-2.5 px-4">Usuário / Nome</th>
                    <th className="py-2.5 px-3">Loja Vinculada</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {users.map((u) => {
                    const store = stores.find((s) => s.id === u.storeId);
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {u.displayName}
                          </div>
                          <div className="text-xs font-mono text-slate-500">@{u.username}</div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300">
                          {store ? `${store.name} (${store.code})` : 'Sem loja vinculada'}
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <span
                            className={`font-medium ${
                              u.active
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {u.active ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditUserDrawer(u)}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Editar usuário ou redefinir senha"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({type: 'delete_user', user: u})}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Excluir usuário"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Drawer Cadastrar / Editar Loja & Planilha Google Sheets */}
      {storeDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveStore}
            className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingStore ? `Editar ${editingStore.name}` : 'Cadastrar Nova Loja'}
              </h2>
              <button
                type="button"
                onClick={() => setStoreDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome da Loja
                </label>
                <input
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Ex: Filial Campinas Centro"
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Código da Loja
                  </label>
                  <input
                    required
                    value={storeCode}
                    onChange={(e) => setStoreCode(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cidade / UF
                  </label>
                  <input
                    value={storeCity}
                    onChange={(e) => setStoreCity(e.target.value)}
                    placeholder="Campinas, SP"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Base de Dados Google Sheets
                </label>

                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setSheetMode('create')}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer ${
                      sheetMode === 'create'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Criar Nova
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetMode('link')}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer ${
                      sheetMode === 'link'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Vincular / Alterar
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetMode('none')}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer ${
                      sheetMode === 'none'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Sem Planilha
                  </button>
                </div>

                {sheetMode === 'create' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Título da Nova Planilha
                    </label>
                    <input
                      value={sheetTitleInput}
                      onChange={(e) => setSheetTitleInput(e.target.value)}
                      placeholder={`StockLedger — ${storeName || 'Nova Loja'}`}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Cria automaticamente as abas Estoque, Vendas, Compras, Fornecedores e Movimentacoes no seu Google Drive.
                    </p>
                  </div>
                )}

                {sheetMode === 'link' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        URL ou ID da Planilha Google Sheets
                      </label>
                      <input
                        required
                        value={sheetUrlOrId}
                        onChange={(e) => setSheetUrlOrId(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Título da Planilha (opcional para renomear)
                      </label>
                      <input
                        value={sheetTitleInput}
                        onChange={(e) => setSheetTitleInput(e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                {editingStore?.spreadsheetId && sheetMode === 'link' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStoreDrawerOpen(false);
                      setConfirmAction({type: 'unlink_sheet', store: editingStore});
                    }}
                    className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                  >
                    Remover vínculo desta planilha da loja
                  </button>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setStoreDrawerOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                Salvar Loja
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Drawer Cadastrar / Editar Usuário de Loja */}
      {userDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveUser}
            className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingUser ? `Editar @${editingUser.username}` : 'Cadastrar Usuário de Loja'}
              </h2>
              <button
                type="button"
                onClick={() => setUserDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {!editingUser && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Login de Acesso (sem espaços)
                  </label>
                  <input
                    required
                    pattern="[a-z0-9._-]{3,32}"
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value.toLowerCase())}
                    placeholder="ex: loja.campinas"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome Completo / Operador
                </label>
                <input
                  required
                  value={uDisplayName}
                  onChange={(e) => setUDisplayName(e.target.value)}
                  placeholder="Ex: Operador Campinas"
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Loja Vinculada
                </label>
                <select
                  required
                  value={uStoreId}
                  onChange={(e) => setUStoreId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {editingUser ? 'Nova Senha (deixe em branco para manter)' : 'Senha de Acesso'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required={!editingUser}
                    minLength={4}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Mínimo 4 caracteres"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {editingUser && (
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Usuário Ativo
                  </span>
                  <input
                    type="checkbox"
                    checked={uActive}
                    onChange={(e) => setUActive(e.target.checked)}
                    className="h-4 w-4 accent-teal-700"
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setUserDrawerOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                {editingUser ? 'Salvar Usuário' : 'Criar Usuário'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Confirmação Explícita para Ações Destrutivas e Escrita em Planilhas */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {confirmAction.type === 'push_sheet' && 'Gravar dados no Google Sheets?'}
                  {confirmAction.type === 'pull_sheet' && 'Importar dados do Google Sheets?'}
                  {confirmAction.type === 'unlink_sheet' && 'Desvincular planilha da loja?'}
                  {confirmAction.type === 'delete_drive_sheet' && 'Excluir planilha no Google Drive?'}
                  {confirmAction.type === 'delete_store' && 'Excluir loja do sistema?'}
                  {confirmAction.type === 'delete_user' && 'Excluir usuário?'}
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {confirmAction.type === 'push_sheet' &&
                    `Isso irá atualizar e sobrescrever as abas Estoque, Vendas, Compras, Fornecedores e Movimentacoes da planilha "${confirmAction.store.spreadsheetTitle}" com os dados atuais da loja ${confirmAction.store.name}.`}
                  {confirmAction.type === 'pull_sheet' &&
                    `Isso irá substituir os dados locais da loja ${confirmAction.store.name} pelos registros lidos da planilha "${confirmAction.store.spreadsheetTitle}".`}
                  {confirmAction.type === 'unlink_sheet' &&
                    `A loja ${confirmAction.store.name} deixará de apontar para a planilha "${confirmAction.store.spreadsheetTitle}". O arquivo no Google Drive não será apagado.`}
                  {confirmAction.type === 'delete_drive_sheet' &&
                    `ATENÇÃO: O arquivo "${confirmAction.store.spreadsheetTitle}" será excluído permanentemente no seu Google Drive e desvinculado da loja ${confirmAction.store.name}.`}
                  {confirmAction.type === 'delete_store' &&
                    `A loja ${confirmAction.store.name} (${confirmAction.store.code}) e sua base local serão removidas. Usuários vinculados a ela ficarão inativos.`}
                  {confirmAction.type === 'delete_user' &&
                    `O acesso do usuário @${confirmAction.user.username} será revogado e removido permanentemente.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer ${
                  confirmAction.type === 'delete_drive_sheet' ||
                  confirmAction.type === 'delete_store' ||
                  confirmAction.type === 'delete_user'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
