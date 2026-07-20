import { useMemo, useState } from 'react';
import { BarChart3, CreditCard, FileDown, PackageCheck, Plus, Printer, RefreshCw, RotateCcw, Save, ShoppingCart, Trash2, Wallet } from 'lucide-react';
import { del, downloadBackup, formatDate, formatMoney, get, post, put, restoreBackup, session } from './api';
import { CrudManager } from './crud';
import { Confirm, DataForm, Empty, ErrorBox, Modal, type Row, Spinner, useResource } from './ui';

const statusLabel: Record<string, string> = { DRAFT: 'Nháp', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy', OPEN: 'Đang mở', CLOSED: 'Đã đóng', POSTED: 'Đã ghi sổ', REVERSED: 'Đã đảo' };
const Status = ({ value }: { value: string }) => <span className={`status status-${value.toLowerCase()}`}>{statusLabel[value] || value}</span>;

export function DashboardPage() {
  const today = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: today, to: today });
  const resource = useResource(() => get<Row>(`/dashboard?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  if (resource.loading) return <Spinner />;
  if (resource.error || !resource.data) return <ErrorBox message={resource.error || 'Không có dữ liệu'} retry={resource.reload} />;
  const data = resource.data;
  return <div className="page-stack">
    <div className="page-title"><div><h1>Tổng quan</h1><p>Số liệu đã ghi sổ trong khoảng được chọn.</p></div><div className="date-range"><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /><span>đến</span><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div></div>
    <div className="metric-grid">
      <Metric label="Doanh thu thuần" value={formatMoney(data.revenue)} tone="blue" />
      <Metric label="Lợi nhuận gộp" value={formatMoney(data.grossProfit)} tone="green" />
      <Metric label="Số hóa đơn" value={String(data.orders || 0)} tone="purple" />
      <Metric label="Giá trị tồn" value={formatMoney(data.stockValue)} tone="orange" />
      <Metric label="Khách hàng nợ" value={formatMoney(data.customerDebt)} tone="red" />
      <Metric label="Nợ nhà cung cấp" value={formatMoney(data.supplierDebt)} tone="slate" />
    </div>
    <section className="panel"><div className="panel-heading"><div><h2>Sản phẩm sắp hết</h2><p>Tồn hiện tại thấp hơn hoặc bằng mức cảnh báo.</p></div></div>
      {!data.lowStock?.length ? <Empty text="Không có sản phẩm cần cảnh báo" /> : <div className="table-scroll"><table><thead><tr><th>Mã</th><th>Sản phẩm</th><th>Tồn</th><th>Tối thiểu</th></tr></thead><tbody>{data.lowStock.map((row: Row) => <tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{row.stock}</td><td>{row.minStock}</td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}

function Metric({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className={`metric metric-${tone}`}><span>{label}</span><strong>{value}</strong></div>;
}

export function CatalogPage({ canManage }: { canManage: boolean }) {
  const [tab, setTab] = useState<'products' | 'categories' | 'units'>('products');
  const categories = useResource(() => get<Row[]>('/categories?includeInactive=true'), []);
  const units = useResource(() => get<Row[]>('/units?includeInactive=true'), []);
  const tabs = <div className="tabs"><button className={tab === 'products' ? 'active' : ''} onClick={() => setTab('products')}>Sản phẩm</button><button className={tab === 'categories' ? 'active' : ''} onClick={() => setTab('categories')}>Danh mục</button><button className={tab === 'units' ? 'active' : ''} onClick={() => setTab('units')}>Đơn vị tính</button></div>;
  return <div className="page-stack"><div className="page-title"><div><h1>Hàng hóa</h1><p>Danh mục, đơn vị, sản phẩm và mã vạch.</p></div>{tabs}</div>
    {tab === 'products' && <CrudManager title="Sản phẩm" endpoint="/products" canManage={canManage} fields={[
      { key: 'code', label: 'Mã sản phẩm', required: true }, { key: 'name', label: 'Tên sản phẩm', required: true },
      { key: 'categoryId', label: 'Danh mục', type: 'select', options: (categories.data || []).filter((x) => x.isActive).map((x) => ({ value: x.id, label: x.name })) },
      { key: 'unitId', label: 'Đơn vị', type: 'select', required: true, options: (units.data || []).filter((x) => x.isActive).map((x) => ({ value: x.id, label: x.name })) },
      { key: 'sellPrice', label: 'Giá bán', type: 'number', min: 0, required: true }, { key: 'minStock', label: 'Tồn tối thiểu', type: 'number', min: 0 },
      { key: 'barcodes', label: 'Mã vạch (cách nhau dấu phẩy)', type: 'tags' }, { key: 'description', label: 'Mô tả', type: 'textarea' },
      { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' },
    ]} columns={[
      { key: 'code', label: 'Mã' }, { key: 'name', label: 'Sản phẩm' }, { key: 'categoryName', label: 'Danh mục' },
      { key: 'stockQuantity', label: 'Tồn' }, { key: 'sellPrice', label: 'Giá bán', render: (r) => formatMoney(r.sellPrice) },
      { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? <Status value="COMPLETED" /> : <Status value="CANCELLED" /> },
    ]} />}
    {tab === 'categories' && <CrudManager title="Danh mục" endpoint="/categories" canManage={canManage} fields={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên danh mục', required: true }, { key: 'description', label: 'Mô tả', type: 'textarea' }, { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' }]} columns={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'description', label: 'Mô tả' }, { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? 'Hoạt động' : 'Ngừng' }]} />}
    {tab === 'units' && <CrudManager title="Đơn vị tính" endpoint="/units" canManage={canManage} fields={[{ key: 'code', label: 'Mã đơn vị', required: true }, { key: 'name', label: 'Tên đơn vị', required: true }, { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' }]} columns={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? 'Hoạt động' : 'Ngừng' }]} />}
  </div>;
}

export function PartnersPage({ canCustomers, canSuppliers }: { canCustomers: boolean; canSuppliers: boolean }) {
  const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
  const [debt, setDebt] = useState<{ kind: 'customers' | 'suppliers'; row: Row } | null>(null);
  const accounts = useResource(() => get<Row[]>('/cash/accounts'), []);
  const payButton = (kind: 'customers' | 'suppliers') => (row: Row) => Number(row.debt) > 0 ? <button className="button small" onClick={() => setDebt({ kind, row })}>Thanh toán nợ</button> : null;
  return <div className="page-stack"><div className="page-title"><div><h1>Đối tác</h1><p>Khách hàng, nhà cung cấp và công nợ hiện tại.</p></div><div className="tabs"><button className={tab === 'customers' ? 'active' : ''} onClick={() => setTab('customers')}>Khách hàng</button><button className={tab === 'suppliers' ? 'active' : ''} onClick={() => setTab('suppliers')}>Nhà cung cấp</button></div></div>
    {tab === 'customers' ? <CrudManager title="Khách hàng" endpoint="/customers" canManage={canCustomers} extraAction={payButton('customers')} fields={[
      { key: 'code', label: 'Mã khách', required: true }, { key: 'name', label: 'Tên khách hàng', required: true }, { key: 'phone', label: 'Điện thoại' },
      { key: 'address', label: 'Địa chỉ', type: 'textarea' }, { key: 'taxId', label: 'Mã số thuế' }, { key: 'debtLimit', label: 'Hạn mức nợ', type: 'number', min: 0 },
      { key: 'note', label: 'Ghi chú', type: 'textarea' }, { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' },
    ]} columns={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Khách hàng' }, { key: 'phone', label: 'Điện thoại' }, { key: 'debt', label: 'Công nợ', render: (r) => formatMoney(r.debt) }, { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? 'Hoạt động' : 'Ngừng' }]} />
      : <CrudManager title="Nhà cung cấp" endpoint="/suppliers" canManage={canSuppliers} extraAction={payButton('suppliers')} fields={[
        { key: 'code', label: 'Mã NCC', required: true }, { key: 'name', label: 'Tên nhà cung cấp', required: true }, { key: 'phone', label: 'Điện thoại' },
        { key: 'contactPerson', label: 'Người liên hệ' }, { key: 'address', label: 'Địa chỉ', type: 'textarea' }, { key: 'taxId', label: 'Mã số thuế' },
        { key: 'bankAccount', label: 'Tài khoản ngân hàng' }, { key: 'note', label: 'Ghi chú', type: 'textarea' }, { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' },
      ]} columns={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Nhà cung cấp' }, { key: 'phone', label: 'Điện thoại' }, { key: 'debt', label: 'Công nợ', render: (r) => formatMoney(r.debt) }, { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? 'Hoạt động' : 'Ngừng' }]} />}
    {debt && <Modal title={debt.kind === 'customers' ? 'Thu nợ khách hàng' : 'Trả nợ nhà cung cấp'} onClose={() => setDebt(null)}><p className="form-note">Công nợ hiện tại: <b>{formatMoney(debt.row.debt)}</b></p><DataForm fields={[{ key: 'accountId', label: 'Tài khoản', type: 'select', required: true, options: (accounts.data || []).map((x) => ({ value: x.id, label: `${x.name} — ${formatMoney(x.balance)}` })) }, { key: 'amount', label: 'Số tiền', type: 'number', required: true, min: 1 }, { key: 'note', label: 'Ghi chú', type: 'textarea' }]} initial={{ amount: debt.row.debt }} onSubmit={async (value) => { await post(`/${debt.kind}/${debt.row.id}/pay-debt`, value); setDebt(null); location.reload(); }} submitLabel="Ghi nhận thanh toán" /></Modal>}
  </div>;
}

interface CartLine { product: Row; quantity: number; unitPrice: number; discount: number }

function CartEditor({ cart, setCart, purchase = false }: { cart: CartLine[]; setCart: (cart: CartLine[]) => void; purchase?: boolean }) {
  if (!cart.length) return <Empty text="Chưa có sản phẩm trong chứng từ" />;
  const update = (index: number, patch: Partial<CartLine>) => setCart(cart.map((line, i) => i === index ? { ...line, ...patch } : line));
  return <div className="table-scroll"><table className="cart-table"><thead><tr><th>Sản phẩm</th><th>SL</th><th>{purchase ? 'Giá nhập' : 'Giá bán'}</th><th>Giảm</th><th>Thành tiền</th><th /></tr></thead><tbody>{cart.map((line, index) => <tr key={line.product.id}><td><b>{line.product.name}</b><small>{line.product.code} · tồn {line.product.stockQuantity}</small></td><td><input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(e) => update(index, { quantity: Number(e.target.value) })} /></td><td><input type="number" min="0" value={line.unitPrice} onChange={(e) => update(index, { unitPrice: Number(e.target.value) })} /></td><td><input type="number" min="0" value={line.discount} onChange={(e) => update(index, { discount: Number(e.target.value) })} /></td><td>{formatMoney(line.quantity * line.unitPrice - line.discount)}</td><td><button className="icon-button danger-text" onClick={() => setCart(cart.filter((_, i) => i !== index))}><Trash2 size={16} /></button></td></tr>)}</tbody></table></div>;
}

function ProductPicker({ products, onPick }: { products: Row[]; onPick: (product: Row) => void }) {
  const [search, setSearch] = useState('');
  const filtered = products.filter((item) => item.isActive && `${item.code} ${item.name} ${(item.barcodes || []).join(' ')}`.toLowerCase().includes(search.toLowerCase())).slice(0, 40);
  return <aside className="product-picker"><input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && filtered.length) { onPick(filtered[0]); setSearch(''); } }} placeholder="Quét mã hoặc tìm sản phẩm…" /><div className="product-grid">{filtered.map((product) => <button key={product.id} onClick={() => onPick(product)}><b>{product.name}</b><span>{product.code}</span><strong>{formatMoney(product.sellPrice)}</strong><small>Tồn: {product.stockQuantity}</small></button>)}</div></aside>;
}

export function PosPage() {
  const products = useResource(() => get<Row[]>('/products'), []);
  const customers = useResource(() => get<Row[]>('/customers'), []);
  const accounts = useResource(() => get<Row[]>('/cash/accounts'), []);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [accountId, setAccountId] = useState('');
  const [paid, setPaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const total = Math.max(0, Math.round(cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0) - orderDiscount));
  const add = (product: Row) => {
    const index = cart.findIndex((line) => line.product.id === product.id);
    if (index >= 0) setCart(cart.map((line, i) => i === index ? { ...line, quantity: line.quantity + 1 } : line));
    else setCart([...cart, { product, quantity: 1, unitPrice: Number(product.sellPrice), discount: 0 }]);
  };
  const save = async (complete: boolean) => {
    setBusy(true); setMessage('');
    try {
      const draft = await post<Row>('/sales/drafts', { customerId: customerId ? Number(customerId) : null, orderDiscount, items: cart.map((line) => ({ productId: line.product.id, quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount })) });
      if (!complete) { setMessage(`Đã giữ đơn ${draft.code}`); setCart([]); return; }
      const amount = Math.min(paid === '' ? total : Number(paid), total);
      const selectedAccount = Number(accountId || accounts.data?.find((a) => paymentMethod === 'CASH' ? a.type === 'CASH' : a.type === 'BANK')?.id);
      const payments = amount > 0 ? [{ accountId: selectedAccount, method: paymentMethod, amount }] : [];
      const result = await post<Row>(`/sales/${draft.id}/complete`, { payments, idempotencyKey: crypto.randomUUID() });
      setMessage(`Đã hoàn tất ${result.code}`);
      setCart([]); setOrderDiscount(0); setPaid(''); setCustomerId('');
      if (window.desktop && confirm('In hóa đơn ngay?')) {
        const print = await window.desktop.printSale(result.id, session.token);
        if (!print.ok) setMessage(`Đã bán thành công nhưng in lỗi: ${print.error}`);
      }
      await products.reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Không thể thanh toán'); }
    finally { setBusy(false); }
  };
  if (products.loading) return <Spinner />;
  return <div className="pos-layout"><ProductPicker products={products.data || []} onPick={add} /><main className="sale-editor"><div className="page-title"><div><h1>Bán hàng POS</h1><p>Quét mã, lập đơn và thanh toán.</p></div><ShoppingCart /></div>{message && <div className="notice">{message}</div>}<CartEditor cart={cart} setCart={setCart} />
    <div className="checkout-grid"><label>Khách hàng<select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Khách lẻ</option>{customers.data?.filter((x) => !x.isSystem && x.isActive).map((x) => <option key={x.id} value={x.id}>{x.name} — nợ {formatMoney(x.debt)}</option>)}</select></label><label>Giảm toàn đơn<input type="number" min="0" value={orderDiscount} onChange={(e) => setOrderDiscount(Number(e.target.value))} /></label><label>Phương thức<select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}><option value="CASH">Tiền mặt</option><option value="TRANSFER">Chuyển khoản</option><option value="CARD">Thẻ</option></select></label><label>Tài khoản<select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Tự chọn phù hợp</option>{accounts.data?.filter((x) => paymentMethod === 'CASH' ? x.type === 'CASH' : x.type === 'BANK').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Số đã nhận<input type="number" min="0" value={paid} placeholder={String(total)} onChange={(e) => setPaid(e.target.value)} /><small>Để trống: thanh toán đủ; nhập 0: bán nợ toàn bộ.</small></label></div>
    <div className="checkout-total"><span>Tổng thanh toán</span><strong>{formatMoney(total)}</strong><small>Công nợ: {formatMoney(Math.max(0, total - (paid === '' ? total : Number(paid))))}</small></div>
    <div className="actions"><button className="button secondary" disabled={busy || !cart.length} onClick={() => void save(false)}><Save size={17} />Giữ đơn</button><button className="button primary large" disabled={busy || !cart.length} onClick={() => void save(true)}>{busy ? 'Đang ghi sổ…' : 'Hoàn tất & thanh toán'}</button></div>
  </main></div>;
}

export function PurchasesPage() {
  const products = useResource(() => get<Row[]>('/products'), []);
  const suppliers = useResource(() => get<Row[]>('/suppliers'), []);
  const accounts = useResource(() => get<Row[]>('/cash/accounts'), []);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [accountId, setAccountId] = useState('');
  const [message, setMessage] = useState('');
  const total = Math.max(0, Math.round(cart.reduce((s, x) => s + x.quantity * x.unitPrice - x.discount, 0) - discount));
  const add = (product: Row) => setCart(cart.some((x) => x.product.id === product.id) ? cart : [...cart, { product, quantity: 1, unitPrice: Number(product.avgCost || 0), discount: 0 }]);
  const save = async (complete: boolean) => {
    setMessage('');
    try {
      if (!supplierId) throw new Error('Hãy chọn nhà cung cấp');
      const draft = await post<Row>('/purchases/drafts', { supplierId: Number(supplierId), orderDiscount: discount, items: cart.map((x) => ({ productId: x.product.id, quantity: x.quantity, unitPrice: x.unitPrice, discount: x.discount })) });
      if (complete) {
        const amount = Math.min(paid, total);
        const account = Number(accountId || accounts.data?.find((x) => x.type === 'CASH')?.id);
        await post(`/purchases/${draft.id}/complete`, { payments: amount ? [{ accountId: account, method: 'CASH', amount }] : [], idempotencyKey: crypto.randomUUID() });
        setMessage(`Đã nhập kho ${draft.code}`);
      } else setMessage(`Đã lưu nháp ${draft.code}`);
      setCart([]); setPaid(0); setDiscount(0); await products.reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Không thể lưu phiếu nhập'); }
  };
  return <div className="page-stack"><div className="page-title"><div><h1>Nhập hàng</h1><p>Lập phiếu nháp hoặc hoàn tất để tăng kho và ghi công nợ.</p></div></div>{message && <div className="notice">{message}</div>}<div className="document-layout"><ProductPicker products={products.data || []} onPick={add} /><section className="panel"><div className="checkout-grid"><label>Nhà cung cấp<select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">-- Chọn --</option>{suppliers.data?.filter((x) => x.isActive).map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Giảm toàn phiếu<input type="number" min="0" value={discount} onChange={(e) => setDiscount(Number(e.target.value))} /></label></div><CartEditor cart={cart} setCart={setCart} purchase /><div className="checkout-grid"><label>Số đã trả<input type="number" min="0" value={paid || ''} onChange={(e) => setPaid(Number(e.target.value))} /></label><label>Tài khoản chi<select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Tiền mặt mặc định</option>{accounts.data?.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div><div className="checkout-total"><span>Tổng nhập</span><strong>{formatMoney(total)}</strong><small>Còn nợ: {formatMoney(Math.max(0, total - paid))}</small></div><div className="actions"><button className="button secondary" disabled={!cart.length} onClick={() => void save(false)}>Lưu nháp</button><button className="button primary" disabled={!cart.length} onClick={() => void save(true)}>Hoàn tất nhập kho</button></div></section></div></div>;
}

export function HistoryPage({ kind }: { kind: 'sale' | 'purchase' }) {
  const endpoint = kind === 'sale' ? '/sales' : '/purchases';
  const resource = useResource(() => get<Row[]>(endpoint), [endpoint]);
  const accounts = useResource(() => get<Row[]>('/cash/accounts'), []);
  const [cancel, setCancel] = useState<Row | null>(null);
  const [returning, setReturning] = useState<Row | null>(null);
  const [document, setDocument] = useState<Row | null>(null);
  const loadReturn = async (row: Row) => { setReturning(row); setDocument(await get<Row>(`${endpoint}/${row.id}`)); };
  if (resource.loading) return <Spinner />;
  return <div className="page-stack"><div className="page-title"><div><h1>{kind === 'sale' ? 'Hóa đơn bán hàng' : 'Lịch sử nhập hàng'}</h1><p>Xem, hủy và lập phiếu trả theo chứng từ gốc.</p></div><button className="button secondary" onClick={() => resource.reload()}><RefreshCw size={16} />Làm mới</button></div><section className="panel">{resource.error ? <ErrorBox message={resource.error} /> : !resource.data?.length ? <Empty /> : <div className="table-scroll"><table><thead><tr><th>Mã</th><th>Đối tác</th><th>Ngày</th><th>Trạng thái</th><th>Tổng</th><th>Đã trả</th><th>Công nợ</th><th /></tr></thead><tbody>{resource.data.map((row) => <tr key={row.id}><td><b>{row.code}</b></td><td>{row.partnerName || 'Khách lẻ'}</td><td>{formatDate(row.createdAt)}</td><td><Status value={row.status} /></td><td>{formatMoney(row.finalAmount)}</td><td>{formatMoney(row.paidAmount)}</td><td>{formatMoney(row.debtAmount)}</td><td><div className="row-actions">{row.status === 'COMPLETED' && <><button className="button small" onClick={() => void loadReturn(row)}><RotateCcw size={14} />Trả hàng</button><button className="button small danger" onClick={() => setCancel(row)}>Hủy</button></>}{kind === 'sale' && row.status === 'COMPLETED' && window.desktop && <button className="icon-button" onClick={() => void window.desktop!.printSale(row.id, session.token)}><Printer size={16} /></button>}</div></td></tr>)}</tbody></table></div>}</section>
    {cancel && <Confirm message={`Hủy chứng từ ${cancel.code}? Hệ thống sẽ tạo bút toán đảo kho, tiền và công nợ.`} onClose={() => setCancel(null)} onConfirm={async () => { await post(`${endpoint}/${cancel.id}/cancel`); await resource.reload(); }} />}
    {returning && document && <ReturnModal kind={kind} document={document} accounts={accounts.data || []} onClose={() => { setReturning(null); setDocument(null); }} onDone={async () => { setReturning(null); setDocument(null); await resource.reload(); }} />}
  </div>;
}

function ReturnModal({ kind, document, accounts, onClose, onDone }: { kind: 'sale' | 'purchase'; document: Row; accounts: Row[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [accountId, setAccountId] = useState('');
  const [received, setReceived] = useState(0);
  const [error, setError] = useState('');
  const submit = async () => {
    try {
      const items = (document.items as Row[]).filter((x) => Number(quantities[x.id]) > 0).map((x) => kind === 'sale' ? { saleItemId: x.id, quantity: Number(quantities[x.id]), restock: true } : { purchaseItemId: x.id, quantity: Number(quantities[x.id]) });
      if (!items.length) throw new Error('Hãy nhập số lượng trả');
      if (kind === 'sale') await post('/sale-returns', { saleId: document.id, accountId: accountId ? Number(accountId) : undefined, items });
      else await post('/purchase-returns', { purchaseId: document.id, receivedAmount: received, accountId: accountId ? Number(accountId) : undefined, items });
      await onDone();
    } catch (value) { setError(value instanceof Error ? value.message : 'Không thể trả hàng'); }
  };
  return <Modal title={`Trả hàng ${document.code}`} onClose={onClose} wide>{error && <ErrorBox message={error} />}<div className="table-scroll"><table><thead><tr><th>Sản phẩm</th><th>Đã mua/bán</th><th>Số lượng trả</th></tr></thead><tbody>{(document.items as Row[]).map((item) => <tr key={item.id}><td>{item.product_name}</td><td>{item.quantity}</td><td><input type="number" min="0" max={item.quantity} step="0.001" value={quantities[item.id] || ''} onChange={(e) => setQuantities({ ...quantities, [item.id]: Number(e.target.value) })} /></td></tr>)}</tbody></table></div><div className="checkout-grid">{kind === 'purchase' && <label>Số tiền NCC trả<input type="number" min="0" value={received || ''} onChange={(e) => setReceived(Number(e.target.value))} /></label>}<label>{kind === 'sale' ? 'Tài khoản hoàn tiền' : 'Tài khoản nhận tiền'}<select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Không phát sinh tiền</option>{accounts.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div><div className="actions"><button className="button primary" onClick={() => void submit()}>Hoàn tất trả hàng</button></div></Modal>;
}

export function InventoryPage({ canManage }: { canManage: boolean }) {
  const inventory = useResource(() => get<Row[]>('/inventory'), []);
  const checks = useResource(() => get<Row[]>('/inventory-checks'), []);
  const [tab, setTab] = useState<'stock' | 'checks'>('stock');
  const [checking, setChecking] = useState(false);
  const [actual, setActual] = useState<Record<number, number>>({});
  const [card, setCard] = useState<Row | null>(null);
  const createCheck = async () => {
    const draft = await post<Row>('/inventory-checks', { items: (inventory.data || []).map((x) => ({ productId: x.id, actualStock: actual[x.id] ?? Number(x.stockQuantity) })) });
    await post(`/inventory-checks/${draft.id}/complete`); setChecking(false); await inventory.reload(); await checks.reload();
  };
  return <div className="page-stack"><div className="page-title"><div><h1>Tồn kho</h1><p>Tồn hiện tại, thẻ kho và kiểm kê.</p></div><div className="tabs"><button className={tab === 'stock' ? 'active' : ''} onClick={() => setTab('stock')}>Tồn hiện tại</button><button className={tab === 'checks' ? 'active' : ''} onClick={() => setTab('checks')}>Phiếu kiểm kho</button></div></div>
    {tab === 'stock' ? <section className="panel"><div className="panel-heading"><div><h2>Danh sách tồn</h2></div>{canManage && <button className="button primary" onClick={() => setChecking(true)}><PackageCheck size={17} />Kiểm kho</button>}</div>{inventory.loading ? <Spinner /> : <div className="table-scroll"><table><thead><tr><th>Mã</th><th>Sản phẩm</th><th>Đơn vị</th><th>Tồn</th><th>Giá vốn</th><th>Giá trị</th><th /></tr></thead><tbody>{inventory.data?.map((row) => <tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{row.unitName}</td><td>{row.stockQuantity}</td><td>{formatMoney(row.avgCost)}</td><td>{formatMoney(row.stockValue)}</td><td><button className="button small" onClick={async () => setCard(await get<Row>(`/inventory/${row.id}/card`))}>Thẻ kho</button></td></tr>)}</tbody></table></div>}</section>
      : <section className="panel">{checks.loading ? <Spinner /> : !checks.data?.length ? <Empty /> : <div className="table-scroll"><table><thead><tr><th>Mã</th><th>Ngày</th><th>Người tạo</th><th>Số mặt hàng</th><th>Trạng thái</th></tr></thead><tbody>{checks.data.map((row) => <tr key={row.id}><td>{row.code}</td><td>{formatDate(row.createdAt)}</td><td>{row.userName}</td><td>{row.itemCount}</td><td><Status value={row.status} /></td></tr>)}</tbody></table></div>}</section>}
    {checking && <Modal title="Kiểm kho thực tế" onClose={() => setChecking(false)} wide><p className="form-note">Chỉ sửa các số lượng khác thực tế; các mục còn lại giữ nguyên.</p><div className="table-scroll check-list"><table><thead><tr><th>Sản phẩm</th><th>Tồn hệ thống</th><th>Tồn thực tế</th></tr></thead><tbody>{inventory.data?.map((row) => <tr key={row.id}><td>{row.code} — {row.name}</td><td>{row.stockQuantity}</td><td><input type="number" min="0" step="0.001" value={actual[row.id] ?? row.stockQuantity} onChange={(e) => setActual({ ...actual, [row.id]: Number(e.target.value) })} /></td></tr>)}</tbody></table></div><div className="actions"><button className="button primary" onClick={() => void createCheck()}>Ghi nhận chênh lệch</button></div></Modal>}
    {card && <Modal title={`Thẻ kho ${card.product.name}`} onClose={() => setCard(null)} wide><div className="table-scroll"><table><thead><tr><th>Ngày</th><th>Nguồn</th><th>Nhập/xuất</th><th>Số dư</th><th>Ghi chú</th></tr></thead><tbody>{card.rows.map((row: Row) => <tr key={row.id}><td>{formatDate(row.occurredAt)}</td><td>{row.sourceType} #{row.sourceId}</td><td>{row.quantity}</td><td>{row.balance}</td><td>{row.note}</td></tr>)}</tbody></table></div></Modal>}
  </div>;
}

export function CashPage({ canManage }: { canManage: boolean }) {
  const accounts = useResource(() => get<Row[]>('/cash/accounts'), []);
  const cash = useResource(() => get<Row[]>('/cash/transactions'), []);
  const shifts = useResource(() => get<Row[]>('/cash/shifts'), []);
  const [manual, setManual] = useState(false);
  const [shiftAction, setShiftAction] = useState<'open' | 'close' | null>(null);
  const openShift = shifts.data?.find((x) => x.status === 'OPEN');
  return <div className="page-stack"><div className="page-title"><div><h1>Sổ quỹ & ca</h1><p>Mọi khoản tiền đều liên kết chứng từ nguồn.</p></div><div className="actions">{canManage && <button className="button secondary" onClick={() => setManual(true)}><Plus size={16} />Thu/chi thủ công</button>}<button className="button primary" onClick={() => setShiftAction(openShift ? 'close' : 'open')}>{openShift ? 'Đóng ca' : 'Mở ca'}</button></div></div><div className="account-grid">{accounts.data?.map((account) => <div className="account-card" key={account.id}><Wallet /><span>{account.name}</span><strong>{formatMoney(account.balance)}</strong></div>)}</div><section className="panel"><div className="panel-heading"><div><h2>Giao dịch gần đây</h2></div></div>{cash.loading ? <Spinner /> : <div className="table-scroll"><table><thead><tr><th>Ngày</th><th>Tài khoản</th><th>Nguồn</th><th>Lý do</th><th>Thu</th><th>Chi</th></tr></thead><tbody>{cash.data?.map((row) => <tr key={row.id}><td>{formatDate(row.createdAt)}</td><td>{row.accountName}</td><td>{row.sourceType}</td><td>{row.reason}</td><td className="money-in">{row.direction === 'IN' ? formatMoney(row.amount) : ''}</td><td className="money-out">{row.direction === 'OUT' ? formatMoney(row.amount) : ''}</td></tr>)}</tbody></table></div>}</section><section className="panel"><div className="panel-heading"><div><h2>Lịch sử ca</h2></div></div><div className="table-scroll"><table><thead><tr><th>Người dùng</th><th>Mở ca</th><th>Đóng ca</th><th>Đầu ca</th><th>Chênh lệch</th><th>Trạng thái</th></tr></thead><tbody>{shifts.data?.map((row) => <tr key={row.id}><td>{row.userName}</td><td>{formatDate(row.openedAt)}</td><td>{formatDate(row.closedAt)}</td><td>{formatMoney(row.startingCash)}</td><td>{formatMoney(row.discrepancy)}</td><td><Status value={row.status} /></td></tr>)}</tbody></table></div></section>
    {manual && <Modal title="Thu/chi thủ công" onClose={() => setManual(false)}><DataForm fields={[{ key: 'accountId', label: 'Tài khoản', type: 'select', required: true, options: (accounts.data || []).map((x) => ({ value: x.id, label: x.name })) }, { key: 'direction', label: 'Loại', type: 'select', required: true, options: [{ value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }] }, { key: 'amount', label: 'Số tiền', type: 'number', required: true, min: 1 }, { key: 'reason', label: 'Lý do', type: 'textarea', required: true }]} onSubmit={async (value) => { await post('/cash/manual', value); setManual(false); await cash.reload(); await accounts.reload(); }} submitLabel="Ghi sổ" /></Modal>}
    {shiftAction && <Modal title={shiftAction === 'open' ? 'Mở ca bán hàng' : 'Đóng ca bán hàng'} onClose={() => setShiftAction(null)}><DataForm fields={shiftAction === 'open' ? [{ key: 'startingCash', label: 'Tiền đầu ca', type: 'number', min: 0, required: true }, { key: 'note', label: 'Ghi chú', type: 'textarea' }] : [{ key: 'actualCash', label: 'Tiền kiểm thực', type: 'number', min: 0, required: true }, { key: 'note', label: 'Ghi chú chênh lệch', type: 'textarea' }]} onSubmit={async (value) => { if (shiftAction === 'open') await post('/cash/shifts/open', value); else await post(`/cash/shifts/${openShift!.id}/close`, value); setShiftAction(null); await shifts.reload(); }} submitLabel={shiftAction === 'open' ? 'Mở ca' : 'Đóng ca'} /></Modal>}
  </div>;
}

export function ReportsPage() {
  const [type, setType] = useState('sales');
  const resource = useResource(() => get<Row[]>(`/reports/${type}`), [type]);
  const columns = resource.data?.length ? Object.keys(resource.data[0]).slice(0, 10) : [];
  return <div className="page-stack"><div className="page-title"><div><h1>Báo cáo</h1><p>Dữ liệu được tính từ chứng từ và sổ cái.</p></div><select value={type} onChange={(e) => setType(e.target.value)}><option value="sales">Bán hàng</option><option value="purchases">Nhập hàng</option><option value="inventory">Nhập xuất tồn</option><option value="customer-debt">Công nợ khách hàng</option><option value="supplier-debt">Công nợ nhà cung cấp</option><option value="cash">Sổ quỹ</option></select></div><section className="panel">{resource.loading ? <Spinner /> : resource.error ? <ErrorBox message={resource.error} /> : !resource.data?.length ? <Empty /> : <div className="table-scroll"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{resource.data.map((row, index) => <tr key={row.id || index}>{columns.map((column) => <td key={column}>{typeof row[column] === 'number' && /amount|debt|price|value|cost|revenue/i.test(column) ? formatMoney(row[column]) : String(row[column] ?? '—')}</td>)}</tr>)}</tbody></table></div>}</section></div>;
}

export function SettingsPage({ canManage }: { canManage: boolean }) {
  const settings = useResource(() => get<Row>('/settings'), []);
  const users = useResource(() => get<Row[]>('/users').catch(() => []), []);
  const roles = useResource(() => get<Row[]>('/roles'), []);
  const [tab, setTab] = useState<'store' | 'users' | 'backup'>('store');
  const [restoring, setRestoring] = useState(false);
  return <div className="page-stack"><div className="page-title"><div><h1>Cài đặt hệ thống</h1><p>Cửa hàng, người dùng, in và dữ liệu.</p></div><div className="tabs"><button className={tab === 'store' ? 'active' : ''} onClick={() => setTab('store')}>Cửa hàng</button>{canManage && <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>Người dùng</button>}<button className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>Sao lưu</button></div></div>
    {tab === 'store' && <section className="panel narrow">{settings.loading ? <Spinner /> : <DataForm initial={settings.data || {}} fields={[{ key: 'storeName', label: 'Tên cửa hàng', required: true }, { key: 'storeAddress', label: 'Địa chỉ', type: 'textarea' }, { key: 'storePhone', label: 'Điện thoại' }, { key: 'receiptFooter', label: 'Lời cuối hóa đơn', type: 'textarea' }, { key: 'paperSize', label: 'Khổ giấy', type: 'select', options: [{ value: '58', label: '58 mm' }, { value: '80', label: '80 mm' }, { value: 'A4', label: 'A4' }] }, { key: 'allowNegativeStock', label: 'Cho phép tồn âm', type: 'checkbox' }]} onSubmit={async (value) => { await put('/settings', value); await settings.reload(); }} />}{window.desktop && <button className="button secondary" onClick={() => void window.desktop!.printTest()}><Printer size={16} />In thử</button>}</section>}
    {tab === 'users' && canManage && <CrudManager title="Người dùng" endpoint="/users" fields={[{ key: 'username', label: 'Tên đăng nhập', required: true }, { key: 'fullName', label: 'Họ tên', required: true }, { key: 'roleId', label: 'Vai trò', type: 'select', required: true, options: (roles.data || []).map((x) => ({ value: x.id, label: x.name })) }, { key: 'password', label: 'Mật khẩu (để trống nếu không đổi)', type: 'password' }, { key: 'isActive', label: 'Đang hoạt động', type: 'checkbox' }]} columns={[{ key: 'username', label: 'Tên đăng nhập' }, { key: 'fullName', label: 'Họ tên' }, { key: 'roleName', label: 'Vai trò' }, { key: 'isActive', label: 'Trạng thái', render: (r) => r.isActive ? 'Hoạt động' : 'Đã khóa' }]} />}
    {tab === 'backup' && <section className="panel narrow"><h2>Sao lưu và khôi phục</h2><p className="form-note">Hãy tạo bản sao lưu trước khi nâng cấp hoặc chuyển máy. Khôi phục sẽ thay toàn bộ dữ liệu hiện tại và đăng xuất mọi phiên.</p><div className="backup-actions"><button className="button primary" onClick={() => void downloadBackup()}><FileDown size={18} />Tải bản sao lưu</button>{canManage && <label className={`button danger ${restoring ? 'disabled' : ''}`}>Khôi phục tệp<input hidden type="file" accept=".sqlite,.db" disabled={restoring} onChange={async (event) => { const file = event.target.files?.[0]; if (!file || !confirm('Khôi phục sẽ thay toàn bộ dữ liệu hiện tại. Tiếp tục?')) return; setRestoring(true); try { await restoreBackup(file); location.reload(); } catch (error) { alert(error instanceof Error ? error.message : 'Khôi phục thất bại'); } finally { setRestoring(false); } }} /></label>}</div></section>}
  </div>;
}
