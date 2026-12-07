/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  CloudOff,
  CloudUpload,
  Download,
  FileSpreadsheet,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Truck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {AnalyticsModule} from './components/AnalyticsModule.tsx';
import {InventoryModule} from './components/InventoryModule.tsx';
import {LoginScreen} from './components/LoginScreen.tsx';
import {MasterPanel} from './components/MasterPanel.tsx';
import {ProcurementModule} from './components/ProcurementModule.tsx';
import {PWAInstallButton} from './components/PWAInstallButton.tsx';
import {SalesModule} from './components/SalesModule.tsx';
import {SyncQueueDrawer} from './components/SyncQueueDrawer.tsx';
import {useERPStore} from './hooks/useERPStore.ts';
import {getGoogleAccessToken, googleSignIn, googleSignOut, initGoogleAuth} from './lib/googleAuth.ts';
import {pullSnapshotFromSpreadsheet, pushSnapshotToSpreadsheet} from './lib/googleSheetsDb.ts';
import type {AuthSession, InventoryItem, ModuleView, StoreConfig} from './types/erp.ts';

interface NavItem {
  id: ModuleView;
  label: string;
  shortLabel: string;
  icon: typeof Boxes;
}

const BASE_NAV_ITEMS: NavItem[] = [
  {id: 'inventory', label: 'Estoque', shortLabel: 'Estoque', icon: Boxes},
  {id: 'sales', label: 'Vendas e Pedidos', shortLabel: 'Vendas', icon: ShoppingBag},
  {id: 'procurement', label: 'Compras e Suprimentos', shortLabel: 'Compras', icon: Truck},
  {id: 'analytics', label: 'Análises e Relatórios', shortLabel: 'Análises', icon: BarChart3},
];

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [activeStore, setActiveStore] = useState<StoreConfig | null>(null);
  const [availableStores, setAvailableStores] = useState<StoreConfig[]>([]);
  const [activeModule, setActiveModule] = useState<ModuleView>('inventory');
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [prefillReorderItem, setPrefillReorderItem] = useState<InventoryItem | null>(null);

  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetNotice, setSheetNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('stockledger_theme') === 'dark';
  });

  const {
    state,
    syncQueue,
    isHydrated,
    browserOnline,
    simulatedOffline,
    isEffectiveOnline,
    isSyncing,
    lastSyncError,
    toggleSimulatedOffline,
    syncNow,
    replaceStoreSnapshot,
    upsertInventoryItem,
    adjustStock,
    deleteInventoryItem,
    createSalesOrder,
    updateSalesStatus,
    createPurchaseOrder,
    receivePurchaseOrder,
    upsertSupplier,
    resetDemoData,
  } = useERPStore(activeStore?.id ?? null, authSession?.token ?? null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('stockledger_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('stockledger_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user) => {
        setGoogleConnected(true);
        setGoogleEmail(user.email || 'Conta Google conectada');
      },
      () => {
        setGoogleConnected(false);
        setGoogleEmail(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const navItems = useMemo<NavItem[]>(() => {
    if (authSession?.user.role === 'master') {
      return [
        {id: 'master', label: 'Painel Master', shortLabel: 'Master', icon: ShieldCheck},
        ...BASE_NAV_ITEMS,
      ];
    }
    return BASE_NAV_ITEMS;
  }, [authSession?.user.role]);

  const lowStockCount = useMemo(
    () => state.inventory.filter((i) => i.stockOnHand <= i.reorderPoint).length,
    [state.inventory]
  );

  const openPoCount = useMemo(
    () => state.purchaseOrders.filter((p) => p.status !== 'Received').length,
    [state.purchaseOrders]
  );

  const pendingSalesCount = useMemo(
    () => state.sales.filter((s) => s.status === 'Pending').length,
    [state.sales]
  );

  const activeNavMeta = navItems.find((n) => n.id === activeModule) ?? navItems[0];

  const handleAuthenticated = useCallback((session: AuthSession) => {
    setAuthSession(session);
    setActiveStore(session.assignedStore);
    setAvailableStores(session.assignedStore ? [session.assignedStore] : []);
    setSheetNotice(null);
    setActiveModule(session.user.role === 'master' ? 'master' : 'inventory');
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await googleSignOut();
    } catch {
      // Ignora erro de logout OAuth se não estava conectado
    }
    setAuthSession(null);
    setActiveStore(null);
    setAvailableStores([]);
    setGoogleConnected(false);
    setGoogleEmail(null);
    setSheetNotice(null);
    setSyncDrawerOpen(false);
    setSheetModalOpen(false);
    setActiveModule('inventory');
  }, []);

  const handleStoresUpdated = useCallback((stores: StoreConfig[]) => {
    setAvailableStores(stores);
    setActiveStore((prev) => {
      if (!prev) return stores[0] ?? null;
      return stores.find((s) => s.id === prev.id) ?? stores[0] ?? null;
    });
  }, []);

  const handleSelectActiveStore = useCallback((store: StoreConfig) => {
    setActiveStore(store);
    setSheetNotice(null);
    setActiveModule('inventory');
  }, []);

  const handleRequestReorderPO = (item: InventoryItem) => {
    setPrefillReorderItem(item);
    setActiveModule('procurement');
  };

  const handleOpenSheetSyncModal = async () => {
    if (!activeStore?.spreadsheetId) return;
    setSheetNotice(null);
    if (!getGoogleAccessToken()) {
      try {
        const res = await googleSignIn();
        setGoogleConnected(true);
        setGoogleEmail(res.user.email || 'Conta Google conectada');
      } catch (err) {
        setSheetNotice({
          type: 'err',
          text:
            err instanceof Error
              ? err.message
              : 'Conecte uma conta Google para sincronizar a planilha desta loja.',
        });
        return;
      }
    }
    setSheetModalOpen(true);
  };

  const handleConfirmPushSheet = async () => {
    if (!activeStore?.spreadsheetId || !authSession) return;
    const token = getGoogleAccessToken();
    if (!token) return;
    setSheetBusy(true);
    setSheetModalOpen(false);
    try {
      await pushSnapshotToSpreadsheet(token, activeStore.spreadsheetId, state);
      const res = await fetch(`/api/stores/${encodeURIComponent(activeStore.id)}/sheet-synced`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${authSession.token}`},
      });
      if (res.ok) {
        const data = (await res.json()) as {store?: StoreConfig};
        if (data.store) setActiveStore(data.store);
      }
      setSheetNotice({
        type: 'ok',
        text: `Dados de ${activeStore.name} gravados na planilha Google Sheets.`,
      });
    } catch (err) {
      setSheetNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao gravar dados no Google Sheets.',
      });
    } finally {
      setSheetBusy(false);
    }
  };

  const handleConfirmPullSheet = async () => {
    if (!activeStore?.spreadsheetId || !authSession) return;
    const token = getGoogleAccessToken();
    if (!token) return;
    setSheetBusy(true);
    setSheetModalOpen(false);
    try {
      const imported = await pullSnapshotFromSpreadsheet(token, activeStore.spreadsheetId);
      await replaceStoreSnapshot(imported);
      const res = await fetch(`/api/stores/${encodeURIComponent(activeStore.id)}/sheet-synced`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${authSession.token}`},
      });
      if (res.ok) {
        const data = (await res.json()) as {store?: StoreConfig};
        if (data.store) setActiveStore(data.store);
      }
      setSheetNotice({
        type: 'ok',
        text: `Base da loja ${activeStore.name} importada do Google Sheets.`,
      });
    } catch (err) {
      setSheetNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao importar dados do Google Sheets.',
      });
    } finally {
      setSheetBusy(false);
    }
  };

  if (!authSession) {
    return <LoginScreen onAuthenticated={handleAuthenticated} />;
  }

  const isMaster = authSession.user.role === 'master';
  const roleLabel =
    authSession.user.role === 'master'
      ? 'Master'
      : authSession.user.role === 'demo'
        ? 'Demo'
        : 'Loja';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Barra Lateral Desktop */}
      <aside className="hidden lg:flex lg:w-[248px] lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            StockLedger
          </span>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {roleLabel}
          </span>
        </div>

        {/* Seletor / Contexto da Loja Ativa */}
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Building2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Unidade Ativa</span>
          </div>
          {isMaster && availableStores.length > 1 ? (
            <select
              aria-label="Selecionar loja ativa"
              value={activeStore?.id ?? ''}
              onChange={(e) => {
                const next = availableStores.find((s) => s.id === e.target.value);
                if (next) setActiveStore(next);
              }}
              className="w-full min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              {availableStores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
              {activeStore ? `${activeStore.name} · ${activeStore.code}` : 'Sem loja vinculada'}
            </p>
          )}
        </div>

        <nav aria-label="Módulos principais" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            const countHint =
              item.id === 'inventory' && lowStockCount > 0
                ? lowStockCount
                : item.id === 'sales' && pendingSalesCount > 0
                  ? pendingSalesCount
                  : item.id === 'procurement' && openPoCount > 0
                    ? openPoCount
                    : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 dark:bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {countHint !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? 'text-slate-200' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {countHint}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <button
            type="button"
            onClick={() => setSyncDrawerOpen(true)}
            className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 text-teal-600 animate-spin shrink-0" />
              ) : isEffectiveOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="truncate">
                {isSyncing
                  ? 'Sincronizando...'
                  : isEffectiveOnline
                    ? 'Online · Sincronizado'
                    : 'Modo Offline'}
              </span>
            </span>
            {syncQueue.length > 0 && (
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                {syncQueue.length}
              </span>
            )}
          </button>

          <PWAInstallButton />

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {authSession.user.displayName}
              </p>
              <p className="text-[11px] font-mono text-slate-500 truncate">
                @{authSession.user.username}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sair da conta"
              className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Área Principal */}
      <div className="flex-1 lg:pl-[248px] flex flex-col min-w-0">
        {/* Cabeçalho Superior Desktop */}
        <header className="hidden lg:flex h-16 px-8 items-center justify-between gap-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap truncate">
              {activeStore ? `${activeStore.name} · ${activeStore.code}` : 'Operações'}
            </span>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeNavMeta.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeStore?.spreadsheetId && (
              <button
                type="button"
                disabled={sheetBusy}
                onClick={handleOpenSheetSyncModal}
                className="inline-flex items-center gap-2 min-h-[36px] rounded-lg border border-teal-700/30 bg-teal-50/70 dark:bg-teal-950/30 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>{sheetBusy ? 'Sincronizando Sheet...' : 'Google Sheets'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSyncDrawerOpen(true)}
              className="inline-flex items-center gap-2 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isEffectiveOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              <span>
                {syncQueue.length > 0
                  ? `${syncQueue.length} Pendente(s)`
                  : isEffectiveOnline
                    ? 'Offline-First Ativo'
                    : 'Operando Offline'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Alternar tema de cores"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {/* Cabeçalho Compacto Mobile */}
        <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
          <div className="min-w-0">
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white block truncate">
              StockLedger · {activeStore?.code ?? roleLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            {activeStore?.spreadsheetId && (
              <button
                type="button"
                disabled={sheetBusy}
                onClick={handleOpenSheetSyncModal}
                aria-label="Sincronizar Google Sheets"
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSyncDrawerOpen(true)}
              aria-label="Abrir fila de sincronização"
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {isEffectiveOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              {syncQueue.length > 0 && (
                <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {syncQueue.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Alternar tema"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sair"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Faixa de Modo Offline */}
        {!isEffectiveOnline && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 px-4 sm:px-8 py-2 flex items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">
                Modo Offline — As alterações são salvas no IndexedDB local da loja e sincronizadas ao reconectar.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSyncDrawerOpen(true)}
              className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver Fila ({syncQueue.length})
            </button>
          </div>
        )}

        {/* Faixa de Feedback Google Sheets */}
        {sheetNotice && (
          <div
            className={`border-b px-4 sm:px-8 py-2 flex items-center justify-between gap-3 text-xs ${
              sheetNotice.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
            }`}
          >
            <span className="truncate">{sheetNotice.text}</span>
            <button type="button" onClick={() => setSheetNotice(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Conteúdo do Módulo Ativo */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {activeModule === 'master' && isMaster ? (
            <MasterPanel
              authToken={authSession.token}
              activeStoreId={activeStore?.id ?? ''}
              googleConnected={googleConnected}
              googleEmail={googleEmail}
              onGoogleConnected={(email) => {
                setGoogleConnected(true);
                setGoogleEmail(email);
              }}
              onSelectActiveStore={handleSelectActiveStore}
              onStoresUpdated={handleStoresUpdated}
            />
          ) : !isHydrated ? (
            <div className="space-y-4">
              <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
              <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : (
            <>
              {activeModule === 'inventory' && (
                <InventoryModule
                  inventory={state.inventory}
                  suppliers={state.suppliers}
                  onUpsertItem={upsertInventoryItem}
                  onAdjustStock={adjustStock}
                  onDeleteItem={deleteInventoryItem}
                  onRequestReorderPO={handleRequestReorderPO}
                />
              )}

              {activeModule === 'sales' && (
                <SalesModule
                  sales={state.sales}
                  inventory={state.inventory}
                  onCreateSalesOrder={createSalesOrder}
                  onUpdateSalesStatus={updateSalesStatus}
                />
              )}

              {activeModule === 'procurement' && (
                <ProcurementModule
                  purchaseOrders={state.purchaseOrders}
                  suppliers={state.suppliers}
                  inventory={state.inventory}
                  prefillReorderItem={prefillReorderItem}
                  onClearPrefill={() => setPrefillReorderItem(null)}
                  onCreatePO={createPurchaseOrder}
                  onReceivePO={receivePurchaseOrder}
                  onUpsertSupplier={upsertSupplier}
                />
              )}

              {activeModule === 'analytics' && (
                <AnalyticsModule
                  inventory={state.inventory}
                  sales={state.sales}
                  purchaseOrders={state.purchaseOrders}
                  movements={state.movements}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Barra de Navegação Inferior Mobile */}
      <nav
        aria-label="Navegação mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className={`grid ${isMaster ? 'grid-cols-5' : 'grid-cols-4'} h-[60px]`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] transition-colors cursor-pointer ${
                  isActive
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight mt-1">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modal de Confirmação Explícita para Sincronizar Google Sheets */}
      {sheetModalOpen && activeStore?.spreadsheetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Sincronizar base no Google Sheets
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Loja <strong>{activeStore.name}</strong> vinculada à planilha{' '}
                  <strong>{activeStore.spreadsheetTitle || activeStore.spreadsheetId}</strong>.
                  Escolha a direção da sincronização para confirmar a escrita:
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmPushSheet}
                className="w-full min-h-[42px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>Gravar dados desta loja no Google Sheets</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmPullSheet}
                className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Importar planilha do Google Sheets para a loja</span>
              </button>
              <button
                type="button"
                onClick={() => setSheetModalOpen(false)}
                className="w-full min-h-[38px] rounded-lg px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Painel de Fila Offline e Sincronização */}
      <SyncQueueDrawer
        open={syncDrawerOpen}
        onClose={() => setSyncDrawerOpen(false)}
        isEffectiveOnline={isEffectiveOnline}
        browserOnline={browserOnline}
        simulatedOffline={simulatedOffline}
        isSyncing={isSyncing}
        lastSyncedAt={state.lastSyncedAt}
        lastSyncError={lastSyncError}
        syncQueue={syncQueue}
        onToggleSimulatedOffline={toggleSimulatedOffline}
        onSyncNow={() => {
          void syncNow();
        }}
        onResetDemoData={() => {
          void resetDemoData();
        }}
      />
    </div>
  );
}
