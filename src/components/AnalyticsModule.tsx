import React, {useMemo, useState} from 'react';
import {ArrowDownRight, ArrowUpRight, Download, RefreshCw} from 'lucide-react';
import {
  downloadCSV,
  formatCurrency,
  formatDateTime,
  formatMovementType,
  formatNumber,
} from '../lib/format.ts';
import type {InventoryItem, PurchaseOrder, SalesOrder, StockMovement} from '../types/erp.ts';

interface AnalyticsModuleProps {
  inventory: InventoryItem[];
  sales: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  movements: StockMovement[];
}

type TimeRange = '7d' | '30d' | '90d' | 'all';

export const AnalyticsModule: React.FC<AnalyticsModuleProps> = ({
  inventory,
  sales,
  purchaseOrders,
  movements,
}) => {
  const [range, setRange] = useState<TimeRange>('30d');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null);

  const categories = useMemo(() => {
    const set = new Set(inventory.map((i) => i.category));
    return ['All', ...Array.from(set).sort()];
  }, [inventory]);

  const cutoffMs = useMemo(() => {
    if (range === 'all') return 0;
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    return Date.now() - days * 86_400_000;
  }, [range]);

  const allowedItemIds = useMemo(() => {
    if (categoryFilter === 'All') return null;
    return new Set(inventory.filter((i) => i.category === categoryFilter).map((i) => i.id));
  }, [inventory, categoryFilter]);

  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      if (s.status === 'Cancelled') return false;
      if (cutoffMs && new Date(s.createdAt).getTime() < cutoffMs) return false;
      if (allowedItemIds && !s.items.some((l) => allowedItemIds.has(l.itemId))) return false;
      return true;
    });
  }, [sales, cutoffMs, allowedItemIds]);

  const filteredPOs = useMemo(() => {
    return purchaseOrders.filter((po) => {
      if (cutoffMs && new Date(po.createdAt).getTime() < cutoffMs) return false;
      if (allowedItemIds && !po.items.some((l) => allowedItemIds.has(l.itemId))) return false;
      return true;
    });
  }, [purchaseOrders, cutoffMs, allowedItemIds]);

  const kpis = useMemo(() => {
    let revenue = 0;
    let cogs = 0;

    for (const order of filteredSales) {
      for (const line of order.items) {
        if (allowedItemIds && !allowedItemIds.has(line.itemId)) continue;
        revenue += line.qty * line.unitPrice;
        cogs += line.qty * line.unitCost;
      }
    }

    const grossProfit = revenue - cogs;
    const grossMarginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;

    const relevantInventory = allowedItemIds
      ? inventory.filter((i) => allowedItemIds.has(i.id))
      : inventory;

    const inventoryCostValue = relevantInventory.reduce(
      (sum, i) => sum + i.stockOnHand * i.unitCost,
      0
    );
    const inventoryRetailValue = relevantInventory.reduce(
      (sum, i) => sum + i.stockOnHand * i.unitPrice,
      0
    );

    const turnover = inventoryCostValue > 0 ? cogs / inventoryCostValue : 0;

    return {
      revenue,
      grossProfit,
      grossMarginPct,
      inventoryCostValue,
      inventoryRetailValue,
      turnover,
    };
  }, [filteredSales, inventory, allowedItemIds]);

  const dailySeries = useMemo(() => {
    const daysCount = range === '7d' ? 7 : 10;
    const buckets: {label: string; dateKey: string; revenue: number; spend: number; orders: number}[] = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000);
      const dateKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('pt-BR', {day: '2-digit', month: 'short'});
      buckets.push({label, dateKey, revenue: 0, spend: 0, orders: 0});
    }

    const byKey = new Map(buckets.map((b) => [b.dateKey, b]));
    for (const s of filteredSales) {
      const key = s.createdAt.slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.revenue += s.subtotal;
        bucket.orders += 1;
      }
    }
    for (const po of filteredPOs) {
      const key = po.createdAt.slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.spend += po.totalCost;
      }
    }
    return buckets;
  }, [filteredSales, filteredPOs, range]);

  const maxChartVal = useMemo(() => {
    const max = Math.max(
      100,
      ...dailySeries.map((b) => Math.max(b.revenue, b.spend))
    );
    return Math.ceil(max / 500) * 500;
  }, [dailySeries]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {category: string; skus: number; units: number; costValue: number; retailValue: number}
    >();
    for (const item of inventory) {
      const existing = map.get(item.category) ?? {
        category: item.category,
        skus: 0,
        units: 0,
        costValue: 0,
        retailValue: 0,
      };
      existing.skus += 1;
      existing.units += item.stockOnHand;
      existing.costValue += item.stockOnHand * item.unitCost;
      existing.retailValue += item.stockOnHand * item.unitPrice;
      map.set(item.category, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.costValue - a.costValue);
  }, [inventory]);

  const totalCostAcrossCategories = useMemo(
    () => Math.max(1, categoryBreakdown.reduce((s, c) => s + c.costValue, 0)),
    [categoryBreakdown]
  );

  const topSkus = useMemo(() => {
    const map = new Map<
      string,
      {sku: string; name: string; unitsSold: number; revenue: number; profit: number}
    >();
    for (const order of filteredSales) {
      for (const line of order.items) {
        if (allowedItemIds && !allowedItemIds.has(line.itemId)) continue;
        const cur = map.get(line.sku) ?? {
          sku: line.sku,
          name: line.name,
          unitsSold: 0,
          revenue: 0,
          profit: 0,
        };
        cur.unitsSold += line.qty;
        cur.revenue += line.qty * line.unitPrice;
        cur.profit += line.qty * (line.unitPrice - line.unitCost);
        map.set(line.sku, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
  }, [filteredSales, allowedItemIds]);

  const recentMovements = useMemo(() => {
    return movements
      .filter((m) => (!allowedItemIds ? true : allowedItemIds.has(m.itemId)))
      .slice(0, 12);
  }, [movements, allowedItemIds]);

  const handleExportReport = () => {
    downloadCSV(
      `stockledger-relatorio-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Data/Hora', 'SKU', 'Produto', 'Tipo', 'Variação', 'Saldo Final', 'Referência', 'Observação'],
      recentMovements.map((m) => [
        m.timestamp,
        m.sku,
        m.itemName,
        formatMovementType(m.type),
        m.delta,
        m.balanceAfter,
        m.reference,
        m.note,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Barra de Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                ['7d', '7 Dias'],
                ['30d', '30 Dias'],
                ['90d', '90 Dias'],
                ['all', 'Todo Período'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  range === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrar relatórios por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'Todas Categorias' : cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportReport}
          className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exportar Auditoria CSV</span>
        </button>
      </div>

      {/* Faixa de KPIs em Tempo Real */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Receita Líquida</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(kpis.revenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {filteredSales.length} pedidos ativos
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Margem Bruta</p>
          <p className="mt-1.5 text-2xl font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            {kpis.grossMarginPct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {formatCurrency(kpis.grossProfit)} lucro bruto
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Estoque a Preço de Custo
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatCurrency(kpis.inventoryCostValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Venda: {formatCurrency(kpis.inventoryRetailValue)}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Giro de Estoque</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {kpis.turnover.toFixed(2)}×
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">CMV / Estoque Médio</p>
        </div>
      </div>

      {/* Gráfico Receita vs Compras + Capital por Categoria */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Receita de Vendas vs. Gastos em Compras
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fluxo diário calculado em tempo real sobre a base local
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-teal-700 dark:bg-teal-500" />
                <span>Vendas</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600" />
                <span>Compras</span>
              </span>
            </div>
          </div>

          <div className="relative h-56 flex items-end gap-2 pt-6 pb-1 border-b border-slate-200 dark:border-slate-800">
            {dailySeries.map((bucket, idx) => {
              const revHeight = Math.round((bucket.revenue / maxChartVal) * 100);
              const spendHeight = Math.round((bucket.spend / maxChartVal) * 100);
              const isHovered = hoveredBucket === idx;

              return (
                <div
                  key={bucket.dateKey}
                  onMouseEnter={() => setHoveredBucket(idx)}
                  onMouseLeave={() => setHoveredBucket(null)}
                  className="flex-1 h-full flex flex-col justify-end items-center relative group cursor-crosshair"
                >
                  {isHovered && (
                    <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 text-white px-2.5 py-1.5 text-[11px] font-mono tabular-nums whitespace-nowrap shadow-lg pointer-events-none">
                      <div className="font-sans font-semibold text-slate-200">{bucket.label}</div>
                      <div>Vendas: {formatCurrency(bucket.revenue)}</div>
                      <div>Compras: {formatCurrency(bucket.spend)}</div>
                    </div>
                  )}
                  <div className="w-full max-w-[38px] h-full flex items-end justify-center gap-1">
                    <div
                      style={{height: `${Math.max(revHeight, bucket.revenue > 0 ? 4 : 1)}%`}}
                      className="flex-1 rounded-t-sm bg-teal-700 dark:bg-teal-500 transition-opacity group-hover:opacity-85"
                    />
                    <div
                      style={{height: `${Math.max(spendHeight, bucket.spend > 0 ? 4 : 1)}%`}}
                      className="flex-1 rounded-t-sm bg-slate-300 dark:bg-slate-600 transition-opacity group-hover:opacity-85"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {dailySeries.map((b, i) => (
              <span key={b.dateKey} className="flex-1 text-center truncate">
                {i % 2 === 0 || dailySeries.length <= 7 ? b.label : ''}
              </span>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Capital Alocado por Categoria
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Distribuição de custo e volume em estoque
            </p>

            <div className="space-y-3.5">
              {categoryBreakdown.map((cat) => {
                const share = (cat.costValue / totalCostAcrossCategories) * 100;
                return (
                  <div key={cat.category} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {cat.category}{' '}
                        <span className="text-slate-400 font-mono">
                          · {cat.skus} SKUs · {formatNumber(cat.units)}un
                        </span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrency(cat.costValue)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        style={{width: `${Math.max(4, share)}%`}}
                        className="h-full rounded-full bg-teal-700 dark:bg-teal-500"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>Potencial de Venda Total</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {formatCurrency(kpis.inventoryRetailValue)}
            </span>
          </div>
        </div>
      </div>

      {/* Ranking SKUs + Razão de Movimentações em Tempo Real */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              SKUs com Maior Receita
            </h3>
          </div>
          {topSkus.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Sem vendas registradas neste período.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {topSkus.map((item) => (
                <div key={item.sku} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {item.sku} · {item.unitsSold} un vendidas
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatCurrency(item.revenue)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      +{formatCurrency(item.profit)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rastreamento de Movimentações em Tempo Real
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Últimos {recentMovements.length} eventos
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                  <th className="py-2 px-4">Evento / SKU</th>
                  <th className="py-2 px-3">Referência</th>
                  <th className="py-2 px-3 text-right">Variação</th>
                  <th className="py-2 px-3 text-right">Saldo</th>
                  <th className="py-2 px-4 text-right hidden sm:table-cell">Data/Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {recentMovements.map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                        {mov.delta > 0 ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : mov.delta < 0 ? (
                          <ArrowDownRight className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate max-w-[180px]">{mov.itemName}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono pl-5">
                        {mov.sku} · {formatMovementType(mov.type)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {mov.reference}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        mov.delta > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {mov.delta > 0 ? `+${mov.delta}` : mov.delta}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {mov.balanceAfter}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 hidden sm:table-cell whitespace-nowrap">
                      {formatDateTime(mov.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
