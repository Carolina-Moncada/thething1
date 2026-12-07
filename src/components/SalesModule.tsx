import React, {useMemo, useState} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  downloadCSV,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatSalesChannel,
  formatSalesStatus,
} from '../lib/format.ts';
import type {InventoryItem, SalesChannel, SalesLineItem, SalesOrder, SalesStatus} from '../types/erp.ts';

interface SalesModuleProps {
  sales: SalesOrder[];
  inventory: InventoryItem[];
  onCreateSalesOrder: (input: {
    customerName: string;
    channel: SalesChannel;
    status: SalesStatus;
    items: SalesLineItem[];
    notes?: string;
  }) => Promise<string>;
  onUpdateSalesStatus: (orderId: string, nextStatus: SalesStatus) => Promise<void>;
}

export const SalesModule: React.FC<SalesModuleProps> = ({
  sales,
  inventory,
  onCreateSalesOrder,
  onUpdateSalesStatus,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | SalesStatus>('All');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [channel, setChannel] = useState<SalesChannel>('Wholesale');
  const [orderStatus, setOrderStatus] = useState<SalesStatus>('Completed');
  const [notes, setNotes] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [cart, setCart] = useState<SalesLineItem[]>([]);

  const metrics = useMemo(() => {
    const activeOrders = sales.filter((s) => s.status !== 'Cancelled');
    const completed = sales.filter((s) => s.status === 'Completed');
    const totalRevenue = activeOrders.reduce((sum, s) => sum + s.total, 0);
    const unitsSold = activeOrders.reduce(
      (sum, s) => sum + s.items.reduce((acc, l) => acc + l.qty, 0),
      0
    );
    const aov = activeOrders.length > 0 ? totalRevenue / activeOrders.length : 0;
    return {
      totalRevenue,
      completedCount: completed.length,
      pendingCount: sales.filter((s) => s.status === 'Pending').length,
      aov,
      unitsSold,
    };
  }, [sales]);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((order) => {
      if (statusFilter !== 'All' && order.status !== statusFilter) return false;
      if (q) {
        return (
          order.orderNumber.toLowerCase().includes(q) ||
          order.customerName.toLowerCase().includes(q) ||
          formatSalesChannel(order.channel).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sales, statusFilter, search]);

  const catalogMatches = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return inventory.filter((item) => {
      if (!q) return item.stockOnHand > 0;
      return item.sku.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
    });
  }, [inventory, skuSearch]);

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.qty * line.unitPrice, 0),
    [cart]
  );
  const cartTax = Number((cartSubtotal * 0.08).toFixed(2));
  const cartTotal = Number((cartSubtotal + cartTax).toFixed(2));

  const addToCart = (item: InventoryItem) => {
    if (item.stockOnHand <= 0) return;
    setCart((prev) => {
      const existing = prev.find((l) => l.itemId === item.id);
      if (existing) {
        if (existing.qty >= item.stockOnHand) return prev;
        return prev.map((l) => (l.itemId === item.id ? {...l, qty: l.qty + 1} : l));
      }
      return [
        ...prev,
        {
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          qty: 1,
          unitPrice: item.unitPrice,
          unitCost: item.unitCost,
        },
      ];
    });
  };

  const updateCartQty = (itemId: string, delta: number) => {
    const inv = inventory.find((i) => i.id === itemId);
    const maxQty = inv?.stockOnHand ?? 9999;
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.itemId !== itemId) return line;
          const next = Math.min(maxQty, line.qty + delta);
          return {...line, qty: next};
        })
        .filter((line) => line.qty > 0)
    );
  };

  const handleOpenBuilder = () => {
    setCustomerName('');
    setChannel('POS');
    setOrderStatus('Completed');
    setNotes('');
    setSkuSearch('');
    setCart([]);
    setBuilderOpen(true);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    await onCreateSalesOrder({
      customerName: customerName.trim() || 'Balcão Avulso',
      channel,
      status: orderStatus,
      items: cart,
      notes: notes.trim() || undefined,
    });
    setBuilderOpen(false);
  };

  const handleExportCSV = () => {
    downloadCSV(
      `stockledger-vendas-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Pedido', 'Cliente', 'Canal', 'Situação', 'Itens', 'Subtotal', 'Impostos', 'Total', 'Data'],
      filteredSales.map((s) => [
        s.orderNumber,
        s.customerName,
        formatSalesChannel(s.channel),
        formatSalesStatus(s.status),
        s.items.reduce((acc, i) => acc + i.qty, 0),
        s.subtotal.toFixed(2),
        s.tax.toFixed(2),
        s.total.toFixed(2),
        s.createdAt,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Faixa de KPIs de Vendas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Faturamento Bruto</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(metrics.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Exclui pedidos cancelados</p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pedidos Concluídos</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.completedCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {metrics.pendingCount} pendente(s) de retirada
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ticket Médio</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(metrics.aov)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Média por pedido ativo</p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Unidades Vendidas</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.unitsSold)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Baixadas do estoque</p>
        </div>
      </div>

      {/* Barra de Controles */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pedido, cliente ou canal..."
              className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
            {(
              [
                ['All', 'Todos'],
                ['Completed', 'Concluídos'],
                ['Pending', 'Pendentes'],
                ['Cancelled', 'Cancelados'],
              ] as const
            ).map(([status, label]) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === status
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={handleOpenBuilder}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Venda</span>
          </button>
        </div>
      </div>

      {/* Tabela de Pedidos */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filteredSales.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nenhum pedido encontrado neste filtro
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Registre uma venda no PDV, atacado ou online para dar baixa automática no estoque offline.
            </p>
            <button
              type="button"
              onClick={handleOpenBuilder}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar Primeira Venda</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                  <th className="py-2.5 px-4">Pedido</th>
                  <th className="py-2.5 px-3">Cliente / Canal</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Data</th>
                  <th className="py-2.5 px-3 text-right">Unidades</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  <th className="py-2.5 px-3">Situação</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredSales.map((order) => {
                  const isExpanded = expandedOrderId === order.id;
                  const unitCount = order.items.reduce((sum, l) => sum + l.qty, 0);

                  return (
                    <React.Fragment key={order.id}>
                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                            className="inline-flex items-center gap-1.5 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                            )}
                            <span>{order.orderNumber}</span>
                          </button>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {order.customerName}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {formatSalesChannel(order.channel)}
                            <span className="md:hidden"> · {formatDateTime(order.createdAt)}</span>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden md:table-cell text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(order.createdAt)}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                          {unitCount}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatCurrency(order.total)}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {order.status === 'Completed' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Concluído</span>
                            </span>
                          )}
                          {order.status === 'Pending' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Pendente</span>
                            </span>
                          )}
                          {order.status === 'Cancelled' && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Cancelado</span>
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {order.status === 'Pending' && (
                              <button
                                type="button"
                                onClick={() => onUpdateSalesStatus(order.id, 'Completed')}
                                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                              >
                                Concluir
                              </button>
                            )}
                            {order.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => onUpdateSalesStatus(order.id, 'Cancelled')}
                                className="text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/40">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                              Itens do Pedido · {order.orderNumber}
                            </div>
                            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900">
                              {order.items.map((line) => (
                                <div
                                  key={line.itemId}
                                  className="px-3.5 py-2 flex items-center justify-between text-xs"
                                >
                                  <div>
                                    <span className="font-mono text-slate-500 mr-2">{line.sku}</span>
                                    <span className="font-medium text-slate-900 dark:text-slate-100">
                                      {line.name}
                                    </span>
                                  </div>
                                  <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                    {line.qty} × {formatCurrency(line.unitPrice)} ={' '}
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                      {formatCurrency(line.qty * line.unitPrice)}
                                    </span>
                                  </div>
                                </div>
                              ))}
                              <div className="px-3.5 py-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span>
                                  Subtotal {formatCurrency(order.subtotal)} · Impostos{' '}
                                  {formatCurrency(order.tax)}
                                </span>
                                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                  Total {formatCurrency(order.total)}
                                </span>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Painel Lateral Nova Venda */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Novo Pedido de Venda
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dá baixa imediata no estoque · Funciona offline
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cliente / Conta
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ex: Balcão Avulso ou Kestrel Robótica"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Canal
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as SalesChannel)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="POS">PDV</option>
                    <option value="Wholesale">Atacado</option>
                    <option value="Online">Online</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Situação do Pedido
                  </label>
                  <select
                    value={orderStatus}
                    onChange={(e) => setOrderStatus(e.target.value as SalesStatus)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="Completed">Concluído (Imediato)</option>
                    <option value="Pending">Pendente de Retirada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Observação (Opcional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ordem de compra ou doca"
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Seletor de Produtos */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Adicionar Itens do Estoque Disponível
                </label>
                <div className="relative mb-2">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={skuSearch}
                    onChange={(e) => setSkuSearch(e.target.value)}
                    placeholder="Filtrar SKUs disponíveis..."
                    className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {catalogMatches.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.stockOnHand <= 0}
                      onClick={() => addToCart(item)}
                      className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {item.sku} · {item.stockOnHand} em estoque
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatCurrency(item.unitPrice)}
                        </span>
                        <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Carrinho */}
              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Itens Selecionados ({cart.length})
                </h3>
                {cart.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-xs text-slate-500">
                    <ShoppingCart className="w-5 h-5 mx-auto mb-1.5 text-slate-400" />
                    Selecione os itens acima para montar este pedido.
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {cart.map((line) => (
                      <div
                        key={line.itemId}
                        className="p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {line.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {line.sku} · {formatCurrency(line.unitPrice)} un
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.itemId, -1)}
                            className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.itemId, 1)}
                            className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="w-24 text-right text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatCurrency(line.qty * line.unitPrice)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((l) => l.itemId !== line.itemId))}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/30">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Subtotal {formatCurrency(cartSubtotal)} · Impostos (8%) {formatCurrency(cartTax)}
                </span>
                <span className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {formatCurrency(cartTotal)}
                </span>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={cart.length === 0}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Finalizar Venda
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
