import React from 'react';
import {
  CheckCircle2,
  CloudOff,
  Database,
  RefreshCw,
  RotateCcw,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {formatDateTime} from '../lib/format.ts';
import type {SyncOperation} from '../types/erp.ts';

interface SyncQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  isEffectiveOnline: boolean;
  browserOnline: boolean;
  simulatedOffline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string;
  lastSyncError: string | null;
  syncQueue: SyncOperation[];
  onToggleSimulatedOffline: (next: boolean) => void;
  onSyncNow: () => void;
  onResetDemoData: () => void;
}

export const SyncQueueDrawer: React.FC<SyncQueueDrawerProps> = ({
  open,
  onClose,
  isEffectiveOnline,
  browserOnline,
  simulatedOffline,
  isSyncing,
  lastSyncedAt,
  lastSyncError,
  syncQueue,
  onToggleSimulatedOffline,
  onSyncNow,
  onResetDemoData,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Motor de Sincronização Offline"
        className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Armazenamento Offline e Sincronização
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Gravação prioritária no IndexedDB · Envio automático ao reconectar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de sincronização"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Estado de Conexão */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {isEffectiveOnline ? (
                  <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                )}
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {isEffectiveOnline
                    ? 'Conectado · Tempo real ativo'
                    : simulatedOffline
                      ? 'Simulação Offline Ativa'
                      : 'Sem rede · Cache local ativo'}
                </span>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {syncQueue.length} na fila
              </span>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <Database className="w-3.5 h-3.5 text-slate-400" />
                <span>Última sinc.: {formatDateTime(lastSyncedAt)}</span>
              </div>
              <button
                type="button"
                disabled={!isEffectiveOnline || isSyncing || syncQueue.length === 0}
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Sincronizando' : 'Sincronizar'}</span>
              </button>
            </div>

            {lastSyncError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                Falha na última tentativa: {lastSyncError}
              </p>
            )}
          </div>

          {/* Alternador de Modo Offline */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                <CloudOff className="w-4 h-4 text-slate-500" />
                <span>Trabalhar Offline</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Teste vendas e movimentações offline com enfileiramento local sem desligar o Wi-Fi.
                {!browserOnline && ' (Navegador atualmente offline)'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={simulatedOffline}
              onClick={() => onToggleSimulatedOffline(!simulatedOffline)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                simulatedOffline ? 'bg-amber-600' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  simulatedOffline ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Fila de Operações Pendentes */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 tracking-wide">
                Operações Pendentes ({syncQueue.length})
              </h3>
            </div>

            {syncQueue.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Tudo sincronizado
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Ative &ldquo;Trabalhar Offline&rdquo; acima e registre uma venda ou ajuste de estoque para acompanhar a fila no IndexedDB.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {syncQueue.map((op) => (
                  <div key={op.id} className="p-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {op.summary}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                        {op.entity} · {op.action} · {formatDateTime(op.timestamp)}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                      Na fila
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onResetDemoData}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar Dados de Exemplo</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
