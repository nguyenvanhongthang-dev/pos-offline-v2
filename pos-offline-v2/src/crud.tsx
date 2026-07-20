import { useMemo, useState } from 'react';
import { Edit3, Plus, Search, Trash2 } from 'lucide-react';
import { del, get, post, put } from './api';
import { Confirm, DataForm, Empty, ErrorBox, type Field, Modal, type Row, Spinner, useResource } from './ui';

export interface Column {
  key: string;
  label: string;
  render?: (row: Row) => React.ReactNode;
}

export function CrudManager({
  title, endpoint, fields, columns, createLabel = 'Thêm mới', canManage = true, extraAction,
}: {
  title: string; endpoint: string; fields: Field[]; columns: Column[]; createLabel?: string; canManage?: boolean;
  extraAction?: (row: Row, reload: () => Promise<void>) => React.ReactNode;
}) {
  const resource = useResource(() => get<Row[]>(`${endpoint}?includeInactive=true`), [endpoint]);
  const [editing, setEditing] = useState<Row | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [search, setSearch] = useState('');
  const rows = useMemo(() => (resource.data || []).filter((row) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase())), [resource.data, search]);
  const save = async (value: Row) => {
    const body = { ...value };
    Object.keys(body).forEach((key) => { if (body[key] === '' && fields.find((field) => field.key === key)?.type === 'password') delete body[key]; });
    if (editing?.id) await put(`${endpoint}/${editing.id}`, body); else await post(endpoint, body);
    setEditing(undefined); await resource.reload();
  };
  return <section className="panel">
    <div className="panel-heading"><div><h2>{title}</h2><p>Quản lý danh sách, trạng thái và lịch sử sử dụng.</p></div>{canManage && <button className="button primary" onClick={() => setEditing(null)}><Plus size={17} />{createLabel}</button>}</div>
    <div className="toolbar"><label className="search"><Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm trong danh sách…" /></label><span className="count">{rows.length} mục</span></div>
    {resource.loading ? <Spinner /> : resource.error ? <ErrorBox message={resource.error} retry={resource.reload} /> : !rows.length ? <Empty /> : <div className="table-scroll"><table><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}{canManage && <th className="actions-cell">Thao tác</th>}</tr></thead><tbody>{rows.map((row) => <tr key={row.id}>{columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : String(row[column.key] ?? '—')}</td>)}{canManage && <td className="actions-cell"><div className="row-actions">{extraAction?.(row, resource.reload)}<button className="icon-button" title="Chỉnh sửa" onClick={() => setEditing(row)}><Edit3 size={16} /></button><button className="icon-button danger-text" title="Xóa hoặc ngừng hoạt động" onClick={() => setDeleting(row)}><Trash2 size={16} /></button></div></td>}</tr>)}</tbody></table></div>}
    {editing !== undefined && <Modal title={editing ? `Chỉnh sửa ${title.toLowerCase()}` : createLabel} onClose={() => setEditing(undefined)}><DataForm fields={fields} initial={editing || undefined} onSubmit={save} /></Modal>}
    {deleting && <Confirm message={`Xóa hoặc ngừng hoạt động “${deleting.name || deleting.code}”? Dữ liệu đã phát sinh sẽ được giữ lại.`} onClose={() => setDeleting(null)} onConfirm={async () => { await del(`${endpoint}/${deleting.id}`); await resource.reload(); }} />}
  </section>;
}
