export type ModuleView = 'inventory' | 'sales' | 'procurement' | 'analytics' | 'master';

export type UserRole = 'master' | 'demo' | 'store';

export interface StoreConfig {
  id: string;
  code: string;
  name: string;
  city: string;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  lastSheetSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  storeId: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  token: string;
  user: UserAccount;
  assignedStore: StoreConfig | null;
}

export type SalesChannel = 'POS' | 'Wholesale' | 'Online';
export type SalesStatus = 'Completed' | 'Pending' | 'Cancelled';
export type POStatus = 'Draft' | 'Ordered' | 'Partial' | 'Received';
export type MovementType = 'Sale' | 'Receipt' | 'Adjustment';

export interface Supplier {
  id: string;
  name: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  leadTimeDays: number;
  paymentTerms: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  warehouseLocation: string;
  unitCost: number;
  unitPrice: number;
  stockOnHand: number;
  reservedStock: number;
  reorderPoint: number;
  reorderQty: number;
  preferredSupplierId: string;
  updatedAt: string;
}

export interface SalesLineItem {
  itemId: string;
  sku: string;
  name: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
}

export interface SalesOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  channel: SalesChannel;
  items: SalesLineItem[];
  subtotal: number;
  tax: number;
  total: number;
  status: SalesStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseLineItem {
  itemId: string;
  sku: string;
  name: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseLineItem[];
  totalCost: number;
  status: POStatus;
  expectedDate: string;
  notes?: string;
  createdAt: string;
  receivedAt?: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  itemId: string;
  sku: string;
  itemName: string;
  type: MovementType;
  delta: number;
  balanceAfter: number;
  reference: string;
  note: string;
  timestamp: string;
}

export interface SyncOperation {
  id: string;
  entity: 'inventory' | 'sales' | 'procurement' | 'supplier' | 'movement';
  action: 'UPSERT' | 'DELETE' | 'BATCH';
  summary: string;
  payload: unknown;
  timestamp: string;
  status: 'queued' | 'syncing' | 'error';
  retryCount: number;
}

export interface ERPStateSnapshot {
  inventory: InventoryItem[];
  sales: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  movements: StockMovement[];
  lastSyncedAt: string;
}
