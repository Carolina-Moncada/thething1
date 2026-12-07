import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Edit3,
  Minus,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {downloadCSV, formatCurrency, formatNumber} from '../lib/format.ts';
import type {InventoryItem, Supplier} from '../types/erp.ts';

interface InventoryModuleProps {
  inventory: InventoryItem[];
  suppliers: Supplier[];
  onUpsertItem: (
    item: Omit<InventoryItem, 'id' | 'updatedAt'> & {id?: string},
    note?: string
  ) => Promise<void>;
  onAdjustStock: (itemId: string, delta: number, note: string) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onRequestReorderPO: (item: InventoryItem) => void;
}

type StockHealthFilter = 'all' | 'healthy' | 'low' | 'out';

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  inventory,
  suppliers,
  onUpsertItem,
  onAdjustStock,
  onDeleteItem,
  onRequestReorderPO,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [healthFilter, setHealthFilter] = useState<StockHealthFilter>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [adjustModalItem, setAdjustModalItem] = useState<InventoryItem | null>(null);
  const [adjustQty, setAdjustQty] = useState<string>('0');
  const [adjustNote, setAdjustNote] = useState<string>('Conciliação de inventário rotativo');

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Ferragens');
  const [warehouseLocation, setWarehouseLocation] = useState('Corredor A-01');
  const [unitCost, setUnitCost] = useState('25.00');
  const [unitPrice, setUnitPrice] = useState('58.00');
  const [stockOnHand, setStockOnHand] = useState('50');
  const [reservedStock, setReservedStock] = useState('0');
  const [reorderPoint, setReorderPoint] = useState('20');
  const [reorderQty, setReorderQty] = useState('50');
  const [preferredSupplierId, setPreferredSupplierId] = useState(suppliers[0]?.id ?? '');

  const categories = useMemo(() => {
    const set = new Set(inventory.map((i) => i.category));
    return ['All', ...Array.from(set).sort()];
  }, [inventory]);

  const metrics = useMemo(() => {
    const totalSkus = inventory.length;
    const totalUnits = inventory.reduce((sum, i) => sum + i.stockOnHand, 0);
    const totalValuation = inventory.reduce((sum, i) => sum + i.stockOnHand * i.unitCost, 0);
    const lowStockCount = inventory.filter(
      (i) => i.stockOnHand > 0 && i.stockOnHand <= i.reorderPoint
    ).length;
    const outOfStockCount = inventory.filter((i) => i.stockOnHand === 0).length;
    return {totalSkus, totalUnits, totalValuation, lowStockCount, outOfStockCount};
  }, [inventory]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (healthFilter === 'out' && item.stockOnHand !== 0) return false;
      if (
        healthFilter === 'low' &&
        !(item.stockOnHand > 0 && item.stockOnHand <= item.reorderPoint)
      ) {
        return false;
      }
      if (healthFilter === 'healthy' && item.stockOnHand <= item.reorderPoint) return false;
      if (q) {
        return (
          item.sku.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.warehouseLocation.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inventory, categoryFilter, healthFilter, search]);

  const openNewDrawer = () => {
    setEditingItem(null);
    setSku(`SKU-${Math.floor(1000 + Math.random() * 8999)}`);
    setName('');
    setCategory('Ferragens');
    setWarehouseLocation('Corredor A-01');
    setUnitCost('25.00');
    setUnitPrice('58.00');
    setStockOnHand('25');
    setReservedStock('0');
    setReorderPoint('15');
    setReorderQty('50');
    setPreferredSupplierId(suppliers[0]?.id ?? '');
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: InventoryItem) => {
    setEditingItem(item);
    setSku(item.sku);
    setName(item.name);
    setCategory(item.category);
    setWarehouseLocation(item.warehouseLocation);
    setUnitCost(String(item.unitCost));
    setUnitPrice(String(item.unitPrice));
    setStockOnHand(String(item.stockOnHand));
    setReservedStock(String(item.reservedStock));
    setReorderPoint(String(item.reorderPoint));
    setReorderQty(String(item.reorderQty));
    setPreferredSupplierId(item.preferredSupplierId);
    setDrawerOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim()) return;
    await onUpsertItem({
      id: editingItem?.id,
      sku: sku.trim().toUpperCase(),
      name: name.trim(),
      category: category.trim() || 'Geral',
      warehouseLocation: warehouseLocation.trim() || 'Galpão Principal',
      unitCost: Math.max(0, Number(unitCost) || 0),
      unitPrice: Math.max(0, Number(unitPrice) || 0),
      stockOnHand: Math.max(0, Math.floor(Number(stockOnHand) || 0)),
      reservedStock: Math.max(0, Math.floor(Number(reservedStock) || 0)),
      reorderPoint: Math.max(0, Math.floor(Number(reorderPoint) || 0)),
      reorderQty: Math.max(1, Math.floor(Number(reorderQty) || 1)),
      preferredSupplierId: preferredSupplierId || suppliers[0]?.id || '',
    });
    setDrawerOpen(false);
  };

  const handleExportCSV = () => {
    downloadCSV(
      `stockledger-estoque-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'SKU',
        'Item',
        'Categoria',
        'Localização',
        'Em Estoque',
        'Reservado',
        'Disponível',
        'Ponto de Reposição',
        'Custo Unitário',
        'Preço Venda',
        'Valor Total',
      ],
      filteredItems.map((i) => [
        i.sku,
        i.name,
        i.category,
        i.warehouseLocation,
        i.stockOnHand,
        i.reservedStock,
        Math.max(0, i.stockOnHand - i.reservedStock),
        i.reorderPoint,
        i.unitCost.toFixed(2),
        i.unitPrice.toFixed(2),
        (i.stockOnHand * i.unitCost).toFixed(2),
      ])
    );
  };

  const submitExactAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalItem) return;
    const targetCount = Math.max(0, Math.floor(Number(adjustQty) || 0));
    const delta = targetCount - adjustModalItem.stockOnHand;
    if (delta !== 0) {
      await onAdjustStock(
        adjustModalItem.id,
        delta,
        adjustNote.trim() || 'Ajuste de inventário rotativo'
      );
    }
    setAdjustModalItem(null);
  };

  return (
    <div className="space-y-6">
      {/* Faixa de KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">SKUs Ativos</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatNumber(metrics.totalSkus)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {formatNumber(metrics.totalUnits)} unidades totais
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Valor em Estoque
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(metrics.totalValuation)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Custo médio em posse</p>
        </div>

        <button
          type="button"
          onClick={() => setHealthFilter(healthFilter === 'low' ? 'all' : 'low')}
          className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Estoque Baixo</p>
          <p className="mt-1.5 text-2xl font-semibold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
            {metrics.lowStockCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {healthFilter === 'low' ? 'Filtrado · Clique para limpar' : 'Abaixo do ponto mínimo'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setHealthFilter(healthFilter === 'out' ? 'all' : 'out')}
          className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Sem Estoque</p>
          <p className="mt-1.5 text-2xl font-semibold text-red-600 dark:text-red-400 font-mono tabular-nums">
            {metrics.outOfStockCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {healthFilter === 'out' ? 'Filtrado · Clique para limpar' : 'Reposição imediata'}
          </p>
        </button>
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
              placeholder="Buscar SKU, item ou corredor..."
              className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-700"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'Todas Categorias' : cat}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
            {(
              [
                ['all', 'Todos'],
                ['healthy', 'Normal'],
                ['low', 'Baixo'],
                ['out', 'Zerado'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setHealthFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  healthFilter === key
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
            onClick={openNewDrawer}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo SKU</span>
          </button>
        </div>
      </div>

      {/* Tabela de Estoque */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-12 text-center">
            <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nenhum item encontrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
              Ajuste os filtros de busca ou cadastre um novo SKU para controlar seu estoque offline.
            </p>
            <button
              type="button"
              onClick={openNewDrawer}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Cadastrar Primeiro SKU</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                  <th className="py-2.5 px-4">SKU e Produto</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Categoria / Local</th>
                  <th className="py-2.5 px-3 text-right">Saldo</th>
                  <th className="py-2.5 px-3 text-right hidden sm:table-cell">Mínimo</th>
                  <th className="py-2.5 px-3 text-right hidden lg:table-cell">Custo Unit.</th>
                  <th className="py-2.5 px-3 text-right">Preço Venda</th>
                  <th className="py-2.5 px-3">Situação</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredItems.map((item) => {
                  const isOut = item.stockOnHand === 0;
                  const isLow = item.stockOnHand > 0 && item.stockOnHand <= item.reorderPoint;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100 leading-snug">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {item.sku}
                          <span className="md:hidden"> · {item.warehouseLocation}</span>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 hidden md:table-cell text-xs text-slate-600 dark:text-slate-300">
                        <span>{item.category}</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {item.warehouseLocation}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-label={`Diminuir ${item.sku} em 1`}
                            disabled={item.stockOnHand === 0}
                            onClick={() => onAdjustStock(item.id, -1, 'Baixa rápida operacional')}
                            className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="min-w-[3ch] text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {item.stockOnHand}
                          </span>
                          <button
                            type="button"
                            aria-label={`Aumentar ${item.sku} em 1`}
                            onClick={() => onAdjustStock(item.id, 1, 'Entrada rápida operacional')}
                            className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                        {item.reorderPoint}
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 hidden lg:table-cell">
                        {formatCurrency(item.unitCost)}
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-medium text-slate-900 dark:text-slate-100">
                        {formatCurrency(item.unitPrice)}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isOut ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Sem estoque</span>
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Estoque baixo</span>
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            Normal
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {(isOut || isLow) && (
                            <button
                              type="button"
                              onClick={() => onRequestReorderPO(item)}
                              title="Emitir Pedido de Compra"
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                            >
                              <span>Repor</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustModalItem(item);
                              setAdjustQty(String(item.stockOnHand));
                              setAdjustNote('Conciliação de inventário rotativo');
                            }}
                            title="Ajuste de Inventário"
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditDrawer(item)}
                            title="Editar SKU"
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            title="Arquivar SKU"
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Painel Lateral Adicionar / Editar SKU */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveItem}
            className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingItem ? `Editar ${editingItem.sku}` : 'Novo SKU no Estoque'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Código SKU
                  </label>
                  <input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Corredor / Endereço
                  </label>
                  <input
                    required
                    value={warehouseLocation}
                    onChange={(e) => setWarehouseLocation(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Produto
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Fonte Industrial 24V Trilho DIN"
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Categoria
                  </label>
                  <input
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fornecedor Padrão
                  </label>
                  <select
                    value={preferredSupplierId}
                    onChange={(e) => setPreferredSupplierId(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Custo Unitário (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Preço de Venda (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Saldo em Estoque
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={stockOnHand}
                    onChange={(e) => setStockOnHand(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Qtd. Reservada
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={reservedStock}
                    onChange={(e) => setReservedStock(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ponto de Reposição
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={reorderPoint}
                    onChange={(e) => setReorderPoint(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Lote de Reposição
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={reorderQty}
                    onChange={(e) => setReorderQty(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                {editingItem ? 'Salvar Alterações' : 'Cadastrar SKU'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Ajuste de Contagem */}
      {adjustModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={submitExactAdjust}
            className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Ajuste de Inventário
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {adjustModalItem.sku} · {adjustModalItem.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustModalItem(null)}
                className="p-1.5 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contagem Conferida (Atual: {adjustModalItem.stockOnHand})
              </label>
              <input
                type="number"
                min="0"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Motivo do Ajuste
              </label>
              <input
                type="text"
                required
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustModalItem(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                Aplicar Contagem
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
