import type {MovementType, POStatus, SalesChannel, SalesStatus} from '../types/erp.ts';

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSalesChannel(channel: SalesChannel): string {
  if (channel === 'POS') return 'PDV';
  if (channel === 'Wholesale') return 'Atacado';
  return 'Online';
}

export function formatSalesStatus(status: SalesStatus): string {
  if (status === 'Completed') return 'Concluído';
  if (status === 'Pending') return 'Pendente';
  return 'Cancelado';
}

export function formatPOStatus(status: POStatus): string {
  if (status === 'Received') return 'Recebido';
  if (status === 'Partial') return 'Parcial';
  if (status === 'Ordered') return 'Pedido';
  return 'Rascunho';
}

export function formatMovementType(type: MovementType): string {
  if (type === 'Sale') return 'Venda';
  if (type === 'Receipt') return 'Recebimento';
  return 'Ajuste';
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
