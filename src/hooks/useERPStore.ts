import {useCallback, useEffect, useRef, useState} from 'react';
import {createSeedData} from '../data/seedData.ts';
import {
  enqueueSyncOperationIDB,
  readMetaValue,
  readSnapshotFromIDB,
  readSyncQueueFromIDB,
  replaceSyncQueueIDB,
  writeMetaValue,
  writeSnapshotToIDB,
} from '../lib/offlineDb.ts';
import type {
  ERPStateSnapshot,
  InventoryItem,
  PurchaseLineItem,
  PurchaseOrder,
  SalesChannel,
  SalesLineItem,
  SalesOrder,
  SalesStatus,
  StockMovement,
  Supplier,
  SyncOperation,
} from '../types/erp.ts';

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const CLIENT_ID = `client-${Math.random().toString(36).slice(2, 9)}`;

export function useERPStore(storeId: string | null, authToken: string | null) {
  const activeStoreId = storeId || 'store-demo';
  const [state, setState] = useState<ERPStateSnapshot>(() => createSeedData());
  const [syncQueue, setSyncQueue] = useState<SyncOperation[]>([]);
  const [isHydrated, setIsHydrated] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const queueRef = useRef(syncQueue);
  queueRef.current = syncQueue;
  const storeIdRef = useRef(activeStoreId);
  storeIdRef.current = activeStoreId;
  const tokenRef = useRef(authToken);
  tokenRef.current = authToken;

  const isEffectiveOnline = browserOnline && !simulatedOffline;
  const effectiveOnlineRef = useRef(isEffectiveOnline);
  effectiveOnlineRef.current = isEffectiveOnline;

  const channelRef = useRef<BroadcastChannel | null>(null);

  const broadcastLocal = useCallback(
    (targetStoreId: string, nextSnapshot: ERPStateSnapshot, nextQueue: SyncOperation[]) => {
      try {
        channelRef.current?.postMessage({
          type: 'LOCAL_UPDATE',
          sourceClientId: CLIENT_ID,
          storeId: targetStoreId,
          snapshot: nextSnapshot,
          queue: nextQueue,
        });
      } catch {
        // BroadcastChannel indisponível
      }
    },
    []
  );

  const flushSyncQueue = useCallback(
    async (overrideSnapshot?: ERPStateSnapshot, overrideQueue?: SyncOperation[]) => {
      if (!effectiveOnlineRef.current || !tokenRef.current) return false;
      const targetQueue = overrideQueue ?? queueRef.current;
      const targetSnapshot = overrideSnapshot ?? stateRef.current;
      const targetStoreId = storeIdRef.current;

      if (targetQueue.length === 0) return true;

      setIsSyncing(true);
      setLastSyncError(null);

      try {
        const res = await fetch('/api/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenRef.current}`,
          },
          body: JSON.stringify({
            storeId: targetStoreId,
            clientId: CLIENT_ID,
            operations: targetQueue,
            snapshot: targetSnapshot,
          }),
        });

        if (!res.ok) {
          throw new Error(`Erro HTTP ${res.status}`);
        }

        const data = (await res.json()) as {ok: boolean; syncedAt: string};
        const syncedState: ERPStateSnapshot = {
          ...targetSnapshot,
          lastSyncedAt: data.syncedAt || new Date().toISOString(),
        };

        if (storeIdRef.current === targetStoreId) {
          setState(syncedState);
          setSyncQueue([]);
        }
        await Promise.all([
          writeSnapshotToIDB(targetStoreId, syncedState),
          replaceSyncQueueIDB(targetStoreId, []),
        ]);
        broadcastLocal(targetStoreId, syncedState, []);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sincronização indisponível';
        setLastSyncError(message);
        return false;
      } finally {
        setIsSyncing(false);
      }
    },
    [broadcastLocal]
  );

  // Hidratação por loja via IndexedDB + sincronização com servidor se online
  useEffect(() => {
    let cancelled = false;
    setIsHydrated(false);

    async function hydrate() {
      const targetStoreId = activeStoreId;
      const [localSnapshot, localQueue, savedSimOffline] = await Promise.all([
        readSnapshotFromIDB(targetStoreId),
        readSyncQueueFromIDB(targetStoreId),
        readMetaValue<boolean>('simulated_offline', false),
      ]);

      if (cancelled) return;

      const initialSnapshot = localSnapshot ?? createSeedData();
      if (!localSnapshot) {
        await writeSnapshotToIDB(targetStoreId, initialSnapshot);
      }

      setSimulatedOffline(savedSimOffline);
      setState(initialSnapshot);
      setSyncQueue(localQueue);
      setIsHydrated(true);

      const effectiveOnline =
        (typeof navigator !== 'undefined' ? navigator.onLine : true) && !savedSimOffline;

      if (effectiveOnline && tokenRef.current) {
        if (localQueue.length > 0) {
          await flushSyncQueue(initialSnapshot, localQueue);
        } else {
          try {
            const res = await fetch(`/api/state?storeId=${encodeURIComponent(targetStoreId)}`, {
              headers: {Authorization: `Bearer ${tokenRef.current}`},
            });
            if (res.ok && !cancelled) {
              const remote = (await res.json()) as ERPStateSnapshot;
              if (remote && Array.isArray(remote.inventory)) {
                setState(remote);
                await writeSnapshotToIDB(targetStoreId, remote);
              }
            }
          } catch {
            // Mantém snapshot offline local
          }
        }
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [activeStoreId, authToken, flushSyncQueue]);

  // Listeners de rede + BroadcastChannel entre abas
  useEffect(() => {
    const handleOnline = () => {
      setBrowserOnline(true);
      setTimeout(() => {
        flushSyncQueue();
      }, 150);
    };
    const handleOffline = () => {
      setBrowserOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('stockledger_realtime');
      channelRef.current = bc;
      bc.onmessage = (event) => {
        const msg = event.data as {
          type?: string;
          sourceClientId?: string;
          storeId?: string;
          snapshot?: ERPStateSnapshot;
          queue?: SyncOperation[];
        };
        if (
          msg?.type === 'LOCAL_UPDATE' &&
          msg.sourceClientId !== CLIENT_ID &&
          msg.storeId === storeIdRef.current &&
          msg.snapshot
        ) {
          setState(msg.snapshot);
          if (msg.queue) setSyncQueue(msg.queue);
        }
      };
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      channelRef.current?.close();
    };
  }, [flushSyncQueue]);

  // Assinatura SSE em tempo real por loja
  useEffect(() => {
    if (!isEffectiveOnline || !authToken) return;
    let source: EventSource | null = null;
    try {
      const url = `/api/events?storeId=${encodeURIComponent(activeStoreId)}&token=${encodeURIComponent(
        authToken
      )}`;
      source = new EventSource(url);
      source.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            storeId?: string;
            sourceClientId?: string | null;
          };
          if (
            msg.type === 'STATE_SYNCED' &&
            msg.storeId === storeIdRef.current &&
            msg.sourceClientId &&
            msg.sourceClientId !== CLIENT_ID &&
            queueRef.current.length === 0 &&
            tokenRef.current
          ) {
            const res = await fetch(
              `/api/state?storeId=${encodeURIComponent(storeIdRef.current)}`,
              {headers: {Authorization: `Bearer ${tokenRef.current}`}}
            );
            if (res.ok) {
              const remote = (await res.json()) as ERPStateSnapshot;
              setState(remote);
              await writeSnapshotToIDB(storeIdRef.current, remote);
            }
          }
        } catch {
          // Ignora pacotes SSE malformados
        }
      };
    } catch {
      // SSE indisponível
    }

    return () => {
      source?.close();
    };
  }, [isEffectiveOnline, activeStoreId, authToken]);

  const commitMutation = useCallback(
    async (
      updater: (prev: ERPStateSnapshot) => ERPStateSnapshot,
      opMeta: Omit<SyncOperation, 'id' | 'timestamp' | 'status' | 'retryCount'>
    ) => {
      const targetStoreId = storeIdRef.current;
      const nextSnapshot = updater(stateRef.current);
      const syncOp: SyncOperation = {
        ...opMeta,
        id: `${targetStoreId}::${uid('sync')}`,
        timestamp: new Date().toISOString(),
        status: 'queued',
        retryCount: 0,
      };
      const nextQueue = [...queueRef.current, syncOp];

      setState(nextSnapshot);
      setSyncQueue(nextQueue);

      await Promise.all([
        writeSnapshotToIDB(targetStoreId, nextSnapshot),
        enqueueSyncOperationIDB(targetStoreId, syncOp),
      ]);
      broadcastLocal(targetStoreId, nextSnapshot, nextQueue);

      if (effectiveOnlineRef.current) {
        void flushSyncQueue(nextSnapshot, nextQueue);
      }
    },
    [broadcastLocal, flushSyncQueue]
  );

  const toggleSimulatedOffline = useCallback(
    async (nextOffline: boolean) => {
      setSimulatedOffline(nextOffline);
      await writeMetaValue('simulated_offline', nextOffline);
      if (!nextOffline && (typeof navigator === 'undefined' || navigator.onLine)) {
        effectiveOnlineRef.current = true;
        await flushSyncQueue();
      }
    },
    [flushSyncQueue]
  );

  const replaceStoreSnapshot = useCallback(
    async (nextSnapshot: ERPStateSnapshot) => {
      const targetStoreId = storeIdRef.current;
      setState(nextSnapshot);
      setSyncQueue([]);
      await Promise.all([
        writeSnapshotToIDB(targetStoreId, nextSnapshot),
        replaceSyncQueueIDB(targetStoreId, []),
      ]);
      broadcastLocal(targetStoreId, nextSnapshot, []);
      if (effectiveOnlineRef.current && tokenRef.current) {
        await fetch('/api/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenRef.current}`,
          },
          body: JSON.stringify({
            storeId: targetStoreId,
            clientId: CLIENT_ID,
            operations: [],
            snapshot: nextSnapshot,
          }),
        }).catch(() => undefined);
      }
    },
    [broadcastLocal]
  );

  const upsertInventoryItem = useCallback(
    async (
      itemInput: Omit<InventoryItem, 'id' | 'updatedAt'> & {id?: string},
      adjustmentNote?: string
    ) => {
      const now = new Date().toISOString();
      const isEdit = Boolean(itemInput.id);

      await commitMutation(
        (prev) => {
          let movements = prev.movements;
          let nextInventory: InventoryItem[];

          if (isEdit && itemInput.id) {
            const existing = prev.inventory.find((i) => i.id === itemInput.id);
            const updated: InventoryItem = {...itemInput, id: itemInput.id, updatedAt: now};
            nextInventory = prev.inventory.map((i) => (i.id === itemInput.id ? updated : i));

            if (existing && existing.stockOnHand !== updated.stockOnHand) {
              const delta = updated.stockOnHand - existing.stockOnHand;
              const mov: StockMovement = {
                id: uid('mov'),
                itemId: updated.id,
                sku: updated.sku,
                itemName: updated.name,
                type: 'Adjustment',
                delta,
                balanceAfter: updated.stockOnHand,
                reference: 'EDICAO-MANUAL',
                note: adjustmentNote || 'Contagem de catálogo atualizada',
                timestamp: now,
              };
              movements = [mov, ...movements];
            }
          } else {
            const created: InventoryItem = {...itemInput, id: uid('inv'), updatedAt: now};
            nextInventory = [created, ...prev.inventory];
            if (created.stockOnHand > 0) {
              const mov: StockMovement = {
                id: uid('mov'),
                itemId: created.id,
                sku: created.sku,
                itemName: created.name,
                type: 'Adjustment',
                delta: created.stockOnHand,
                balanceAfter: created.stockOnHand,
                reference: 'SALDO-INICIAL',
                note: 'Saldo inicial de abertura do SKU',
                timestamp: now,
              };
              movements = [mov, ...movements];
            }
          }

          return {...prev, inventory: nextInventory, movements};
        },
        {
          entity: 'inventory',
          action: 'UPSERT',
          summary: `${isEdit ? 'Atualizado' : 'Cadastrado'} SKU ${itemInput.sku} (${itemInput.name})`,
          payload: itemInput,
        }
      );
    },
    [commitMutation]
  );

  const adjustStock = useCallback(
    async (itemId: string, delta: number, note: string) => {
      if (delta === 0) return;
      const now = new Date().toISOString();
      const target = stateRef.current.inventory.find((i) => i.id === itemId);
      if (!target) return;

      await commitMutation(
        (prev) => {
          const item = prev.inventory.find((i) => i.id === itemId);
          if (!item) return prev;
          const nextQty = Math.max(0, item.stockOnHand + delta);
          const actualDelta = nextQty - item.stockOnHand;
          if (actualDelta === 0) return prev;

          const updatedItem: InventoryItem = {...item, stockOnHand: nextQty, updatedAt: now};
          const movement: StockMovement = {
            id: uid('mov'),
            itemId: item.id,
            sku: item.sku,
            itemName: item.name,
            type: 'Adjustment',
            delta: actualDelta,
            balanceAfter: nextQty,
            reference: 'INVENTARIO-ROTATIVO',
            note: note || 'Ajuste manual de estoque',
            timestamp: now,
          };
          return {
            ...prev,
            inventory: prev.inventory.map((i) => (i.id === itemId ? updatedItem : i)),
            movements: [movement, ...prev.movements],
          };
        },
        {
          entity: 'inventory',
          action: 'UPSERT',
          summary: `Ajuste ${delta > 0 ? `+${delta}` : delta} un em ${target.sku}`,
          payload: {itemId, delta, note},
        }
      );
    },
    [commitMutation]
  );

  const deleteInventoryItem = useCallback(
    async (itemId: string) => {
      const target = stateRef.current.inventory.find((i) => i.id === itemId);
      await commitMutation(
        (prev) => ({
          ...prev,
          inventory: prev.inventory.filter((i) => i.id !== itemId),
        }),
        {
          entity: 'inventory',
          action: 'DELETE',
          summary: `Arquivado SKU ${target?.sku ?? itemId}`,
          payload: {itemId},
        }
      );
    },
    [commitMutation]
  );

  const createSalesOrder = useCallback(
    async (input: {
      customerName: string;
      channel: SalesChannel;
      status: SalesStatus;
      items: SalesLineItem[];
      taxRate?: number;
      notes?: string;
    }) => {
      const now = new Date().toISOString();
      const orderNumber = `PV-${new Date().getFullYear()}-${Math.floor(1050 + Math.random() * 8900)}`;
      const subtotal = input.items.reduce((acc, item) => acc + item.qty * item.unitPrice, 0);
      const tax = Number((subtotal * (input.taxRate ?? 0.08)).toFixed(2));
      const total = Number((subtotal + tax).toFixed(2));

      await commitMutation(
        (prev) => {
          const order: SalesOrder = {
            id: uid('so'),
            orderNumber,
            customerName: input.customerName.trim() || 'Balcão Avulso',
            channel: input.channel,
            items: input.items,
            subtotal: Number(subtotal.toFixed(2)),
            tax,
            total,
            status: input.status,
            notes: input.notes,
            createdAt: now,
            updatedAt: now,
          };

          let nextInventory = [...prev.inventory];
          const newMovements: StockMovement[] = [];

          if (input.status !== 'Cancelled') {
            for (const line of input.items) {
              nextInventory = nextInventory.map((inv) => {
                if (inv.id !== line.itemId) return inv;
                const nextStock = Math.max(0, inv.stockOnHand - line.qty);
                const actualDelta = nextStock - inv.stockOnHand;
                newMovements.push({
                  id: uid('mov'),
                  itemId: inv.id,
                  sku: inv.sku,
                  itemName: inv.name,
                  type: 'Sale',
                  delta: actualDelta,
                  balanceAfter: nextStock,
                  reference: orderNumber,
                  note: `Pedido para ${order.customerName}`,
                  timestamp: now,
                });
                return {...inv, stockOnHand: nextStock, updatedAt: now};
              });
            }
          }

          return {
            ...prev,
            inventory: nextInventory,
            sales: [order, ...prev.sales],
            movements: [...newMovements, ...prev.movements],
          };
        },
        {
          entity: 'sales',
          action: 'UPSERT',
          summary: `Venda ${orderNumber} (R$ ${total.toFixed(2)}) · ${input.items.length} SKU(s)`,
          payload: {orderNumber, customerName: input.customerName, total},
        }
      );

      return orderNumber;
    },
    [commitMutation]
  );

  const updateSalesStatus = useCallback(
    async (orderId: string, nextStatus: SalesStatus) => {
      const now = new Date().toISOString();
      const target = stateRef.current.sales.find((s) => s.id === orderId);
      if (!target || target.status === nextStatus) return;

      const labelMap: Record<SalesStatus, string> = {
        Completed: 'Concluído',
        Pending: 'Pendente',
        Cancelled: 'Cancelado',
      };

      await commitMutation(
        (prev) => {
          const order = prev.sales.find((s) => s.id === orderId);
          if (!order) return prev;

          let nextInventory = [...prev.inventory];
          const newMovements: StockMovement[] = [];

          if (order.status !== 'Cancelled' && nextStatus === 'Cancelled') {
            for (const line of order.items) {
              nextInventory = nextInventory.map((inv) => {
                if (inv.id !== line.itemId) return inv;
                const nextStock = inv.stockOnHand + line.qty;
                newMovements.push({
                  id: uid('mov'),
                  itemId: inv.id,
                  sku: inv.sku,
                  itemName: inv.name,
                  type: 'Adjustment',
                  delta: line.qty,
                  balanceAfter: nextStock,
                  reference: order.orderNumber,
                  note: `Estorno de estoque do pedido ${order.orderNumber}`,
                  timestamp: now,
                });
                return {...inv, stockOnHand: nextStock, updatedAt: now};
              });
            }
          }

          return {
            ...prev,
            inventory: nextInventory,
            sales: prev.sales.map((s) =>
              s.id === orderId ? {...s, status: nextStatus, updatedAt: now} : s
            ),
            movements: [...newMovements, ...prev.movements],
          };
        },
        {
          entity: 'sales',
          action: 'UPSERT',
          summary: `Pedido ${target.orderNumber} marcado como ${labelMap[nextStatus]}`,
          payload: {orderId, nextStatus},
        }
      );
    },
    [commitMutation]
  );

  const createPurchaseOrder = useCallback(
    async (input: {
      supplierId: string;
      expectedDate: string;
      items: PurchaseLineItem[];
      notes?: string;
    }) => {
      const now = new Date().toISOString();
      const supplier = stateRef.current.suppliers.find((s) => s.id === input.supplierId);
      const poNumber = `PC-${new Date().getFullYear()}-${Math.floor(820 + Math.random() * 9000)}`;
      const totalCost = Number(
        input.items.reduce((acc, item) => acc + item.orderedQty * item.unitCost, 0).toFixed(2)
      );

      await commitMutation(
        (prev) => {
          const po: PurchaseOrder = {
            id: uid('po'),
            poNumber,
            supplierId: input.supplierId,
            supplierName: supplier?.name ?? 'Fornecedor Direto',
            items: input.items,
            totalCost,
            status: 'Ordered',
            expectedDate: input.expectedDate,
            notes: input.notes,
            createdAt: now,
            updatedAt: now,
          };
          return {...prev, purchaseOrders: [po, ...prev.purchaseOrders]};
        },
        {
          entity: 'procurement',
          action: 'UPSERT',
          summary: `Emitido ${poNumber} para ${supplier?.name ?? 'Fornecedor'} (R$ ${totalCost.toFixed(2)})`,
          payload: {poNumber, totalCost},
        }
      );

      return poNumber;
    },
    [commitMutation]
  );

  const receivePurchaseOrder = useCallback(
    async (poId: string, receiptsByItemId: Record<string, number>) => {
      const now = new Date().toISOString();
      const targetPO = stateRef.current.purchaseOrders.find((p) => p.id === poId);
      if (!targetPO) return;

      await commitMutation(
        (prev) => {
          const po = prev.purchaseOrders.find((p) => p.id === poId);
          if (!po) return prev;

          let nextInventory = [...prev.inventory];
          const newMovements: StockMovement[] = [];

          const updatedItems = po.items.map((line) => {
            const addQty = Math.max(0, receiptsByItemId[line.itemId] ?? 0);
            const remaining = Math.max(0, line.orderedQty - line.receivedQty);
            const appliedQty = Math.min(addQty, remaining);

            if (appliedQty > 0) {
              nextInventory = nextInventory.map((inv) => {
                if (inv.id !== line.itemId) return inv;
                const nextStock = inv.stockOnHand + appliedQty;
                newMovements.push({
                  id: uid('mov'),
                  itemId: inv.id,
                  sku: inv.sku,
                  itemName: inv.name,
                  type: 'Receipt',
                  delta: appliedQty,
                  balanceAfter: nextStock,
                  reference: po.poNumber,
                  note: `Recebidas ${appliedQty} un de ${po.supplierName}`,
                  timestamp: now,
                });
                return {...inv, stockOnHand: nextStock, unitCost: line.unitCost, updatedAt: now};
              });
            }

            return {...line, receivedQty: line.receivedQty + appliedQty};
          });

          const allReceived = updatedItems.every((l) => l.receivedQty >= l.orderedQty);
          const anyReceived = updatedItems.some((l) => l.receivedQty > 0);
          const nextStatus: PurchaseOrder['status'] = allReceived
            ? 'Received'
            : anyReceived
              ? 'Partial'
              : po.status;

          const updatedPO: PurchaseOrder = {
            ...po,
            items: updatedItems,
            status: nextStatus,
            receivedAt: allReceived ? now : po.receivedAt,
            updatedAt: now,
          };

          return {
            ...prev,
            inventory: nextInventory,
            purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? updatedPO : p)),
            movements: [...newMovements, ...prev.movements],
          };
        },
        {
          entity: 'procurement',
          action: 'UPSERT',
          summary: `Recebimento conferido para ${targetPO.poNumber}`,
          payload: {poId, receiptsByItemId},
        }
      );
    },
    [commitMutation]
  );

  const upsertSupplier = useCallback(
    async (supplierInput: Omit<Supplier, 'id' | 'updatedAt'> & {id?: string}) => {
      const now = new Date().toISOString();
      const isEdit = Boolean(supplierInput.id);

      await commitMutation(
        (prev) => {
          if (isEdit && supplierInput.id) {
            return {
              ...prev,
              suppliers: prev.suppliers.map((s) =>
                s.id === supplierInput.id ? {...supplierInput, id: s.id, updatedAt: now} : s
              ),
            };
          }
          const created: Supplier = {...supplierInput, id: uid('sup'), updatedAt: now};
          return {...prev, suppliers: [created, ...prev.suppliers]};
        },
        {
          entity: 'supplier',
          action: 'UPSERT',
          summary: `${isEdit ? 'Atualizado' : 'Cadastrado'} fornecedor ${supplierInput.name}`,
          payload: supplierInput,
        }
      );
    },
    [commitMutation]
  );

  const resetDemoData = useCallback(async () => {
    const fresh = createSeedData();
    await replaceStoreSnapshot(fresh);
  }, [replaceStoreSnapshot]);

  return {
    state,
    syncQueue,
    isHydrated,
    browserOnline,
    simulatedOffline,
    isEffectiveOnline,
    isSyncing,
    lastSyncError,
    toggleSimulatedOffline,
    syncNow: () => flushSyncQueue(),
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
  };
}
