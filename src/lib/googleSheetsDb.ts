import type {
  ERPStateSnapshot,
  InventoryItem,
  MovementType,
  POStatus,
  PurchaseOrder,
  SalesChannel,
  SalesOrder,
  SalesStatus,
  StockMovement,
  Supplier,
} from '../types/erp.ts';

const REQUIRED_TABS = ['Estoque', 'Vendas', 'Compras', 'Fornecedores', 'Movimentacoes'] as const;

interface SheetMetadataResponse {
  spreadsheetId: string;
  properties: {title: string};
  sheets: {properties: {sheetId: number; title: string}}[];
}

function authHeaders(accessToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return trimmed;
}

export async function inspectSpreadsheet(
  accessToken: string,
  spreadsheetIdOrUrl: string
): Promise<{spreadsheetId: string; title: string; sheetTitles: string[]; url: string}> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdOrUrl);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties`,
    {headers: {Authorization: `Bearer ${accessToken}`}}
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha ao acessar planilha (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as SheetMetadataResponse;
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title ?? 'Planilha Google Sheets',
    sheetTitles: (data.sheets ?? []).map((s) => s.properties.title),
    url: `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
  };
}

export async function createStoreSpreadsheet(
  accessToken: string,
  title: string,
  initialSnapshot?: ERPStateSnapshot
): Promise<{spreadsheetId: string; title: string; url: string}> {
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify({
      properties: {title},
      sheets: REQUIRED_TABS.map((tab) => ({properties: {title: tab}})),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Não foi possível criar a planilha (${res.status}): ${errText}`);
  }

  const created = (await res.json()) as SheetMetadataResponse;
  const result = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title ?? title,
    url: `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };

  if (initialSnapshot) {
    await pushSnapshotToSpreadsheet(accessToken, created.spreadsheetId, initialSnapshot);
  }

  return result;
}

export async function renameSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  newTitle: string
): Promise<void> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify({
        requests: [
          {
            updateSpreadsheetProperties: {
              properties: {title: newTitle},
              fields: 'title',
            },
          },
        ],
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha ao renomear planilha (${res.status}): ${errText}`);
  }
}

export async function deleteSpreadsheetFile(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}`,
    {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${accessToken}`},
    }
  );
  if (!res.ok && res.status !== 404) {
    const errText = await res.text();
    throw new Error(`Não foi possível excluir arquivo no Google Drive (${res.status}): ${errText}`);
  }
}

async function ensureRequiredTabs(accessToken: string, spreadsheetId: string): Promise<string[]> {
  const meta = await inspectSpreadsheet(accessToken, spreadsheetId);
  const existing = new Set(meta.sheetTitles);
  const missing = REQUIRED_TABS.filter((t) => !existing.has(t));

  if (missing.length > 0) {
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
        body: JSON.stringify({
          requests: missing.map((title) => ({addSheet: {properties: {title}}})),
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Erro ao criar abas necessárias na planilha (${res.status})`);
    }
  }
  return [...meta.sheetTitles, ...missing];
}

