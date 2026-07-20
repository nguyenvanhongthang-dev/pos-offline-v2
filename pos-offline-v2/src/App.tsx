import { useEffect, useState } from 'react';
import { BarChart3, Boxes, Building2, ChevronLeft, ClipboardList, History, LayoutDashboard, LogOut, Menu, PackagePlus, Settings, ShoppingCart, Users, WalletCards } from 'lucide-react';
import { api, type ApiUser, get, post, session } from './api';
import { CashPage, CatalogPage, DashboardPage, HistoryPage, InventoryPage, PartnersPage, PosPage, PurchasesPage, ReportsPage, SettingsPage } from './pages';
import { ErrorBox, Spinner } from './ui';

type Page = 'dashboard' | 'pos' | 'sales' | 'purchases' | 'purchase-history' | 'catalog' | 'partners' | 'inventory' | 'cash' | 'reports' | 'settings';

export default function App() {
  const [state, setState] = useState<'loading' | 'setup' | 'login' | 'ready'>('loading');
  const [user, setUser] = useState<ApiUser | null>(null);
  const [page, setPage] = useState<Page>('dashboard');
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        if (await get<boolean>('/auth/first-run')) { setState('setup'); return; }
        if (session.token) { setUser(await get<ApiUser>('/auth/me')); setState('ready'); }
        else setState('login');
      } catch { session.token = ''; setState('login'); }
    })();
  }, []);

  const signedIn = (result: { token: string; user: ApiUser }) => { session.token = result.token; setUser(result.user); setState('ready'); };
  const logout = async () => { try { await post('/auth/logout'); } catch { /* local logout still applies */ } session.token = ''; setUser(null); setState('login'); };
  if (state === 'loading') return <div className="auth-shell"><Spinner label="Đang khởi động POS Offline…" /></div>;
  if (state === 'setup') return <SetupScreen onDone={() => setState('login')} />;
  if (state === 'login') return <LoginScreen onLogin={signedIn} />;
  if (!user) return null;
  const has = (permission: string) => user.permissions.includes('*') || user.permissions.includes(permission);
  const menus: Array<{ page: Page; label: string; icon: typeof Menu; show?: boolean }> = [
    { page: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
    { page: 'pos', label: 'Bán hàng POS', icon: ShoppingCart, show: has('sales.create') },
    { page: 'sales', label: 'Hóa đơn bán', icon: History, show: has('sales.read') },
    { page: 'purchases', label: 'Nhập hàng', icon: PackagePlus, show: has('purchases.manage') },
    { page: 'purchase-history', label: 'Phiếu nhập', icon: ClipboardList, show: has('purchases.manage') },
    { page: 'catalog', label: 'Hàng hóa', icon: Boxes, show: has('products.read') },
    { page: 'partners', label: 'Đối tác', icon: Users, show: has('customers.read') || has('suppliers.manage') },
    { page: 'inventory', label: 'Tồn kho', icon: Building2, show: has('inventory.read') },
    { page: 'cash', label: 'Sổ quỹ & ca', icon: WalletCards, show: has('cash.read') },
    { page: 'reports', label: 'Báo cáo', icon: BarChart3, show: has('reports.read') },
    { page: 'settings', label: 'Cài đặt', icon: Settings },
  ];
  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <aside className="sidebar"><div className="brand"><div className="brand-mark">P</div>{!collapsed && <div><strong>POS Offline</strong><span>Quản lý bán hàng</span></div>}</div><nav>{menus.filter((item) => item.show !== false).map((item) => { const Icon = item.icon; return <button key={item.page} className={page === item.page ? 'active' : ''} title={item.label} onClick={() => setPage(item.page)}><Icon size={20} />{!collapsed && <span>{item.label}</span>}</button>; })}</nav><div className="sidebar-footer"><button onClick={() => setCollapsed(!collapsed)}><ChevronLeft className={collapsed ? 'flip' : ''} size={20} />{!collapsed && <span>Thu gọn</span>}</button></div></aside>
    <section className="workspace"><header className="topbar"><div><strong>{user.fullName}</strong><span>{user.roleName}</span></div><button className="icon-button" title="Đăng xuất" onClick={() => void logout()}><LogOut size={19} /></button></header><main className="content">{page === 'dashboard' && <DashboardPage />}{page === 'pos' && <PosPage />}{page === 'sales' && <HistoryPage kind="sale" />}{page === 'purchases' && <PurchasesPage />}{page === 'purchase-history' && <HistoryPage kind="purchase" />}{page === 'catalog' && <CatalogPage canManage={has('products.manage')} />}{page === 'partners' && <PartnersPage canCustomers={has('customers.create') || has('customers.update')} canSuppliers={has('suppliers.manage')} />}{page === 'inventory' && <InventoryPage canManage={has('inventory.manage')} />}{page === 'cash' && <CashPage canManage={has('cash.manage')} />}{page === 'reports' && <ReportsPage />}{page === 'settings' && <SettingsPage canManage={has('settings.manage') || has('users.manage')} />}</main></section>
  </div>;
}

function LoginScreen({ onLogin }: { onLogin: (result: { token: string; user: ApiUser }) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { onLogin(await api('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })); }
    catch (value) { setError(value instanceof Error ? value.message : 'Đăng nhập thất bại'); }
    finally { setBusy(false); }
  };
  return <div className="auth-shell"><div className="auth-card"><div className="auth-logo">P</div><h1>POS Offline</h1><p>Đăng nhập để quản lý cửa hàng</p>{error && <ErrorBox message={error} />}<form onSubmit={submit}><label>Tên đăng nhập<input autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} /></label><label>Mật khẩu<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label><button className="button primary large" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button></form><small>Dữ liệu chỉ lưu trên máy này và không cần Internet.</small></div></div>;
}

function SetupScreen({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ fullName: '', username: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (form.password !== form.confirm) { setError('Mật khẩu xác nhận không khớp'); return; }
    setBusy(true);
    try { await post('/auth/setup', { fullName: form.fullName, username: form.username, password: form.password }); onDone(); }
    catch (value) { setError(value instanceof Error ? value.message : 'Không thể thiết lập'); }
    finally { setBusy(false); }
  };
  return <div className="auth-shell"><div className="auth-card setup"><div className="auth-logo">P</div><h1>Thiết lập lần đầu</h1><p>Tạo tài khoản quản trị viên đầu tiên. Hệ thống không có mật khẩu mặc định.</p>{error && <ErrorBox message={error} />}<form onSubmit={submit}><label>Họ và tên<input autoFocus required minLength={2} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></label><label>Tên đăng nhập<input required minLength={3} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label><label>Mật khẩu<input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label><label>Xác nhận mật khẩu<input type="password" required minLength={8} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></label><button className="button primary large" disabled={busy}>{busy ? 'Đang khởi tạo…' : 'Khởi tạo cửa hàng'}</button></form></div></div>;
}
