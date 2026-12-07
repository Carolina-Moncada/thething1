import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  PackageCheck,
  Plus,
  Search,
  Truck,
  X,
} from 'lucide-react';
import {
  downloadCSV,
  formatCurrency,
  formatNumber,
  formatPOStatus,
  formatShortDate,
} from '../lib/format.ts';
import type {
  InventoryItem,
  POStatus,
  PurchaseLineItem,
  PurchaseOrder,
  Supplier,
} from '../types/erp.ts';

interface ProcurementModuleProps {
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  prefillReorderItem: InventoryItem | null;
  onClearPrefill: () => void;
  onCreatePO: (input: {
    supplierId: string;
    expectedDate: string;
    items: PurchaseLineItem[];
    notes?: string;
  }) => Promise<string>;
  onReceivePO: (poId: string, receiptsByItemId: Record<string, number>) => Promise<void>;
  onUpsertSupplier: (supplier: Omit<Supplier, 'id' | 'updatedAt'> & {id?: string}) => Promise<void>;
}

export const ProcurementModule: React.FC<ProcurementModuleProps> = ({
  purchaseOrders,
  suppliers,
  inventory,
  prefillReorderItem,
  onClearPrefill,
  onCreatePO,
  onReceivePO,
  onUpsertSupplier,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'suppliers'>('orders');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | POStatus>('All');

  const [poDrawerOpen, setPoDrawerOpen] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id ?? '');
  const [poExpectedDate, setPoExpectedDate] = useState(() =>
    new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)
  );
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<PurchaseLineItem[]>([]);
  const [selectedSkuToAdd, setSelectedSkuToAdd] = useState('');

  const [receivingPO, setReceivingPO] = useState<PurchaseOrder | null>(null);
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, number>>({});

  const [supplierDrawerOpen, setSupplierDrawerOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supLeadDays, setSupLeadDays] = useState('5');
  const [supTerms, setSupTerms] = useState('30 dias');

  const lowStockItems = useMemo(
    () => inventory.filter((item) => item.stockOnHand <= item.reorderPoint),
    [inventory]
  );

  useEffect(() => {
    if (!prefillReorderItem) return;
    setSubTab('orders');
    setPoSupplierId(prefillReorderItem.preferredSupplierId || suppliers[0]?.id || '');
    const supplier = suppliers.find((s) => s.id === prefillReorderItem.preferredSupplierId);
    const leadDays = supplier?.leadTimeDays ?? 4;
    setPoExpectedDate(new Date(Date.now() + leadDays * 86_400_000).toISOString().slice(0, 10));
    setPoNotes(`Reposição para SKU com estoque baixo ${prefillReorderItem.sku}`);
    setPoLines([
      {
        itemId: prefillReorderItem.id,
        sku: prefillReorderItem.sku,
        name: prefillReorderItem.name,
        orderedQty: prefillReorderItem.reorderQty,
        receivedQty: 0,
        unitCost: prefillReorderItem.unitCost,
      },
    ]);
    setPoDrawerOpen(true);
    onClearPrefill();
  }, [prefillReorderItem, suppliers, onClearPrefill]);

  const metrics = useMemo(() => {
    const openPOs = purchaseOrders.filter((p) => p.status !== 'Received');
    const incomingUnits = openPOs.reduce(
      (sum, po) =>
        sum + po.items.reduce((acc, l) => acc + Math.max(0, l.orderedQty - l.receivedQty), 0),
      0
    );
    const committedSpend = openPOs.reduce((sum, po) => sum + po.totalCost, 0);
    return {
      openCount: openPOs.length,
      incomingUnits,
      committedSpend,
      supplierCount: suppliers.length,
    };
  }, [purchaseOrders, suppliers]);

  const filteredPOs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      if (statusFilter !== 'All' && po.status !== statusFilter) return false;
      if (q) {
        return (
          po.poNumber.toLowerCase().includes(q) ||
          po.supplierName.toLowerCase().includes(q) ||
          po.items.some((i) => i.sku.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [purchaseOrders, statusFilter, search]);

  const openBlankPO = (autoFillLowStock = false) => {
    const defaultSupId = suppliers[0]?.id ?? '';
    setPoSupplierId(defaultSupId);
    setPoExpectedDate(new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10));
    setPoNotes(autoFillLowStock ? 'Lote automático de reposição de estoque baixo' : '');
    if (autoFillLowStock && lowStockItems.length > 0) {
      setPoSupplierId(lowStockItems[0].preferredSupplierId || defaultSupId);
      setPoLines(
        lowStockItems.map((item) => ({
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          orderedQty: item.reorderQty,
          receivedQty: 0,
          unitCost: item.unitCost,
        }))
      );
    } else {
      setPoLines([]);
    }
    setSelectedSkuToAdd(inventory[0]?.id ?? '');
    setPoDrawerOpen(true);
  };

  const addLineToPO = () => {
    const item = inventory.find((i) => i.id === selectedSkuToAdd);
    if (!item) return;
    setPoLines((prev) => {
      if (prev.some((l) => l.itemId === item.id)) {
        return prev.map((l) =>
          l.itemId === item.id ? {...l, orderedQty: l.orderedQty + item.reorderQty} : l
        );
      }
      return [
        ...prev,
        {
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          orderedQty: item.reorderQty,
          receivedQty: 0,
          unitCost: item.unitCost,
        },
      ];
    });
  };

  const handleSubmitPO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSupplierId || poLines.length === 0) return;
    await onCreatePO({
      supplierId: poSupplierId,
      expectedDate: poExpectedDate,
      items: poLines,
      notes: poNotes.trim() || undefined,
    });
    setPoDrawerOpen(false);
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    setReceivingPO(po);
    const initial: Record<string, number> = {};
    for (const line of po.items) {
      initial[line.itemId] = Math.max(0, line.orderedQty - line.receivedQty);
    }
    setReceiptQuantities(initial);
  };

  const handleConfirmReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPO) return;
    await onReceivePO(receivingPO.id, receiptQuantities);
    setReceivingPO(null);
  };

  const openNewSupplier = () => {
    setEditingSupplier(null);
    setSupName('');
    setSupContact('');
    setSupEmail('');
    setSupPhone('');
    setSupLeadDays('5');
    setSupTerms('30 dias');
    setSupplierDrawerOpen(true);
  };

  const openEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    setSupName(sup.name);
    setSupContact(sup.contactName);
    setSupEmail(sup.contactEmail);
    setSupPhone(sup.phone);
    setSupLeadDays(String(sup.leadTimeDays));
    setSupTerms(sup.paymentTerms);
    setSupplierDrawerOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    await onUpsertSupplier({
      id: editingSupplier?.id,
      name: supName.trim(),
      contactName: supContact.trim() || 'Atendimento Comercial',
      contactEmail: supEmail.trim() || 'pedidos@fornecedor.com.br',
      phone: supPhone.trim() || '—',
      leadTimeDays: Math.max(1, Math.floor(Number(supLeadDays) || 3)),
      paymentTerms: supTerms.trim() || '30 dias',
    });
    setSupplierDrawerOpen(false);
  };

  const handleExportCSV = () => {
    downloadCSV(
      `stockledger-compras-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Nº Pedido', 'Fornecedor', 'Situação', 'Custo Total', 'Previsão Entrega', 'Qtd. Itens'],
      filteredPOs.map((po) => [
        po.poNumber,
        po.supplierName,
        formatPOStatus(po.status),
        po.totalCost.toFixed(2),
        po.expectedDate,
        po.items.length,
      ])
    );
  };

  const poTotal = poLines.reduce((sum, l) => sum + l.orderedQty * l.unitCost, 0);

  return (
    <div className="space-y-6">
      {/* Faixa de KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pedidos em Aberto</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.openCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Aguardando recebimento</p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Unidades a Receber</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.incomingUnits)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Em trânsito ou solicitadas</p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Valor Comprometido</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(metrics.committedSpend)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Pedidos de compra ativos</p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Fornecedores Ativos</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.supplierCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Catálogo homologado</p>
        </div>
      </div>

      {/* Alerta de Reposição */}
      {lowStockItems.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs text-amber-950 dark:text-amber-200">
              <span className="font-semibold">
                {lowStockItems.length} {lowStockItems.length > 1 ? 'SKUs abaixo' : 'SKU abaixo'} do estoque mínimo:
              </span>{' '}
              <span className="font-mono">
                {lowStockItems
                  .slice(0, 3)
                  .map((i) => i.sku)
                  .join(', ')}
                {lowStockItems.length > 3 ? ` +${lowStockItems.length - 3}` : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openBlankPO(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Gerar Pedido de Reposição</span>
          </button>
        </div>
      )}

      {/* Sub-navegação e Ações */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'orders'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Pedidos de Compra ({purchaseOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('suppliers')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'suppliers'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Fornecedores ({suppliers.length})
            </button>
          </div>

          {subTab === 'orders' && (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar PC ou fornecedor..."
                  className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              <select
                aria-label="Filtrar situação do pedido de compra"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'All' | POStatus)}
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="All">Todas Situações</option>
                <option value="Ordered">Pedido</option>
                <option value="Partial">Recebimento Parcial</option>
                <option value="Received">Recebido</option>
              </select>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subTab === 'orders' ? (
            <>
              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => openBlankPO(false)}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Novo Pedido</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={openNewSupplier}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Fornecedor</span>
            </button>
          )}
        </div>
      </div>

      {/* Pedidos de Compra */}
      {subTab === 'orders' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {filteredPOs.length === 0 ? (
            <div className="p-12 text-center">
              <Truck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nenhum pedido de compra encontrado
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Emita um pedido de compra para repor itens junto aos seus fornecedores.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                    <th className="py-2.5 px-4">Pedido</th>
                    <th className="py-2.5 px-3">Fornecedor</th>
                    <th className="py-2.5 px-3 hidden md:table-cell">Resumo</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Previsão</th>
                    <th className="py-2.5 px-3 text-right">Custo Total</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">Recebimento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredPOs.map((po) => {
                    const totalOrdered = po.items.reduce((s, l) => s + l.orderedQty, 0);
                    const totalReceived = po.items.reduce((s, l) => s + l.receivedQty, 0);

                    return (
                      <tr
                        key={po.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {po.poNumber}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {po.supplierName}
                          </div>
                          {po.notes && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                              {po.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 hidden md:table-cell text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          {po.items.length} SKU(s) · {totalReceived}/{totalOrdered} un
                        </td>
                        <td className="py-3 px-3 hidden sm:table-cell text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatShortDate(po.expectedDate)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatCurrency(po.totalCost)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {po.status === 'Received' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Recebido</span>
                            </span>
                          )}
                          {po.status === 'Partial' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Parcial</span>
                            </span>
                          )}
                          {(po.status === 'Ordered' || po.status === 'Draft') && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                              <Truck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                              <span>{formatPOStatus(po.status)}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {po.status !== 'Received' ? (
                            <button
                              type="button"
                              onClick={() => openReceiveModal(po)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              <span>Receber Carga</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono">
                              {po.receivedAt ? formatShortDate(po.receivedAt) : 'Concluído'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Diretório de Fornecedores */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {suppliers.map((sup) => {
            const openForSup = purchaseOrders.filter(
              (p) => p.supplierId === sup.id && p.status !== 'Received'
            ).length;
            return (
              <div
                key={sup.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {sup.name}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {sup.contactName} · {sup.contactEmail}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      {sup.phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditSupplier(sup)}
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                  >
                    Editar
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  <span>
                    Prazo: {sup.leadTimeDays}d · {sup.paymentTerms}
                  </span>
                  <span>{openForSup} pedido(s) em aberto</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Painel Emitir Pedido de Compra */}
      {poDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitPO}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Emitir Pedido de Compra
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  O estoque será incrementado na conferência de recebimento
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPoDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fornecedor
                  </label>
                  <select
                    required
                    value={poSupplierId}
                    onChange={(e) => setPoSupplierId(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.leadTimeDays}d)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Previsão de Entrega
                  </label>
                  <input
                    type="date"
                    required
                    value={poExpectedDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Instruções de recebimento ou número da cotação"
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Incluir SKU no Pedido
                </label>
                <div className="flex gap-2">
                  <select
                    value={selectedSkuToAdd}
                    onChange={(e) => setSelectedSkuToAdd(e.target.value)}
                    className="flex-1 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {inventory.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.sku} — {item.name} (Saldo: {item.stockOnHand})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addLineToPO}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Adicionar
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {poLines.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Nenhum SKU adicionado a este pedido de compra ainda.
                  </div>
                ) : (
                  poLines.map((line) => (
                    <div key={line.itemId} className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {line.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {line.sku} · Custo {formatCurrency(line.unitCost)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min="1"
                          value={line.orderedQty}
                          onChange={(e) => {
                            const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                            setPoLines((prev) =>
                              prev.map((l) =>
                                l.itemId === line.itemId ? {...l, orderedQty: val} : l
                              )
                            );
                          }}
                          className="w-20 min-h-[34px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-right text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                        />
                        <span className="w-24 text-right text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatCurrency(line.orderedQty * line.unitCost)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPoLines((prev) => prev.filter((l) => l.itemId !== line.itemId))
                          }
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/30">
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                Total: {formatCurrency(poTotal)}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPoDrawerOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={poLines.length === 0}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                >
                  Emitir Pedido
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Conferência e Recebimento */}
      {receivingPO && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleConfirmReceive}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Receber Carga · {receivingPO.poNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {receivingPO.supplierName} — Confirme as quantidades recebidas na doca
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceivingPO(null)}
                className="p-1.5 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {receivingPO.items.map((line) => {
                const remaining = Math.max(0, line.orderedQty - line.receivedQty);
                return (
                  <div key={line.itemId} className="p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {line.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {line.sku} · Faltam {remaining} de {line.orderedQty}
                      </div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={remaining}
                      disabled={remaining === 0}
                      value={receiptQuantities[line.itemId] ?? 0}
                      onChange={(e) =>
                        setReceiptQuantities((prev) => ({
                          ...prev,
                          [line.itemId]: Math.min(
                            remaining,
                            Math.max(0, Math.floor(Number(e.target.value) || 0))
                          ),
                        }))
                      }
                      className="w-24 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-right text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceivingPO(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                Confirmar e Repor Estoque
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Painel Fornecedor */}
      {supplierDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveSupplier}
            className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingSupplier ? 'Editar Fornecedor' : 'Novo Fornecedor'}
              </h2>
              <button
                type="button"
                onClick={() => setSupplierDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Razão Social / Nome
                </label>
                <input
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Contato Responsável
                </label>
                <input
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  E-mail de Pedidos
                </label>
                <input
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Telefone
                </label>
                <input
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prazo de Entrega (Dias)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={supLeadDays}
                    onChange={(e) => setSupLeadDays(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Condição de Pagamento
                  </label>
                  <input
                    value={supTerms}
                    onChange={(e) => setSupTerms(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setSupplierDrawerOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                Salvar Fornecedor
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