export async function pushSnapshotToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  snapshot: ERPStateSnapshot
): Promise<void> {
  await ensureRequiredTabs(accessToken, spreadsheetId);

  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify({
        ranges: REQUIRED_TABS.map((t) => `${t}!A1:Z5000`),
      }),
    }
  );
  if (!clearRes.ok) {
    throw new Error(`Erro ao limpar abas da planilha (${clearRes.status})`);
  }

  const estoqueRows: (string | number)[][] = [
    [
      'id',
      'sku',
      'name',
      'category',
      'warehouseLocation',
      'unitCost',
      'unitPrice',
      'stockOnHand',
      'reservedStock',
      'reorderPoint',
      'reorderQty',
      'preferredSupplierId',
      'updatedAt',
    ],
    ...snapshot.inventory.map((i) => [
      i.id,
      i.sku,
      i.name,
      i.category,
      i.warehouseLocation,
      i.unitCost,
      i.unitPrice,
      i.stockOnHand,
      i.reservedStock,
      i.reorderPoint,
      i.reorderQty,
      i.preferredSupplierId,
      i.updatedAt,
    ]),
  ];

  const vendasRows: (string | number)[][] = [
    [
      'id',
      'orderNumber',
      'customerName',
      'channel',
      'itemsJson',
      'subtotal',
      'tax',
      'total',
      'status',
      'notes',
      'createdAt',
      'updatedAt',
    ],
    ...snapshot.sales.map((s) => [
      s.id,
      s.orderNumber,
      s.customerName,
      s.channel,
      JSON.stringify(s.items),
      s.subtotal,
      s.tax,
      s.total,
      s.status,
      s.notes ?? '',
      s.createdAt,
      s.updatedAt,
    ]),
  ];

  const comprasRows: (string | number)[][] = [
    [
      'id',
      'poNumber',
      'supplierId',
      'supplierName',
      'itemsJson',
      'totalCost',
      'status',
      'expectedDate',
      'notes',
      'createdAt',
      'receivedAt',
      'updatedAt',
    ],
    ...snapshot.purchaseOrders.map((p) => [
      p.id,
      p.poNumber,
      p.supplierId,
      p.supplierName,
      JSON.stringify(p.items),
      p.totalCost,
      p.status,
      p.expectedDate,
      p.notes ?? '',
      p.createdAt,
      p.receivedAt ?? '',
      p.updatedAt,
    ]),
  ];

  const fornecedoresRows: (string | number)[][] = [
    ['id', 'name', 'contactName', 'contactEmail', 'phone', 'leadTimeDays', 'paymentTerms', 'updatedAt'],
    ...snapshot.suppliers.map((s) => [
      s.id,
      s.name,
      s.contactName,
      s.contactEmail,
      s.phone,
      s.leadTimeDays,
      s.paymentTerms,
      s.updatedAt,
    ]),
  ];

  const movimentacoesRows: (string | number)[][] = [
    ['id', 'itemId', 'sku', 'itemName', 'type', 'delta', 'balanceAfter', 'reference', 'note', 'timestamp'],
    ...snapshot.movements.map((m) => [
      m.id,
      m.itemId,
      m.sku,
      m.itemName,
      m.type,
      m.delta,
      m.balanceAfter,
      m.reference,
      m.note,
      m.timestamp,
    ]),
  ];

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          {range: 'Estoque!A1', values: estoqueRows},
          {range: 'Vendas!A1', values: vendasRows},
          {range: 'Compras!A1', values: comprasRows},
          {range: 'Fornecedores!A1', values: fornecedoresRows},
          {range: 'Movimentacoes!A1', values: movimentacoesRows},
        ],
      }),
    }
  );

  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Erro ao gravar dados no Google Sheets (${updateRes.status}): ${errText}`);
  }
}

export async function pullSnapshotFromSpreadsheet(
  accessToken: string,
  spreadsheetId: string
): Promise<ERPStateSnapshot> {
  await ensureRequiredTabs(accessToken, spreadsheetId);

  const rangesQuery = REQUIRED_TABS.map((t) => `ranges=${encodeURIComponent(`${t}!A1:Z5000`)}`).join('&');
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${rangesQuery}`,
    {headers: {Authorization: `Bearer ${accessToken}`}}
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro ao ler dados do Google Sheets (${res.status}): ${errText}`);
  }

  const body = (await res.json()) as {
    valueRanges?: {range: string; values?: string[][]}[];
  };

  const ranges = body.valueRanges ?? [];
  const getRows = (idx: number) => (ranges[idx]?.values ?? []).slice(1);

  const inventory: InventoryItem[] = getRows(0)
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      id: r[0],
      sku: r[1],
      name: r[2] ?? '',
      category: r[3] ?? 'Geral',
      warehouseLocation: r[4] ?? '',
      unitCost: Number(r[5]) || 0,
      unitPrice: Number(r[6]) || 0,
      stockOnHand: Number(r[7]) || 0,
      reservedStock: Number(r[8]) || 0,
      reorderPoint: Number(r[9]) || 0,
      reorderQty: Number(r[10]) || 1,
      preferredSupplierId: r[11] ?? '',
      updatedAt: r[12] ?? new Date().toISOString(),
    }));

  const sales: SalesOrder[] = getRows(1)
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      id: r[0],
      orderNumber: r[1],
      customerName: r[2] ?? '',
      channel: (r[3] as SalesChannel) || 'POS',
      items: safeJsonParse(r[4], []),
      subtotal: Number(r[5]) || 0,
      tax: Number(r[6]) || 0,
      total: Number(r[7]) || 0,
      status: (r[8] as SalesStatus) || 'Completed',
      notes: r[9] || undefined,
      createdAt: r[10] ?? new Date().toISOString(),
      updatedAt: r[11] ?? new Date().toISOString(),
    }));

  const purchaseOrders: PurchaseOrder[] = getRows(2)
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      id: r[0],
      poNumber: r[1],
      supplierId: r[2] ?? '',
      supplierName: r[3] ?? '',
      items: safeJsonParse(r[4], []),
      totalCost: Number(r[5]) || 0,
      status: (r[6] as POStatus) || 'Ordered',
      expectedDate: r[7] ?? '',
      notes: r[8] || undefined,
      createdAt: r[9] ?? new Date().toISOString(),
      receivedAt: r[10] || undefined,
      updatedAt: r[11] ?? new Date().toISOString(),
    }));

  const suppliers: Supplier[] = getRows(3)
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      id: r[0],
      name: r[1],
      contactName: r[2] ?? '',
      contactEmail: r[3] ?? '',
      phone: r[4] ?? '',
      leadTimeDays: Number(r[5]) || 3,
      paymentTerms: r[6] ?? '30 dias',
      updatedAt: r[7] ?? new Date().toISOString(),
    }));

  const movements: StockMovement[] = getRows(4)
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      id: r[0],
      itemId: r[1],
      sku: r[2] ?? '',
      itemName: r[3] ?? '',
      type: (r[4] as MovementType) || 'Adjustment',
      delta: Number(r[5]) || 0,
      balanceAfter: Number(r[6]) || 0,
      reference: r[7] ?? '',
      note: r[8] ?? '',
      timestamp: r[9] ?? new Date().toISOString(),
    }));

  return {
    inventory,
    sales,
    purchaseOrders,
    suppliers,
    movements,
    lastSyncedAt: new Date().toISOString(),
  };
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
