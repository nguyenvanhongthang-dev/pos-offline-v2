import { Component, type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { AlertTriangle, LoaderCircle, X } from 'lucide-react';

export type Row = Record<string, any>;

export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
      <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Đóng"><X size={20} /></button></header>
      <div className="modal-content">{children}</div>
    </section>
  </div>;
}

export function Confirm({ title = 'Xác nhận', message, onConfirm, onClose }: { title?: string; message: string; onConfirm: () => void | Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return <Modal title={title} onClose={onClose}>
    <div className="confirm-message"><AlertTriangle /><p>{message}</p></div>
    <div className="actions"><button className="button secondary" onClick={onClose}>Không</button><button className="button danger" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{busy ? 'Đang xử lý…' : 'Xác nhận'}</button></div>
  </Modal>;
}

export function Spinner({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return <div className="state-box"><LoaderCircle className="spin" /><span>{label}</span></div>;
}

export function Empty({ text = 'Chưa có dữ liệu' }: { text?: string }) { return <div className="state-box muted">{text}</div>; }

export function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="error-box"><span>{message}</span>{retry && <button className="button small" onClick={retry}>Thử lại</button>}</div>;
}

export function useResource<T>(loader: () => Promise<T>, dependencies: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = async () => {
    setLoading(true); setError('');
    try { setData(await loader()); } catch (value) { setError(value instanceof Error ? value.message : 'Không thể tải dữ liệu'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, dependencies);
  return { data, error, loading, reload, setData };
}

export interface Field {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'textarea' | 'select' | 'checkbox' | 'tags' | 'password';
  required?: boolean;
  min?: number;
  options?: Array<{ value: string | number; label: string }>;
  hidden?: boolean;
  placeholder?: string;
}

export function DataForm({ fields, initial, onSubmit, submitLabel = 'Lưu' }: { fields: Field[]; initial?: Row; onSubmit: (value: Row) => Promise<void>; submitLabel?: string }) {
  const [form, setForm] = useState<Row>(() => ({ ...(initial || {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const value = { ...form };
      fields.forEach((field) => {
        if (field.type === 'number') value[field.key] = Number(value[field.key] || 0);
        if (field.type === 'checkbox') value[field.key] = Boolean(value[field.key]);
        if (field.type === 'tags') value[field.key] = String(value[field.key] || '').split(',').map((item) => item.trim()).filter(Boolean);
        if (field.type === 'select' && value[field.key] !== '' && value[field.key] != null) {
          const option = field.options?.find((item) => String(item.value) === String(value[field.key]));
          value[field.key] = typeof option?.value === 'number' ? Number(value[field.key]) : value[field.key];
        }
      });
      await onSubmit(value);
    } catch (value) { setError(value instanceof Error ? value.message : 'Không thể lưu'); }
    finally { setBusy(false); }
  };
  return <form onSubmit={submit} className="data-form">
    {error && <ErrorBox message={error} />}
    <div className="form-grid">{fields.filter((field) => !field.hidden).map((field) => <label key={field.key} className={field.type === 'textarea' ? 'full' : ''}>
      <span>{field.label}{field.required && ' *'}</span>
      {field.type === 'textarea' ? <textarea required={field.required} value={String(form[field.key] ?? '')} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
        : field.type === 'select' ? <select required={field.required} value={String(form[field.key] ?? '')} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}><option value="">-- Chọn --</option>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        : field.type === 'checkbox' ? <input type="checkbox" checked={Boolean(form[field.key])} onChange={(e) => setForm({ ...form, [field.key]: e.target.checked })} />
        : <input type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'} required={field.required} min={field.min} placeholder={field.placeholder} value={String(form[field.key] ?? '')} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />}
    </label>)}</div>
    <div className="actions"><button className="button primary" disabled={busy}>{busy ? 'Đang lưu…' : submitLabel}</button></div>
  </form>;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message || 'Giao diện gặp lỗi' }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (this.state.error) return <div className="fatal"><AlertTriangle size={40} /><h2>Không thể hiển thị màn hình</h2><p>{this.state.error}</p><button className="button primary" onClick={() => location.reload()}>Tải lại ứng dụng</button></div>;
    return this.props.children;
  }
}
