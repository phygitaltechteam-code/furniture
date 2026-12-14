import {nameError, phoneError, phoneInputProps, toPartyName, toPhone} from '@/utils/inputRules';
import {useAuthContext} from '@/context/AuthContext';
import {useEmployees} from '@/lib/react-query/queriesAndMutations/org';
import {useInventory} from '@/lib/react-query/queriesAndMutations/ecommerce';
import {
  useCustomerSearch,
  useSaveBill,
} from '@/lib/react-query/queriesAndMutations/bill';
import {useCreateCustomer} from '@/lib/react-query/queriesAndMutations/customer';
import {useShopDashboard} from '@/lib/react-query/queriesAndMutations/shopOps';
import {CustomerSuggestion} from '@/lib/api/bill';
import useSalesPreview from '@/hooks/useSalesPreview';
import {useCompanyRules} from '@/lib/react-query/queriesAndMutations/companySettings';
import {useQuotationBillDraft} from '@/lib/react-query/queriesAndMutations/quotation';
import {BillPayload, PaymentMethod, SalesBillType} from '@/types/bill';
import {inr} from '@/utils/money';
import {printSalesBill} from '@/utils/salesBillInvoice';
import ShortcutHelp from '@/components/Bills/ShortcutHelp';
import BillingSwitches from '@/components/Settings/BillingSwitches';
import useShortcuts, {isTyping, Shortcut} from '@/hooks/useShortcuts';
import {useNavigate, useSearch} from '@tanstack/react-router';
import {
  AlertCircle,
  ArrowLeft,
  Keyboard,
  Settings2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import toast from 'react-hot-toast';
import {getErrorMessage} from '@/utils/axios';
import {format} from 'date-fns';

const PANEL = 'shop-admin';

export interface PosLineItem {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  variantName: string;
  finish: string;
  finishHex?: string | null;
  hsn: string;
  mrp: number;
  rate: number;
  /** Counter and dealer prices, so switching Retail / Wholesale reprices the line */
  retailRate?: number;
  wholesaleRate?: number;
  quantity: number;
  discount: number;
  taxRate: number;
  stockAvailable: number;
}

interface HeldBill {
  id: string;
  heldAt: string;
  customerName: string;
  customerPhone: string;
  lines: PosLineItem[];
  billDiscount: number;
  billDiscountType: 'fixed' | 'percent';
  billType: PosBillType;
  salesmanId: string;
  customerGstin?: string;
  customerAddress?: string;
  previousDue?: number;
  creditLimit?: number;
  creditDays?: number;
}

/** ESTIMATE is never saved: it only prints the cart */
type PosBillType = SalesBillType | 'ESTIMATE';

/** One Tax invoice: it is B2B when the customer's GSTIN is filled in, else B2C */
type BillChoice = 'TAX_INVOICE' | 'RETAIL_INVOICE' | 'ESTIMATE';
const BILL_TYPES: {value: BillChoice; label: string}[] = [
  {value: 'TAX_INVOICE', label: 'Tax invoice'},
  {value: 'RETAIL_INVOICE', label: 'Retail Invoice'},
  {value: 'ESTIMATE', label: 'Estimate (print only)'},
];
const choiceOf = (t: PosBillType): BillChoice =>
  t === 'TAX_INVOICE_B2B' || t === 'TAX_INVOICE_B2C' ? 'TAX_INVOICE' : t;

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const HELD_KEY = 'furnipro_pos_held_bills';

const round2 = (v: number) => Math.round(v * 100) / 100;

export default function NewBillPOSPage() {
  const {user} = useAuthContext();
  const navigate = useNavigate();
  const save = useSaveBill(PANEL, 'sales');
  const createCustomer = useCreateCustomer(PANEL);
  // The customers page opens the POS with ?phone= to bill that customer;
  // a quotation opens it with ?quotation=<id> to bill that quotation
  const {phone: linkedPhone, quotation: linkedQuotation} = useSearch({strict: false}) as {
    phone?: string | number;
    quotation?: string;
  };
  const initialPhone = linkedPhone ? String(linkedPhone) : '';

  // Load shop dashboard info
  const {data: dashboard} = useShopDashboard(PANEL);
  const {data: employeeData} = useEmployees(PANEL, {page: 1, limit: 50});

  // State: Bill configuration
  const [billChoice, setBillChoice] = useState<BillChoice>('TAX_INVOICE');
  const setBillType = (t: PosBillType) => setBillChoice(choiceOf(t));
  // Retail uses the selling price, wholesale the dealer price
  const [saleType, setSaleType] = useState<'RETAIL' | 'WHOLESALE'>('RETAIL');
  const [quotationRef, setQuotationRef] = useState<{id: string; number: string} | null>(null);
  const isEstimate = billChoice === 'ESTIMATE';
  // '' = the signed-in user
  const [salesmanId, setSalesmanId] = useState<string>('');
  const activeSalesmanId = salesmanId || user?.id || '';
  const salesmen = useMemo(() => {
    const list = (employeeData?.items ?? []).map((e) => ({
      id: e.id,
      fullname: e.fullname,
    }));
    if (user && !list.some((e) => e.id === user.id)) {
      list.unshift({id: user.id, fullname: user.fullname});
    }
    return list;
  }, [employeeData, user]);

  // Customer State
  const [customerPhone, setCustomerPhone] = useState<string>(initialPhone);
  const [customerSearchQuery, setCustomerSearchQuery] =
    useState<string>(initialPhone);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerGSTIN, setCustomerGSTIN] = useState<string>('');
  // A tax invoice with a valid GSTIN is B2B (the buyer claims the GST), else B2C
  const hasGstin = GSTIN_RE.test(customerGSTIN.trim().toUpperCase());
  const billType: PosBillType =
    billChoice === 'TAX_INVOICE' ? (hasGstin ? 'TAX_INVOICE_B2B' : 'TAX_INVOICE_B2C') : billChoice;
  const isB2B = billType === 'TAX_INVOICE_B2B';
  // Optional; printed on the bill (Phase 4)
  const [customerAddress, setCustomerAddress] = useState<string>('');
  const [showMoreCustomer, setShowMoreCustomer] = useState<boolean>(false);
  const [customerPreviousDue, setCustomerPreviousDue] = useState<number>(0);
  // 0 = no limit
  const [customerCreditLimit, setCustomerCreditLimit] = useState<number>(0);
  const [isWalkIn, setIsWalkIn] = useState<boolean>(true);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
  const [isNewCustomerModalOpen, setIsNewCustomerModalOpen] = useState<boolean>(false);

  // New Customer Form state
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustLimit, setNewCustLimit] = useState(0);
  const [newCustAddress, setNewCustAddress] = useState('');

  // Search customer hook
  const {data: customerSuggestions} = useCustomerSearch(
    PANEL,
    customerSearchQuery,
  );

  // Opened with ?phone=: select that customer once the search returns
  const autoPickPhone = useRef(initialPhone);
  useEffect(() => {
    const match =
      autoPickPhone.current &&
      customerSuggestions?.find((c) => c.phone === autoPickPhone.current);
    if (match) {
      autoPickPhone.current = '';
      handleSelectCustomer(match);
    }
  }, [customerSuggestions]);

  // Items State
  const [lines, setLines] = useState<PosLineItem[]>([]);
  const [itemSearch, setItemSearch] = useState<string>('');
  const [showItemSuggestions, setShowItemSuggestions] = useState<boolean>(false);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState<number>(0);

  // Bill level discount
  const [billDiscount, setBillDiscount] = useState<number>(0);
  const [billDiscountType, setBillDiscountType] = useState<'fixed' | 'percent'>('fixed');

  // Payment State
  const [cashAmount, setCashAmount] = useState<number>(0);
  const [upiAmount, setUpiAmount] = useState<number>(0);
  const [cardAmount, setCardAmount] = useState<number>(0);
  const [creditAmount, setCreditAmount] = useState<number>(0);

  const [upiRef, setUpiRef] = useState<string>('');
  const [cardLast4, setCardLast4] = useState<string>('');
  // The company's default credit days (P4-08) until a customer's own are picked
  const rules = useCompanyRules('shop-admin').data;
  const defaultCreditDays = rules?.defaultCreditDays ?? 15;
  // The owner's billing switches (Company Profile → Settings → Billing)
  const discountOn = rules?.allowBillDiscount ?? true;
  const creditOn = rules?.allowCreditSales ?? false;
  const isOwner = user?.role === 'ADMIN';
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [creditDays, setCreditDays] = useState<number>(15);
  useEffect(() => setCreditDays(defaultCreditDays), [defaultCreditDays]);

  // Held Bills State
  const [heldBills, setHeldBills] = useState<HeldBill[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(HELD_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [showHeldModal, setShowHeldModal] = useState<boolean>(false);

  // Success modal
  const [lastCreatedBill, setLastCreatedBill] = useState<any | null>(null);

  // References for keyboard navigation
  const searchInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);

  // Inventory data for search & quick pick
  const {data: inventoryData, isFetching: isInventoryLoading} = useInventory(
    PANEL,
    {
      view: 'variant',
      limit: 30,
      search: itemSearch.trim() || undefined,
    },
  );

  // Held bills live in localStorage so they survive closing the tab
  useEffect(() => {
    try {
      localStorage.setItem(HELD_KEY, JSON.stringify(heldBills));
    } catch {
      // storage blocked or full: held bills stay in memory for this session
    }
  }, [heldBills]);

  // Switched off by the owner: no discount, no credit on this bill
  useEffect(() => {
    if (!discountOn) {
      setBillDiscount(0);
      setLines((prev) =>
        prev.some((l) => l.discount)
          ? prev.map((l) => ({...l, discount: 0}))
          : prev,
      );
    }
  }, [discountOn]);
  useEffect(() => {
    if (!creditOn) setCreditAmount(0);
  }, [creditOn]);

  // Filtered inventory suggestions
  const inventorySuggestions = useMemo(() => {
    return inventoryData?.items ?? [];
  }, [inventoryData]);

  // Quick tiles: the first items in stock
  const quickCatalogItems = useMemo(() => inventorySuggestions.slice(0, 8), [inventorySuggestions]);

  // Add Item to Lines
  const handleAddItem = useCallback((invItem: any) => {
    const variantId = invItem.variantId ?? invItem.variant?.id ?? invItem.id;
    const existingIndex = lines.findIndex((l) => l.variantId === variantId);

    if (existingIndex > -1) {
      setLines((prev) =>
        prev.map((item, idx) =>
          idx === existingIndex
            ? {...item, quantity: item.quantity + 1}
            : item,
        ),
      );
    } else {
      const newLine: PosLineItem = {
        id: `line-${Date.now()}-${Math.random()}`,
        variantId,
        productId: invItem.productId ?? invItem.product?.id ?? '',
        productName: invItem.product?.name ?? 'Item',
        sku:
          invItem.variant?.sku ??
          invItem.variant?.variantSku ??
          invItem.sku ??
          'SKU',
        variantName: invItem.variant?.variantName ?? invItem.variantName ?? 'Std',
        finish: invItem.variant?.finish ?? invItem.finish ?? 'N/A',
        finishHex: invItem.variant?.finishHex ?? invItem.finishHex,
        // No made-up code: a product without HSN shows "—" until it is set
        hsn: invItem.product?.hsnCode || '—',
        mrp: Number(invItem.variant?.mrp ?? invItem.product?.mrp ?? invItem.mrp ?? 0),
        retailRate: Number(
          invItem.variant?.sellingPrice ?? invItem.sellingPrice ?? invItem.variant?.mrp ?? 0,
        ),
        wholesaleRate: Number(
          invItem.variant?.wholesalePrice ??
            invItem.variant?.sellingPrice ??
            invItem.sellingPrice ??
            invItem.variant?.mrp ??
            0,
        ),
        rate: Number(
          (saleType === 'WHOLESALE' ? invItem.variant?.wholesalePrice : undefined) ??
            invItem.variant?.sellingPrice ??
            invItem.sellingPrice ??
            invItem.variant?.mrp ??
            0,
        ),
        quantity: 1,
        discount: 0,
        taxRate: Number(invItem.product?.taxRate ?? invItem.taxRate ?? 5),
        stockAvailable: Number(invItem.availableStock ?? 99),
      };
      setLines((prev) => [...prev, newLine]);
    }

    setItemSearch('');
    setShowItemSuggestions(false);
  }, [lines, saleType]);

  /** Retail <-> wholesale: every line takes the matching price */
  const changeSaleType = (next: 'RETAIL' | 'WHOLESALE') => {
    setSaleType(next);
    setLines((prev) =>
      prev.map((l) => {
        const r = next === 'WHOLESALE' ? l.wholesaleRate : l.retailRate;
        return r !== undefined ? {...l, rate: r} : l;
      }),
    );
  };

  // Billing a quotation: its items, prices and customer, once
  const {data: quoteDraft, error: quoteError} = useQuotationBillDraft(linkedQuotation);
  const quoteLoaded = useRef('');
  useEffect(() => {
    if (!quoteDraft || quoteLoaded.current === quoteDraft.quotationId) return;
    quoteLoaded.current = quoteDraft.quotationId;
    setQuotationRef({id: quoteDraft.quotationId, number: quoteDraft.quotationNumber});
    setSaleType(quoteDraft.saleType);
    setCustomerName(quoteDraft.customerName);
    setCustomerPhone(quoteDraft.customerPhone);
    setCustomerSearchQuery(quoteDraft.customerPhone);
    setIsWalkIn(false);
    if (quoteDraft.customerGstin) {
      setCustomerGSTIN(quoteDraft.customerGstin);
      setBillType('TAX_INVOICE_B2B');
    }
    setLines(
      quoteDraft.items.map((i, idx) => ({
        id: `q-${idx}-${i.variantId}`,
        variantId: i.variantId,
        productId: i.productId,
        productName: i.name,
        sku: '',
        variantName: i.variantName,
        finish: i.finish,
        hsn: '—',
        mrp: i.unitPrice,
        rate: i.unitPrice,
        retailRate: i.unitPrice,
        wholesaleRate: i.unitPrice,
        quantity: i.quantity,
        discount: 0,
        taxRate: 18,
        stockAvailable: 99,
      })),
    );
    if (quoteDraft.customLines.length) {
      toast(
        `${quoteDraft.customLines.length} custom line(s) of the quotation are not in the catalog: add them as products to bill them.`,
        {icon: 'ℹ️', duration: 6000},
      );
    }
  }, [quoteDraft]);
  useEffect(() => {
    if (quoteError) toast.error(getErrorMessage(quoteError, 'This quotation cannot be billed'));
  }, [quoteError]);

  // Line item modifications
  const handleUpdateQty = (lineId: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.id === lineId) {
            const nextQty = l.quantity + delta;
            return nextQty > 0 ? {...l, quantity: nextQty} : null;
          }
          return l;
        })
        .filter(Boolean) as PosLineItem[],
    );
  };

  const handleSetQty = (lineId: string, qty: number) => {
    const cleanQty = Math.max(1, Math.floor(qty || 1));
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? {...l, quantity: cleanQty} : l)),
    );
  };

  const handleUpdateRate = (lineId: string, rate: number) => {
    const cleanRate = Math.max(0, rate);
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? {...l, rate: cleanRate} : l)),
    );
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  // Calculations
  const totals = useMemo(() => {
    // What the customer pays does not depend on the GST rate (tag prices
    // include GST), so it is worked out here like the server does: the bill
    // discount is shared over the lines and the total is rounded to the rupee.
    // The GST rate and split of each line come from the server's preview.
    let grossMRP = 0;
    let itemsValue = 0;
    let totalPcs = 0;
    const nets = lines.map((l) => {
      grossMRP += round2(l.mrp * l.quantity);
      totalPcs += l.quantity;
      const net = round2(l.rate * l.quantity - (l.discount || 0));
      itemsValue += net;
      return net;
    });
    itemsValue = round2(itemsValue);

    const calculatedBillDiscount = Math.min(
      itemsValue,
      billDiscountType === 'percent' ? round2((itemsValue * billDiscount) / 100) : round2(billDiscount),
    );

    let shared = 0;
    let exact = 0;
    const linePays: number[] = [];
    lines.forEach((_l, i) => {
      const share =
        i === lines.length - 1
          ? round2(calculatedBillDiscount - shared)
          : itemsValue
            ? round2((calculatedBillDiscount * nets[i]) / itemsValue)
            : 0;
      shared = round2(shared + share);
      const pays = round2(nets[i] - share);
      exact += pays;
      linePays.push(pays);
    });
    exact = round2(exact);

    const roundedNet = Math.round(exact);
    const roundOff = round2(roundedNet - exact);

    return {
      grossMRP: round2(grossMRP),
      discountOnMRP: Math.max(0, round2(grossMRP - itemsValue)),
      billDiscountAmount: calculatedBillDiscount,
      linePays,
      roundOff,
      net: roundedNet,
      totalPcs,
      linesCount: lines.length,
    };
  }, [lines, billDiscount, billDiscountType]);

  // The server's GST per line and its CGST/SGST or IGST split (P4-03, D-18)
  const previewPayload = useMemo(() => {
    const priced = lines.filter((l) => l.variantId);
    if (!priced.length) return null;
    return {
      items: priced.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        unitPrice: l.rate,
        discount: l.discount || 0,
      })),
      discount: totals.billDiscountAmount,
      ...(billType !== 'ESTIMATE' ? {billType} : {}),
      // Only a complete GSTIN changes the place of supply; a half-typed one is left out
      ...(GSTIN_RE.test(customerGSTIN.trim().toUpperCase())
        ? {customerGstin: customerGSTIN.trim().toUpperCase()}
        : {}),
    };
  }, [lines, totals.billDiscountAmount, billType, customerGSTIN]);
  const {preview, pending: previewPending} = useSalesPreview(PANEL, previewPayload);
  const gst = preview?.taxBreakup;
  const lineRate = (variantId: string) =>
    preview?.lines.find((p) => p.variantId === variantId)?.taxRate;

  // Adjust default payment to Net when lines change
  useEffect(() => {
    if (lines.length > 0) {
      // If user hasn't explicitly split payment, default cash to net
      if (upiAmount === 0 && cardAmount === 0 && creditAmount === 0) {
        setCashAmount(totals.net);
      }
    } else {
      setCashAmount(0);
      setUpiAmount(0);
      setCardAmount(0);
      setCreditAmount(0);
    }
  }, [totals.net]);

  // Customer selection
  const handleSelectCustomer = (c: CustomerSuggestion) => {
    setCustomerName(c.name);
    setCustomerPhone(c.phone);
    setCustomerPreviousDue(c.previousDue || 0);
    setCustomerCreditLimit(c.creditLimit || 0);
    if (c.creditDays > 0) setCreditDays(c.creditDays);
    setCustomerGSTIN(c.gstin ?? '');
    setCustomerAddress(c.address ?? '');
    setIsWalkIn(false);
    setShowCustomerDropdown(false);
    setCustomerSearchQuery('');
  };

  const resetCustomer = () => {
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGSTIN('');
    setCustomerAddress('');
    setShowMoreCustomer(false);
    setCustomerPreviousDue(0);
    setCustomerCreditLimit(0);
    setCreditDays(defaultCreditDays);
    setIsWalkIn(true);
  };

  // Walk-in: no name, phone or address needed (the bill says "Walk-in customer")
  const handleWalkIn = () => {
    resetCustomer();
    setCreditAmount(0);
  };

  // Hold / Recall Bills
  const handleHoldBill = () => {
    if (lines.length === 0) {
      toast.error('Add items to hold bill');
      return;
    }

    const newHeld: HeldBill = {
      id: `held-${Date.now()}`,
      heldAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      customerName: customerName || (isWalkIn ? 'Walk-in' : 'Customer'),
      customerPhone,
      lines: [...lines],
      billDiscount,
      billDiscountType,
      billType,
      salesmanId: activeSalesmanId,
      customerGstin: customerGSTIN,
      customerAddress,
      previousDue: customerPreviousDue,
      creditLimit: customerCreditLimit,
      creditDays,
    };

    setHeldBills((prev) => [newHeld, ...prev]);
    toast.success('Bill held successfully [F8]');

    // Reset current
    setLines([]);
    setBillDiscount(0);
    resetCustomer();
  };

  const handleRecallBill = (bill: HeldBill) => {
    setLines(bill.lines);
    setBillDiscount(bill.billDiscount);
    setBillDiscountType(bill.billDiscountType);
    setBillType(bill.billType);
    setSalesmanId(bill.salesmanId);
    setCustomerName(bill.customerName);
    setCustomerPhone(bill.customerPhone);
    setCustomerGSTIN(bill.customerGstin ?? '');
    setCustomerAddress(bill.customerAddress ?? '');
    setCustomerPreviousDue(bill.previousDue ?? 0);
    setCustomerCreditLimit(bill.creditLimit ?? 0);
    setCreditDays(bill.creditDays ?? defaultCreditDays);
    setIsWalkIn(!bill.customerPhone && !bill.customerName);

    setHeldBills((prev) => prev.filter((b) => b.id !== bill.id));
    setShowHeldModal(false);
    toast.success('Held bill restored');
  };

  // Quick New Customer Submit
  const handleCreateCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCustName.trim();
    const mobile = newCustPhone.trim().replace(/^\+91/, '').trim();
    const err = nameError(name, 'Full Name', true) ?? phoneError(mobile, 'Customer Phone', true);
    if (err) {
      toast.error(err);
      return;
    }
    try {
      const {data: c} = await createCustomer.mutateAsync({
        name,
        mobile,
        customerType: 'Retail',
        creditLimit: newCustLimit || 0,
        address: newCustAddress.trim() || undefined,
      });
      setCustomerName(c.name);
      setCustomerPhone(c.mobile);
      setCustomerCreditLimit(c.creditLimit || 0);
      setCustomerPreviousDue(c.balanceDue || 0);
      setCustomerGSTIN(c.gstin ?? '');
      setCustomerAddress(c.address ?? '');
      setIsWalkIn(false);
      setIsNewCustomerModalOpen(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustLimit(0);
      setNewCustAddress('');
    } catch {
      // The hook shows the server error; nothing is attached
    }
  };

  // Estimate / quotation: print the cart only (no bill, no stock change)
  const handlePrintEstimate = () => {
    if (lines.length === 0) {
      toast.error('Add items to print an estimate');
      return;
    }
    if (previewPending || !gst) {
      toast.error('Working out GST… try again in a moment');
      return;
    }
    printSalesBill(
      {
        billNumber: 'ESTIMATE',
        billDate: new Date(),
        customerName: customerName.trim() || null,
        customerPhone: customerPhone.trim() || null,
        customerGstin: customerGSTIN.trim() || null,
        customerAddress: customerAddress.trim() || null,
        shop: dashboard?.shop
          ? {name: dashboard.shop.name, gstin: dashboard.shop.gstin}
          : null,
        salesman: salesmen.find((s) => s.id === activeSalesmanId) ?? null,
        createdBy: user ? {fullname: user.fullname} : null,
        items: lines.map((l, i) => ({
          productName: l.productName,
          variantSku: l.sku,
          variantName: l.variantName,
          finish: l.finish,
          quantity: l.quantity,
          unitPrice: l.rate,
          discount: l.discount,
          taxRate: lineRate(l.variantId) ?? l.taxRate,
          hsnCode: l.hsn !== '—' ? l.hsn : null,
          totalPrice: totals.linePays[i],
        })),
        subtotal: gst?.taxable ?? 0,
        taxAmount: gst?.tax ?? 0,
        taxBreakup: gst ?? null,
        discount: totals.billDiscountAmount,
        roundOff: totals.roundOff,
        totalAmount: totals.net,
        pricesIncludeTax: true,
      },
      {estimate: true},
    );
  };

  // Save / Confirm Bill
  const handleCompleteBill = async (status: 'DRAFT' | 'CONFIRMED' = 'CONFIRMED') => {
    if (billType === 'ESTIMATE') return; // estimates are printed, never saved
    if (lines.length === 0) {
      toast.error('Cannot create an empty bill');
      return;
    }

    if (lines.some((l) => !l.variantId)) {
      toast.error('Pick every item from stock before saving the bill');
      return;
    }

    const totalTendered = round2(
      cashAmount + upiAmount + cardAmount + creditAmount,
    );

    if (status === 'CONFIRMED' && totalTendered < totals.net) {
      toast.error(
        creditOn
          ? `Short by ${inr(totals.net - totalTendered)}. Enter payments or mark credit.`
          : `Short by ${inr(totals.net - totalTendered)}. Take the full amount by cash, UPI or card.`,
      );
      return;
    }

    if (creditAmount > 0 && isWalkIn && !customerPhone.trim()) {
      toast.error('Customer phone number is required to extend credit');
      return;
    }
    const phoneErr = phoneError(customerPhone, 'Customer Phone');
    if (phoneErr) {
      toast.error(phoneErr);
      return;
    }

    if (creditAmount > 0 && overCreditLimit) {
      toast.error(
        `${customerName || 'Customer'}'s due would become ${inr(newDueTotal)}, over the ${inr(customerCreditLimit)} credit limit`,
      );
      return;
    }

    const gstin = customerGSTIN.trim();
    if (gstin && !GSTIN_RE.test(gstin)) {
      toast.error('Enter a valid 15-character GSTIN (e.g. 27ABCDE1234F1Z5)');
      return;
    }

    const payments: NonNullable<BillPayload['payments']> = [];
    let netCash = cashAmount;
    if (changeToReturn > 0) {
      netCash = Math.max(0, round2(cashAmount - changeToReturn));
    }
    if (netCash > 0) payments.push({mode: 'CASH', amount: netCash});
    if (upiAmount > 0) {
      payments.push({
        mode: 'UPI',
        amount: upiAmount,
        reference: upiRef.trim() || undefined,
      });
    }
    if (cardAmount > 0) {
      payments.push({
        mode: 'CARD',
        amount: cardAmount,
        reference: cardLast4.trim() || undefined,
      });
    }

    // Primary payment method
    let primaryMethod: PaymentMethod = 'CASH';
    if (upiAmount > cashAmount && upiAmount >= cardAmount) primaryMethod = 'UPI';
    if (cardAmount > cashAmount && cardAmount > upiAmount) primaryMethod = 'CARD';

    // Due date if credit given
    let calculatedDueDate: string | undefined = undefined;
    if (creditAmount > 0) {
      const d = new Date();
      d.setDate(d.getDate() + creditDays);
      calculatedDueDate = format(d, 'yyyy-MM-dd');
    }

    const payload: BillPayload = {
      status,
      billType,
      saleType,
      quotationId: quotationRef?.id,
      customerGstin: gstin || undefined,
      salesmanId: activeSalesmanId || undefined,
      discount: totals.billDiscountAmount,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      customerAddress: customerAddress.trim() || undefined,
      // Fully on credit: nothing received, so the server records the whole total as due
      paymentMethod: payments.length === 0 && creditAmount > 0 ? 'CREDIT' : primaryMethod,
      payments:
        payments.length > 0 || creditAmount > 0
          ? payments
          : [{mode: 'CASH', amount: totals.net}],
      dueDate: calculatedDueDate,
      items: lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        taxRate: l.taxRate,
        unitPrice: l.rate,
        discount: l.discount,
      })),
      notes:
        changeToReturn > 0
          ? `Tendered: ${inr(cashAmount)} | Change: ${inr(changeToReturn)}`
          : '',
    };

    try {
      const res = await save.mutateAsync({data: payload});
      setLastCreatedBill(res?.data || res);
      toast.success(
        status === 'CONFIRMED'
          ? `Bill saved & stock deducted! #${res?.data?.billNumber || ''}`
          : 'Draft bill saved successfully',
      );

      // Reset POS for next customer
      setLines([]);
      setQuotationRef(null);
      resetCustomer();
      setCashAmount(0);
      setUpiAmount(0);
      setCardAmount(0);
      setCreditAmount(0);
      setBillDiscount(0);
      setUpiRef('');
      setCardLast4('');
    } catch {
      // Error handled by query hook toast
    }
  };

  // Calculated Due Note
  const newDueTotal = round2(customerPreviousDue + creditAmount);
  const overCreditLimit =
    customerCreditLimit > 0 && newDueTotal > customerCreditLimit;
  const changeToReturn = Math.max(
    0,
    round2(cashAmount + upiAmount + cardAmount + creditAmount - totals.net),
  );

  // ---- Keyboard (Phase 4): the whole bill can be made without the mouse ----
  const clearBill = (ask = true) => {
    if (ask && lines.length > 0 && !confirm('Clear all items on this bill?')) return;
    setLines([]);
    setCashAmount(0);
    setUpiAmount(0);
    setCardAmount(0);
    setCreditAmount(0);
    setBillDiscount(0);
    setQuotationRef(null);
    resetCustomer();
    searchInputRef.current?.focus();
  };
  const leavePos = () => {
    if (lines.length > 0 && !confirm('Leave this bill? Its items are not saved (hold it with F8 to keep them).')) return;
    navigate({to: '/shop-admin/sales-bills'});
  };
  const lastLine = lines[lines.length - 1];
  const focusLastQty = () => {
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-pos-qty]');
    const el = inputs[inputs.length - 1];
    el?.focus();
    el?.select();
  };
  const focusField = (el: HTMLInputElement | null) => {
    el?.focus();
    el?.select();
  };
  const anyModal =
    isNewCustomerModalOpen || showHeldModal || !!lastCreatedBill || showHelp || showSettings;
  const onMain = !anyModal;
  const shortcuts: Shortcut[] = [
    {key: 'F1', label: 'Search / scan an item', run: () => focusField(searchInputRef.current), when: onMain},
    {key: 'F2', label: 'Customer phone', run: () => focusField(phoneInputRef.current), when: onMain},
    {key: 'F3', label: 'Walk-in customer', run: handleWalkIn, when: onMain},
    {key: 'F4', label: 'Quantity of the last item', run: focusLastQty, when: onMain && lines.length > 0},
    {
      key: 'F6',
      label: 'Bill discount',
      run: () => focusField(discountInputRef.current),
      when: onMain && discountOn,
      hidden: !discountOn,
    },
    {key: 'F7', label: 'Cash received', run: () => focusField(cashInputRef.current), when: onMain},
    {key: 'F8', label: 'Hold this bill', run: handleHoldBill, when: onMain},
    {key: 'F9', label: 'Held bills', run: () => setShowHeldModal(true), when: onMain},
    {
      key: 'F10',
      label: isEstimate ? 'Print estimate' : 'Save & complete bill',
      run: () => (isEstimate ? handlePrintEstimate() : handleCompleteBill('CONFIRMED')),
      when: onMain && !save.isPending && lines.length > 0,
    },
    {
      key: 'Enter',
      ctrl: true,
      label: isEstimate ? 'Print estimate' : 'Save & complete bill',
      run: () => (isEstimate ? handlePrintEstimate() : handleCompleteBill('CONFIRMED')),
      when: onMain && !save.isPending && lines.length > 0,
      hidden: true,
    },
    {
      key: 's',
      ctrl: true,
      label: 'Save as draft',
      run: () => handleCompleteBill('DRAFT'),
      when: onMain && !isEstimate && !save.isPending && lines.length > 0,
    },
    {key: 'n', alt: true, label: 'New customer', run: () => setIsNewCustomerModalOpen(true), when: onMain},
    {key: 'c', alt: true, label: 'Clear the bill', run: () => clearBill(), when: onMain},
    {
      key: '+',
      label: 'Last item: one more',
      run: () => lastLine && handleUpdateQty(lastLine.id, 1),
      when: onMain && !!lastLine,
    },
    {
      key: '-',
      label: 'Last item: one less',
      run: () => lastLine && handleUpdateQty(lastLine.id, -1),
      when: onMain && !!lastLine,
    },
    {
      key: 'Delete',
      label: 'Remove the last item',
      run: () => lastLine && handleRemoveLine(lastLine.id),
      when: onMain && !!lastLine,
    },
    {key: '?', label: 'Show these shortcuts', run: () => setShowHelp(true), when: onMain},
    {
      key: 'Escape',
      keys: 'Esc',
      label: 'Leave the box / back to sales bills',
      inInputs: true,
      run: (e) => {
        if (isTyping(e.target)) (e.target as HTMLElement).blur();
        else leavePos();
      },
      when: onMain && !showItemSuggestions && !showCustomerDropdown,
    },
    // Pop-ups: Esc closes them; after a bill, Enter prints and N starts the next one
    {
      key: 'Escape',
      label: 'Close',
      inInputs: true,
      run: () => {
        setIsNewCustomerModalOpen(false);
        setShowHeldModal(false);
        setShowSettings(false);
      },
      when: isNewCustomerModalOpen || showHeldModal || showSettings,
      hidden: true,
    },
    {
      key: 'Enter',
      label: 'Print receipt',
      run: () => lastCreatedBill && printSalesBill(lastCreatedBill),
      when: !!lastCreatedBill,
      hidden: true,
    },
    {
      key: 'n',
      label: 'Next bill',
      run: () => {
        setLastCreatedBill(null);
        setTimeout(() => searchInputRef.current?.focus(), 0);
      },
      when: !!lastCreatedBill,
      hidden: true,
    },
    {
      key: 'Escape',
      label: 'Next bill',
      run: () => {
        setLastCreatedBill(null);
        setTimeout(() => searchInputRef.current?.focus(), 0);
      },
      when: !!lastCreatedBill,
      hidden: true,
    },
  ];
  useShortcuts(shortcuts);
  // Ready to scan as soon as the screen opens
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const shopHeaderInfo = useMemo(() => {
    const shift = dashboard?.counter?.openedAt
      ? `Shift opened ${new Date(dashboard.counter.openedAt).toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit'})}`
      : 'Counter not open';
    return [dashboard?.shop?.name, dashboard?.shop?.branchName, shift].filter(Boolean).join(' · ');
  }, [dashboard]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#FAF8F5] text-espresso font-sans">
      {/* 1. TOP BAR: full screen, no sidebar (Phase 4) */}
      <div className="border-b border-ivory-300 bg-white px-3 md:px-5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={leavePos}
              title="Back to sales bills (Esc)"
              className="inline-flex items-center gap-1.5 rounded-md border border-ivory-300 px-2.5 py-1.5 text-xs font-semibold text-espresso hover:bg-ivory-100"
            >
              <ArrowLeft size={14} /> Back
              <kbd className="ml-1 hidden rounded border border-ivory-300 bg-ivory-50 px-1 font-mono text-[10px] text-outline sm:inline">
                Esc
              </kbd>
            </button>
            <div>
              <h1 className="font-serif text-xl font-bold leading-tight tracking-tight text-burgundy">
                {quotationRef ? `Bill quotation ${quotationRef.number}` : saleType === 'WHOLESALE' ? 'New wholesale bill' : 'New bill'}
              </h1>
              <p className="text-[11px] font-medium text-outline">{shopHeaderInfo}</p>
            </div>
          </div>

          {/* Retail / Wholesale, Type, Salesman, Hold Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-md border border-ivory-300 bg-white p-0.5 shadow-1" role="group" aria-label="Sale type">
              {(['RETAIL', 'WHOLESALE'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => changeSaleType(t)}
                  aria-pressed={saleType === t}
                  className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                    saleType === t ? 'bg-walnut text-white' : 'text-on-surface-variant hover:bg-ivory-100'
                  }`}
                >
                  {t === 'RETAIL' ? 'Retail' : 'Wholesale'}
                </button>
              ))}
            </div>
            {/* TYPE Dropdown */}
            <div className="flex items-center bg-white border border-ivory-300 rounded px-2.5 py-1.5 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-outline mr-2">
                TYPE
              </span>
              <select
                value={billChoice}
                onChange={(e) => setBillChoice(e.target.value as BillChoice)}
                title={billChoice === 'TAX_INVOICE' ? (isB2B ? 'B2B: GSTIN filled in' : 'B2C: no customer GSTIN') : undefined}
                className="text-xs font-medium text-espresso bg-transparent focus:outline-none cursor-pointer pr-1"
              >
                {BILL_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              {billChoice === 'TAX_INVOICE' && (
                <span className="ml-1 rounded bg-ivory-100 px-1.5 py-0.5 text-[10px] font-bold text-outline">
                  {isB2B ? 'B2B' : 'B2C'}
                </span>
              )}
            </div>

            {/* SALESMAN Dropdown */}
            <div className="flex items-center bg-white border border-ivory-300 rounded px-2.5 py-1.5 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-outline mr-2">
                SALESMAN
              </span>
              <select
                value={activeSalesmanId}
                onChange={(e) => setSalesmanId(e.target.value)}
                className="text-xs font-medium text-espresso bg-transparent focus:outline-none cursor-pointer pr-1"
              >
                {salesmen.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullname}
                  </option>
                ))}
              </select>
            </div>

            {/* HOLD Button */}
            <button
              type="button"
              onClick={handleHoldBill}
              title="Hold current bill (F8)"
              className="flex items-center gap-1.5 border border-burgundy/40 text-burgundy hover:bg-burgundy/5 rounded px-3 py-1.5 text-xs font-semibold tracking-wide transition-colors"
            >
              <span>HOLD</span>
              <span className="text-[10px] bg-burgundy/10 px-1 rounded font-mono text-burgundy">
                F8
              </span>
            </button>

            {/* HELD List Button */}
            <button
              type="button"
              onClick={() => setShowHeldModal(true)}
              className="flex items-center gap-1.5 border border-ivory-300 bg-white hover:bg-ivory-100 rounded px-3 py-1.5 text-xs font-semibold text-espresso transition-colors shadow-2xs"
            >
              <span>HELD</span>
              <span className="text-xs text-outline font-semibold">
                ({heldBills.length})
              </span>
              <span className="text-[10px] bg-ivory-100 px-1 rounded font-mono text-outline">F9</span>
            </button>

            {isOwner && (
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                title="Billing settings: discount and credit"
                aria-label="Billing settings"
                className="rounded-md border border-ivory-300 bg-white p-1.5 text-outline hover:bg-ivory-100 hover:text-espresso"
              >
                <Settings2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              title="Keyboard shortcuts (?)"
              className="inline-flex items-center gap-1.5 rounded-md border border-ivory-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-espresso hover:bg-ivory-100"
            >
              <Keyboard size={15} /> Shortcuts
            </button>
          </div>
        </div>
      </div>

      {/* 2. MAIN 2-COLUMN WORKSPACE */}
      <div className="flex flex-col lg:flex-row flex-1 overflow-hidden">
        {/* LEFT COLUMN: Catalog Search, Quick Pick & Items Table */}
        <div className="flex-1 flex flex-col p-4 md:p-6 overflow-y-auto">
          {/* SEARCH BAR (Barcode / Item Search) */}
          <div className="relative mb-3.5">
            <div className="flex items-center border border-ivory-300 rounded-lg bg-white shadow-2xs px-3.5 py-2.5 focus-within:border-burgundy focus-within:ring-1 focus-within:ring-burgundy transition-all">
              <span className="text-outline font-mono text-xs tracking-tighter mr-2.5 select-none opacity-80">
                |||||||
              </span>
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Scan barcode, or type item name / code / size..."
                value={itemSearch}
                onFocus={() => setShowItemSuggestions(true)}
                onChange={(e) => {
                  setItemSearch(e.target.value);
                  setShowItemSuggestions(true);
                  setSelectedSuggestionIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedSuggestionIndex((prev) =>
                      Math.min(prev + 1, (inventorySuggestions.length || 1) - 1),
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedSuggestionIndex((prev) => Math.max(prev - 1, 0));
                  } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    if (inventorySuggestions.length > 0) {
                      handleAddItem(inventorySuggestions[selectedSuggestionIndex] || inventorySuggestions[0]);
                    }
                  } else if (e.key === 'Escape') {
                    setShowItemSuggestions(false);
                  }
                }}
                className="w-full text-sm font-medium text-espresso placeholder-outline/70 focus:outline-none bg-transparent"
              />
              {itemSearch && (
                <button
                  type="button"
                  onClick={() => setItemSearch('')}
                  className="p-1 text-outline hover:text-espresso"
                >
                  <X size={14} />
                </button>
              )}
              <span className="ml-2 text-[10px] font-mono font-semibold bg-ivory-200 text-outline px-1.5 py-0.5 rounded border border-ivory-300">
                F1
              </span>
            </div>

            {/* Real-time search dropdown suggestions */}
            {showItemSuggestions && itemSearch.trim().length > 0 && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setShowItemSuggestions(false)}
                />
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-ivory-300 rounded-lg shadow-xl z-40 max-h-72 overflow-y-auto divide-y divide-ivory-200">
                  {isInventoryLoading && (
                    <div className="p-3 text-xs text-outline text-center">
                      Searching catalog…
                    </div>
                  )}
                  {!isInventoryLoading && inventorySuggestions.length === 0 && (
                    <div className="p-4 text-center">
                      <p className="text-xs font-semibold text-espresso">
                        No product matches "{itemSearch}"
                      </p>
                      <p className="text-[11px] text-outline mt-0.5">
                        Try typing another SKU, product name, or barcode
                      </p>
                    </div>
                  )}
                  {inventorySuggestions.map((item: any, idx: number) => {
                    const isSelected = idx === selectedSuggestionIndex;
                    const stock = Number(item.availableStock ?? 0);
                    const isOutOfStock = stock <= 0;

                    return (
                      <div
                        key={item.variantId || idx}
                        onClick={() => {
                          handleAddItem(item);
                        }}
                        className={`p-3 flex items-center justify-between cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-burgundy/5'
                            : 'hover:bg-ivory-50'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          {item.variant?.finishHex ? (
                            <span
                              className="w-4 h-4 rounded-full border border-black/20 shrink-0"
                              style={{backgroundColor: item.variant.finishHex}}
                            />
                          ) : (
                            <Package size={16} className="text-outline shrink-0" />
                          )}
                          <div>
                            <p className="text-xs font-bold text-espresso">
                              {item.product?.name}
                            </p>
                            <p className="text-[11px] text-outline">
                              {item.variant?.variantName} / {item.variant?.finish} · SKU:{' '}
                              <span className="font-mono font-semibold">
                                {item.variant?.sku}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="text-right">
                          <p className="text-xs font-bold text-burgundy">
                            {inr(item.variant?.sellingPrice || 0)}
                          </p>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              isOutOfStock
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {stock} in stock
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* QUICK SUGGESTION CARDS / CHIPS */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 mb-4">
            {quickCatalogItems.map((qItem: any, idx: number) => {
              const name = qItem.product?.name || 'Item';
              const price = qItem.variant?.sellingPrice || qItem.sellingPrice || 0;
              const stock = qItem.availableStock ?? 0;

              return (
                <button
                  key={qItem.variantId || idx}
                  type="button"
                  onClick={() => handleAddItem(qItem)}
                  className="flex flex-col text-left p-2.5 bg-white border border-ivory-300 hover:border-burgundy rounded-lg transition-all shadow-2xs hover:shadow-xs group"
                >
                  <span className="text-xs font-bold text-espresso truncate group-hover:text-burgundy">
                    {name}
                  </span>
                  <span className="text-[11px] text-outline font-medium mt-0.5">
                    {inr(price)} · {stock > 0 ? `${stock} pcs` : '--'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 3. ITEMS TABLE */}
          <div className="flex-1 bg-white border border-ivory-300 rounded-lg shadow-2xs flex flex-col overflow-hidden min-h-[300px]">
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-ivory-300 bg-[#FAF8F5] text-outline uppercase font-semibold text-[11px] tracking-wider">
                    <th className="py-2.5 px-3 w-8 text-center">#</th>
                    <th className="py-2.5 px-4 min-w-[200px]">ITEM</th>
                    <th className="py-2.5 px-4 text-center min-w-[140px]">
                      <span className="inline-block border-b-2 border-burgundy text-burgundy font-bold pb-0.5 px-1">
                        SIZE / COLOUR
                      </span>
                    </th>
                    <th className="py-2.5 px-3 text-center w-20">HSN</th>
                    <th className="py-2.5 px-3 text-right w-24">MRP</th>
                    <th className="py-2.5 px-3 text-right w-24">RATE</th>
                    <th className="py-2.5 px-4 text-center w-28">QTY</th>
                    <th className="py-2.5 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-200">
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center text-outline">
                        <Package size={32} className="mx-auto mb-2 opacity-30" />
                        <p className="text-sm font-medium text-espresso">
                          No items in bill
                        </p>
                        <p className="text-xs mt-1 text-outline">
                          Scan barcode above or select a product to begin
                        </p>
                      </td>
                    </tr>
                  ) : (
                    lines.map((item, idx) => (
                      <tr
                        key={item.id}
                        className="hover:bg-ivory-50/60 transition-colors group"
                      >
                        {/* # */}
                        <td className="py-3 px-3 text-center text-outline font-medium">
                          {idx + 1}
                        </td>

                        {/* Item Name & Barcode */}
                        <td className="py-3 px-4">
                          <p className="font-bold text-espresso text-[13px] leading-tight">
                            {item.productName}
                          </p>
                          <p className="font-mono text-[11px] text-outline mt-0.5 tracking-tight">
                            {item.sku}
                          </p>
                        </td>

                        {/* Size / Colour */}
                        <td className="py-3 px-4 text-center">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-ivory-300 bg-ivory-50 text-xs font-semibold text-espresso">
                            {item.finishHex && (
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                                style={{backgroundColor: item.finishHex}}
                              />
                            )}
                            <span>
                              {item.variantName} / {item.finish}
                            </span>
                          </span>
                        </td>

                        {/* HSN */}
                        <td className="py-3 px-3 text-center font-mono text-xs text-outline">
                          {item.hsn}
                        </td>

                        {/* MRP */}
                        <td className="py-3 px-3 text-right font-medium text-outline text-xs">
                          {inr(item.mrp)}
                        </td>

                        {/* Rate (Editable) */}
                        <td className="py-3 px-3 text-right">
                          {!discountOn ? (
                            <span className="font-bold text-espresso text-xs" title="Rates are fixed: discounts are off">
                              {inr(item.rate)}
                            </span>
                          ) : (
                          <div className="inline-flex items-center justify-end">
                            <span className="text-outline text-xs mr-0.5">₹</span>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={item.rate}
                              onChange={(e) =>
                                handleUpdateRate(item.id, parseFloat(e.target.value) || 0)
                              }
                              className="w-16 text-right font-bold text-espresso text-xs bg-transparent border-b border-dashed border-ivory-300 hover:border-burgundy focus:border-burgundy focus:outline-none"
                            />
                          </div>
                          )}
                        </td>

                        {/* QTY Stepper */}
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center border border-ivory-300 rounded bg-white shadow-2xs">
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(item.id, -1)}
                              className="px-2 py-1 text-outline hover:text-burgundy hover:bg-ivory-100 transition-colors"
                            >
                              <Minus size={12} />
                            </button>
                            <input
                              data-pos-qty
                              type="number"
                              min={1}
                              onKeyDown={(e) => {
                                // Enter: back to the item search for the next scan
                                if (e.key === 'Enter' && !e.ctrlKey) {
                                  e.preventDefault();
                                  searchInputRef.current?.focus();
                                }
                              }}
                              value={item.quantity}
                              onChange={(e) =>
                                handleSetQty(item.id, parseInt(e.target.value) || 1)
                              }
                              className="w-8 text-center text-xs font-bold text-espresso focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(item.id, 1)}
                              className="px-2 py-1 text-outline hover:text-burgundy hover:bg-ivory-100 transition-colors"
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        </td>

                        {/* Remove */}
                        <td className="py-3 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(item.id)}
                            className="p-1 text-outline/50 hover:text-rose-600 transition-colors"
                            title="Remove line"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* TABLE FOOTER SUMMARY & SHORTCUTS */}
            <div className="border-t border-ivory-300 bg-[#FAF8F5] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-outline font-medium">
                <span className="font-bold text-espresso">
                  {totals.linesCount} {totals.linesCount === 1 ? 'item' : 'items'}
                </span>
                {' · '}
                <span className="font-bold text-espresso">
                  {totals.totalPcs} pcs
                </span>
                {totals.discountOnMRP > 0 && (
                  <>
                    {' · '}
                    <span className="text-emerald-700 font-semibold">
                      customer saves {inr(totals.discountOnMRP)} on MRP
                    </span>
                  </>
                )}
              </div>

              {/* The most used keys; ? lists them all */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-outline font-medium select-none">
                {[
                  ['F4', 'qty'],
                  ['+ / −', 'last item'],
                  ...(discountOn ? [['F6', 'discount']] : []),
                  ['Del', 'remove last'],
                  ['F10', 'save'],
                  ['?', 'all keys'],
                ].map(([k, label]) => (
                  <span key={k} className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded border border-ivory-300 bg-white font-mono text-[10px]">
                      {k}
                    </kbd>{' '}
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Customer, Summary & Payment Panel */}
        <div className="w-full lg:w-[380px] bg-white border-l border-ivory-300 flex flex-col p-4 md:p-5 overflow-y-auto">
          {/* CUSTOMER: walk-in by default; phone, name and address are optional (Phase 4) */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-outline">
                CUSTOMER <span className="normal-case font-medium tracking-normal">(optional)</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleWalkIn}
                  title="Walk-in customer (F3)"
                  className={`px-2.5 py-1 rounded border text-[11px] font-bold tracking-wider uppercase transition-colors ${
                    isWalkIn
                      ? 'border-burgundy bg-burgundy/10 text-burgundy'
                      : 'border-ivory-300 bg-white text-espresso hover:bg-ivory-100'
                  }`}
                >
                  Walk-in <span className="font-mono text-[10px] opacity-70">F3</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsNewCustomerModalOpen(true)}
                  title="Save a new customer (Alt+N)"
                  className="text-xs font-bold text-burgundy hover:underline flex items-center gap-1 px-1"
                >
                  <UserPlus size={13} /> NEW
                </button>
              </div>
            </div>

            {/* Phone: finds a saved customer as you type */}
            <div className="relative mb-2">
              <div className="flex items-center border border-ivory-300 rounded px-2.5 py-1.5 bg-[#FAF8F5] focus-within:bg-white focus-within:border-burgundy transition-all">
                <span className="text-xs font-medium text-outline mr-1.5">+91</span>
                <input
                  ref={phoneInputRef}
                  type="text"
                  placeholder="Mobile number (F2)"
                  value={customerPhone}
                  {...phoneInputProps}
                  onChange={(e) => {
                    const v = toPhone(e.target.value);
                    setCustomerPhone(v);
                    setCustomerSearchQuery(v);
                    setShowCustomerDropdown(v.length >= 2);
                    if (v) setIsWalkIn(false);
                    else if (!customerName.trim()) setIsWalkIn(true);
                  }}
                  onFocus={() => {
                    if (customerPhone.trim().length >= 2) setShowCustomerDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setShowCustomerDropdown(false);
                    if (e.key === 'Enter' && customerSuggestions?.length && showCustomerDropdown) {
                      e.preventDefault();
                      handleSelectCustomer(customerSuggestions[0]);
                    }
                  }}
                  className="w-full text-xs font-bold text-espresso bg-transparent focus:outline-none placeholder-outline/50"
                />
              </div>

              {showCustomerDropdown && customerSuggestions && customerSuggestions.length > 0 && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setShowCustomerDropdown(false)}
                  />
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-ivory-300 rounded-md shadow-lg z-40 divide-y divide-ivory-200">
                    {customerSuggestions.map((cust) => (
                      <div
                        key={cust.phone}
                        onClick={() => handleSelectCustomer(cust)}
                        className="p-2.5 hover:bg-ivory-50 cursor-pointer text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-espresso">{cust.name}</span>
                          <span className="font-mono text-outline">{cust.phone}</span>
                        </div>
                        {cust.previousDue > 0 && (
                          <p className="text-[11px] text-rose-600 font-medium mt-0.5">
                            Due: {inr(cust.previousDue)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Name */}
            <input
              type="text"
              placeholder="Customer name"
              value={customerName}
              maxLength={120}
              onChange={(e) => {
                const v = toPartyName(e.target.value);
                setCustomerName(v);
                if (v.trim()) setIsWalkIn(false);
                else if (!customerPhone) setIsWalkIn(true);
              }}
              className="w-full border border-ivory-300 rounded px-2.5 py-1.5 text-xs font-semibold text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none placeholder-outline/50 mb-2"
            />

            {isWalkIn && (
              <p className="text-[11px] text-outline mb-2">
                Walk-in customer: no details needed. Add a phone to send the bill or find them later.
              </p>
            )}

            {/* A saved customer who owes money */}
            {!isWalkIn && (customerPreviousDue > 0 || (creditOn && customerCreditLimit > 0)) && (
              <div className="p-2.5 border border-ivory-300 rounded-lg bg-[#FAF8F5] mb-2 space-y-1 text-xs">
                <div className="flex justify-between text-outline">
                  <span>Previous due</span>
                  <span className="font-bold text-rose-700">{inr(customerPreviousDue)}</span>
                </div>
                {creditOn && (
                  <div className="flex justify-between text-outline">
                    <span>Credit limit</span>
                    <span className="font-medium text-espresso">
                      {customerCreditLimit > 0 ? inr(customerCreditLimit) : 'No limit'}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Address and GSTIN: only when needed */}
            {showMoreCustomer || customerAddress || customerGSTIN || isB2B ? (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  placeholder="Address (optional, printed on the bill)"
                  value={customerAddress}
                  maxLength={300}
                  onChange={(e) => {
                    setCustomerAddress(e.target.value);
                    if (e.target.value.trim()) setIsWalkIn(false);
                  }}
                  className="w-full resize-none border border-ivory-300 rounded px-2.5 py-1.5 text-xs text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none placeholder-outline/50"
                />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-outline mb-1">
                    CUSTOMER GSTIN {isB2B ? '(B2B TAX INVOICE)' : '(OPTIONAL, MAKES IT B2B)'}
                  </p>
                  <input
                    type="text"
                    placeholder={isB2B ? 'e.g. 27ABCDE1234F1Z5' : 'Optional'}
                    value={customerGSTIN}
                    maxLength={15}
                    onChange={(e) => setCustomerGSTIN(e.target.value.toUpperCase())}
                    className="w-full border border-ivory-300 rounded px-2.5 py-1.5 text-xs text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowMoreCustomer(true)}
                className="text-[11px] font-semibold text-burgundy hover:underline"
              >
                + Address / GSTIN
              </button>
            )}
          </div>

          <hr className="border-ivory-200 mb-3.5" />

          {/* BILL TOTALS BREAKDOWN */}
          <div className="space-y-2 text-xs mb-4">
            <div className="flex justify-between text-outline">
              <span>Gross (MRP)</span>
              <span className="font-medium text-espresso">{inr(totals.grossMRP)}</span>
            </div>

            {totals.discountOnMRP > 0 && (
              <div className="flex justify-between text-emerald-800 font-medium">
                <span>Discount on MRP</span>
                <span>-₹{totals.discountOnMRP.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Bill discount input: only when the owner allows discounts */}
            {discountOn && (
            <div className="flex items-center justify-between text-outline">
              <span>
                Bill discount{' '}
                <kbd className="ml-1 rounded border border-ivory-300 bg-ivory-50 px-1 font-mono text-[10px]">F6</kbd>
              </span>
              <div className="flex items-center border border-ivory-300 rounded bg-[#FAF8F5] focus-within:bg-white focus-within:border-burgundy">
                <input
                  ref={discountInputRef}
                  type="number"
                  min={0}
                  value={billDiscount || ''}
                  placeholder="0"
                  onChange={(e) => setBillDiscount(parseFloat(e.target.value) || 0)}
                  className="w-16 px-2 py-0.5 text-right font-medium text-xs text-espresso bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setBillDiscountType((prev) =>
                      prev === 'fixed' ? 'percent' : 'fixed',
                    )
                  }
                  className="px-1.5 py-0.5 border-l border-ivory-300 text-xs font-semibold text-outline hover:text-burgundy"
                >
                  {billDiscountType === 'fixed' ? '₹' : '%'}
                </button>
              </div>
            </div>
            )}

            {/* GST from the server (rates by the shop's rule, split by state code) */}
            <div className="flex justify-between text-outline">
              <span>Taxable value</span>
              <span className="font-medium text-espresso">
                {gst && !previewPending ? inr(gst.taxable) : '…'}
              </span>
            </div>

            {gst?.interState ? (
              <div className="flex justify-between text-outline">
                <span>IGST (included)</span>
                <span className="font-medium text-espresso">
                  {!previewPending ? inr(gst.igst) : '…'}
                </span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-outline">
                  <span>CGST (included)</span>
                  <span className="font-medium text-espresso">
                    {gst && !previewPending ? inr(gst.cgst) : '…'}
                  </span>
                </div>
                <div className="flex justify-between text-outline">
                  <span>SGST (included)</span>
                  <span className="font-medium text-espresso">
                    {gst && !previewPending ? inr(gst.sgst) : '…'}
                  </span>
                </div>
              </>
            )}

            <div className="flex justify-between text-outline">
              <span>Round off</span>
              <span className="font-medium text-espresso">
                ₹{totals.roundOff.toFixed(2)}
              </span>
            </div>

            {/* NET DISPLAY */}
            <div className="border-t border-ivory-300 pt-2.5 mt-2 flex items-baseline justify-between">
              <span className="font-serif text-lg font-bold text-espresso">
                Net
              </span>
              <span className="font-serif text-3xl font-bold text-espresso tracking-tight">
                {inr(totals.net)}
              </span>
            </div>
          </div>

          <hr className="border-ivory-200 mb-3.5" />

          {/* PAYMENT INPUTS (Split allowed) */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-outline">
                PAYMENT
              </span>
              <span className="text-[11px] font-medium text-outline">
                {creditOn ? 'Split allowed' : 'Split allowed · paid in full'}
              </span>
            </div>

            <div className="space-y-2">
              {/* Cash */}
              <div className="flex items-center gap-2">
                <span className="w-12 text-xs font-semibold text-espresso">Cash</span>
                <input
                  ref={cashInputRef}
                  type="number"
                  min={0}
                  title="Cash received (F7)"
                  value={cashAmount || ''}
                  placeholder="0"
                  onChange={(e) => setCashAmount(parseFloat(e.target.value) || 0)}
                  className="w-24 border border-ivory-300 rounded px-2.5 py-1 text-right text-xs font-bold text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none"
                />
                {/* One tap: the rest of the bill in cash */}
                <button
                  type="button"
                  onClick={() =>
                    setCashAmount(Math.max(0, round2(totals.net - upiAmount - cardAmount - creditAmount)))
                  }
                  className="flex-1 border border-ivory-300 rounded px-2 py-1 text-xs font-semibold text-espresso hover:bg-ivory-100"
                >
                  Exact cash
                </button>
              </div>

              {/* UPI */}
              <div className="flex items-center gap-2">
                <span className="w-12 text-xs font-semibold text-espresso">UPI</span>
                <input
                  type="number"
                  min={0}
                  value={upiAmount || ''}
                  placeholder="0"
                  onChange={(e) => setUpiAmount(parseFloat(e.target.value) || 0)}
                  className="w-24 border border-ivory-300 rounded px-2.5 py-1 text-right text-xs font-bold text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="4312 8890 11"
                  value={upiRef}
                  maxLength={40}
                  onChange={(e) => setUpiRef(e.target.value)}
                  className="flex-1 border border-ivory-300 rounded px-2 py-1 text-xs text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none placeholder-outline/40 font-mono"
                />
              </div>

              {/* Card */}
              <div className="flex items-center gap-2">
                <span className="w-12 text-xs font-semibold text-espresso">Card</span>
                <input
                  type="number"
                  min={0}
                  value={cardAmount || ''}
                  placeholder="0"
                  onChange={(e) => setCardAmount(parseFloat(e.target.value) || 0)}
                  className="w-24 border border-ivory-300 rounded px-2.5 py-1 text-right text-xs font-bold text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Last 4 / appr"
                  value={cardLast4}
                  maxLength={10}
                  onChange={(e) => setCardLast4(e.target.value)}
                  className="flex-1 border border-ivory-300 rounded px-2 py-1 text-xs text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none placeholder-outline/40"
                />
              </div>

              {/* Credit: only when the owner allows bills on credit */}
              {creditOn && (
              <div className="flex items-center gap-2">
                <span className="w-12 text-xs font-semibold text-burgundy">Credit</span>
                <input
                  type="number"
                  min={0}
                  value={creditAmount || ''}
                  placeholder="0"
                  onChange={(e) => setCreditAmount(parseFloat(e.target.value) || 0)}
                  className="w-24 border border-burgundy/40 rounded px-2.5 py-1 text-right text-xs font-bold text-burgundy bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none"
                />
                <select
                  value={creditDays}
                  onChange={(e) => setCreditDays(Number(e.target.value))}
                  className="flex-1 border border-ivory-300 rounded px-2 py-1 text-xs text-espresso bg-[#FAF8F5] focus:bg-white focus:border-burgundy focus:outline-none cursor-pointer"
                >
                  {[...new Set([7, 15, 30, 45, creditDays])]
                    .sort((a, b) => a - b)
                    .map((d) => (
                      <option key={d} value={d}>
                        Due in {d} days
                      </option>
                    ))}
                </select>
              </div>
              )}
            </div>
          </div>

          {/* CREDIT / CHANGE NOTICE (matching reference alert box) */}
          {creditAmount > 0 ? (
            <div className="mb-4 p-2.5 rounded border border-rose-200 bg-[#FCF0F2] text-[11px] leading-relaxed text-[#702D3B]">
              <span className="font-semibold">{inr(creditAmount)} on credit</span> →{' '}
              {customerName || 'Customer'}'s due becomes{' '}
              <span className="font-bold">{inr(newDueTotal)}</span>
              {customerCreditLimit > 0 &&
                (overCreditLimit ? (
                  <span className="font-bold">
                    {' '}
                    — over the {inr(customerCreditLimit)} credit limit
                  </span>
                ) : (
                  ` (within ${inr(customerCreditLimit)} limit)`
                ))}
              . Change to return:{' '}
              <span className="font-bold">{inr(changeToReturn)}</span>.
            </div>
          ) : changeToReturn > 0 ? (
            <div className="mb-4 p-2 rounded bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 text-center">
              Change to return: {inr(changeToReturn)}
            </div>
          ) : null}

          {/* ACTION BUTTONS */}
          <div className="space-y-2 mt-auto pt-2">
            <button
              type="button"
              disabled={save.isPending || lines.length === 0}
              onClick={() =>
                isEstimate
                  ? handlePrintEstimate()
                  : handleCompleteBill('CONFIRMED')
              }
              className="w-full py-3 bg-burgundy hover:bg-burgundy-deep active:scale-[0.99] disabled:opacity-50 text-white font-bold text-sm rounded shadow-sm transition-all flex items-center justify-center gap-2"
            >
              {isEstimate ? (
                <>
                  <Printer size={16} />
                  <span>Print estimate · {inr(totals.net)}</span>
                </>
              ) : save.isPending ? (
                <span>Saving Bill…</span>
              ) : (
                <>
                  <Check size={16} />
                  <span>Save & Complete Bill · {inr(totals.net)}</span>
                  <span className="rounded bg-white/20 px-1 font-mono text-[10px]">F10</span>
                </>
              )}
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isEstimate || save.isPending || lines.length === 0}
                title={
                  isEstimate ? 'Estimates are printed, not saved' : undefined
                }
                onClick={() => handleCompleteBill('DRAFT')}
                className="flex-1 py-2 border border-ivory-300 hover:bg-ivory-100 rounded text-xs font-semibold text-espresso transition-colors disabled:opacity-50"
              >
                Save as Draft <span className="font-mono text-[10px] text-outline">Ctrl+S</span>
              </button>

              <button
                type="button"
                title="Clear the bill (Alt+C)"
                onClick={() => clearBill()}
                className="px-4 py-2 border border-ivory-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 rounded text-xs font-semibold text-outline transition-colors"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4. MODALS */}

      {/* NEW CUSTOMER MODAL */}
      {isNewCustomerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl border border-ivory-300 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-ivory-200 px-5 py-4 bg-[#FAF8F5]">
              <h3 className="font-serif text-lg font-bold text-espresso">
                Add New Customer
              </h3>
              <button
                onClick={() => setIsNewCustomerModalOpen(false)}
                className="p-1 text-outline hover:text-espresso"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateCustomerSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-outline mb-1">
                  Customer Phone *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="9876543210"
                  value={newCustPhone}
                  {...phoneInputProps}
                  onChange={(e) => setNewCustPhone(toPhone(e.target.value))}
                  className="w-full border border-ivory-300 rounded px-3 py-2 text-sm text-espresso focus:border-burgundy focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-outline mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Kavita Desai"
                  value={newCustName}
                  maxLength={120}
                  onChange={(e) => setNewCustName(toPartyName(e.target.value))}
                  className="w-full border border-ivory-300 rounded px-3 py-2 text-sm text-espresso focus:border-burgundy focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-outline mb-1">
                  Address <span className="normal-case font-normal">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="House / flat, street, area, city, PIN"
                  value={newCustAddress}
                  maxLength={500}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  className="w-full resize-none border border-ivory-300 rounded px-3 py-2 text-sm text-espresso focus:border-burgundy focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-outline mb-1">
                  Credit Limit (₹, 0 = no limit)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCustLimit}
                  onChange={(e) => setNewCustLimit(Number(e.target.value))}
                  className="w-full border border-ivory-300 rounded px-3 py-2 text-sm text-espresso focus:border-burgundy focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-ivory-200">
                <button
                  type="button"
                  onClick={() => setIsNewCustomerModalOpen(false)}
                  className="px-4 py-2 border border-ivory-300 rounded text-xs font-semibold text-espresso hover:bg-ivory-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createCustomer.isPending}
                  className="rounded bg-burgundy px-4 py-2 text-xs font-bold text-white hover:bg-burgundy-deep disabled:opacity-50"
                >
                  {createCustomer.isPending ? 'Saving…' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* HELD BILLS MODAL */}
      {showHeldModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl border border-ivory-300 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-ivory-200 px-5 py-4 bg-[#FAF8F5]">
              <div className="flex items-center gap-2">
                <Clock size={18} className="text-burgundy" />
                <h3 className="font-serif text-lg font-bold text-espresso">
                  Held Bills ({heldBills.length})
                </h3>
              </div>
              <button
                onClick={() => setShowHeldModal(false)}
                className="p-1 text-outline hover:text-espresso"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 max-h-96 overflow-y-auto divide-y divide-ivory-200">
              {heldBills.length === 0 ? (
                <p className="py-8 text-center text-xs text-outline font-medium">
                  No bills are currently on hold.
                </p>
              ) : (
                heldBills.map((hb) => {
                  const billTotal = hb.lines.reduce(
                    (sum, l) => sum + l.rate * l.quantity,
                    0,
                  );
                  return (
                    <div
                      key={hb.id}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-ivory-50 px-2 rounded transition-colors"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-espresso text-xs">
                            {hb.customerName}
                          </span>
                          <span className="text-[10px] text-outline font-mono">
                            {hb.heldAt}
                          </span>
                        </div>
                        <p className="text-[11px] text-outline mt-0.5">
                          {hb.lines.length} items ({hb.lines.reduce((s, l) => s + l.quantity, 0)} pcs) · {inr(billTotal)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRecallBill(hb)}
                          className="px-3 py-1.5 bg-burgundy text-white rounded text-xs font-bold hover:bg-burgundy-deep transition-colors"
                        >
                          Recall
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setHeldBills((prev) =>
                              prev.filter((b) => b.id !== hb.id),
                            )
                          }
                          className="p-1 text-outline hover:text-rose-700"
                          title="Delete held bill"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ShortcutHelp
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Billing shortcuts"
        shortcuts={shortcuts}
      />

      {/* BILLING SETTINGS: the owner switches discount and credit on or off */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/60 backdrop-blur-xs p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-ivory-300 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-ivory-200 bg-[#FAF8F5] px-5 py-3">
              <h3 className="font-serif text-lg font-bold text-espresso">Billing settings</h3>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                aria-label="Close"
                className="p-1 text-outline hover:text-espresso"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5">
              <BillingSwitches panel="shop-admin" compact />
              <p className="mt-3 text-[11px] text-outline">
                Applies to every shop of your company. Also on Company Profile → Settings.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* BILL SUCCESS / RECEIPT MODAL */}
      {lastCreatedBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl border border-ivory-300 shadow-2xl w-full max-w-sm p-6 text-center animate-in fade-in zoom-in-95 duration-150">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-800 rounded-full flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 size={24} />
            </div>
            <h3 className="font-serif text-xl font-bold text-espresso">
              Bill Completed!
            </h3>
            <p className="font-mono text-sm font-bold text-burgundy mt-1">
              #{lastCreatedBill.billNumber}
            </p>
            <p className="text-xs text-outline mt-1">
              Total Amount: {inr(lastCreatedBill.totalAmount || 0)}
            </p>

            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => printSalesBill(lastCreatedBill)}
                className="w-full py-2.5 bg-burgundy text-white text-xs font-bold rounded flex items-center justify-center gap-2 hover:bg-burgundy-deep"
              >
                <Printer size={15} /> Print Receipt
                <span className="rounded bg-white/20 px-1 font-mono text-[10px]">Enter</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLastCreatedBill(null);
                  setTimeout(() => searchInputRef.current?.focus(), 0);
                }}
                className="w-full py-2 border border-ivory-300 rounded text-xs font-semibold text-espresso hover:bg-ivory-100"
              >
                Start Next Bill <span className="font-mono text-[10px] text-outline">N / Esc</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

