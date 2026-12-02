import { useId, useState, useRef, type ReactNode, type ButtonHTMLAttributes } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { AlertCircle, Check, Copy, FileQuestion, LoaderCircle, X } from 'lucide-react';
import { restoreDialogFocus } from './focus-restoration.js';
import { formatDate, formatDecimal, statePresentation, type Tone } from './format.js';
export function Button({ variant = 'primary', busy = false, className = '', children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    busy?: boolean;
}) { return <button className={'ag-button ag-button--' + variant + ' ' + className} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>{busy && <LoaderCircle className="spin" size={16} aria-hidden="true"/>}{children}</button>; }
export function Badge({ children, tone = 'neutral' }: {
    children: ReactNode;
    tone?: Tone;
}) { return <span className={'ag-badge ag-badge--' + tone}>{children}</span>; }
export function State({ value }: {
    value: unknown;
}) { const s = statePresentation(value); return <Badge tone={s.tone}>{s.label}</Badge>; }
export function Amount({ value, unit, small = false }: {
    value: unknown;
    unit?: string | undefined;
    small?: boolean;
}) { const obj = typeof value === 'object' && value !== null ? value as Record<string, unknown> : null; const amount = obj?.amount ?? value; const label = unit ?? (typeof obj?.currency === 'string' ? obj.currency : undefined); return <span className={small ? 'ag-amount ag-amount--small' : 'ag-amount'}>{formatDecimal(typeof amount === 'string' ? amount : null)}{label && <span className="ag-amount-unit">{label}</span>}</span>; }
export function DataTime({ value, label = '数据时间' }: {
    value: unknown;
    label?: string;
}) { return <span className="ag-data-time">{label} <time dateTime={typeof value === 'string' ? value : undefined}>{formatDate(value)}</time> <span>UTC+8</span></span>; }
export function Card({ title, description, action, children, className = '' }: {
    title?: string | undefined;
    description?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}) { return <section className={'ag-card ' + className}>{title && <div className="ag-card-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>}{children}</section>; }
export function PageHeading({ eyebrow, title, description, action }: {
    eyebrow?: string;
    title: string;
    description?: ReactNode;
    action?: ReactNode;
}) { return <header className="ag-page-heading"><div>{eyebrow && <div className="ag-eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="ag-heading-action">{action}</div>}</header>; }
export function Notice({ children, tone = 'info', title }: {
    children: ReactNode;
    tone?: Tone;
    title?: string;
}) { return <div className={'ag-notice ag-notice--' + tone} role={tone === 'danger' ? 'alert' : 'note'}><AlertCircle size={18} aria-hidden="true"/><div>{title && <strong>{title}</strong>}<div>{children}</div></div></div>; }
export function Empty({ title = '暂无记录', description, action }: {
    title?: string | undefined;
    description?: ReactNode;
    action?: ReactNode;
}) { return <div className="ag-empty"><FileQuestion size={28} aria-hidden="true"/><h3>{title}</h3>{description && <p>{description}</p>}{action}</div>; }
export function Loading({ label = '正在读取服务端数据…' }: {
    label?: string;
}) { return <div className="ag-loading" role="status"><LoaderCircle size={20} className="spin" aria-hidden="true"/>{label}</div>; }
export function ErrorState({ message = '读取失败，请检查本地 API 服务后重新查询。', requestId, retry }: {
    message?: string;
    requestId?: string | undefined;
    retry?: () => void;
}) { return <div className="ag-error" role="alert"><AlertCircle size={23} aria-hidden="true"/><h3>数据暂不可得</h3><p>{message}</p>{requestId && <p className="mono">请求引用 {requestId}</p>}{retry && <Button variant="secondary" onClick={retry}>重新查询</Button>}</div>; }
export function Field({ label, hint, error, children, id }: {
    label: string;
    hint?: string;
    error?: string | undefined;
    children: ReactNode;
    id: string;
}) { return <div className="ag-field"><label htmlFor={id}>{label}</label>{children}{hint && <div id={id + '-hint'} className="ag-field-hint">{hint}</div>}{error && <div id={id + '-error'} className="ag-field-error" role="alert">{error}</div>}</div>; }
export function Dialog({ open, onOpenChange, title, description, children, trigger }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: string;
    children: ReactNode;
    trigger?: ReactNode;
}) { const titleId = useId(); const opener = useRef<HTMLElement|null>(null); return <RadixDialog.Root open={open} onOpenChange={onOpenChange}>{trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}<RadixDialog.Portal><RadixDialog.Overlay className="ag-dialog-overlay"/><RadixDialog.Content className="ag-dialog" aria-labelledby={titleId} onOpenAutoFocus={(e) => { e.preventDefault(); const active=document.activeElement; if(active instanceof HTMLElement && !active.closest('[role="dialog"]')) opener.current=active; document.getElementById(titleId)?.focus(); }} onCloseAutoFocus={(e)=>{if(restoreDialogFocus(opener.current))e.preventDefault();}}><RadixDialog.Title id={titleId} tabIndex={-1}>{title}</RadixDialog.Title><RadixDialog.Description className="ag-dialog-description">{description || '请核对操作内容。关闭弹窗不会取消已提交的业务。'}</RadixDialog.Description><RadixDialog.Close className="ag-dialog-close" aria-label="关闭弹窗"><X size={20}/></RadixDialog.Close>{children}</RadixDialog.Content></RadixDialog.Portal></RadixDialog.Root>; }
export function CopyButton({ text, label = '复制' }: {
    text: string;
    label?: string;
}) { const [feedback, setFeedback] = useState(''); return <><Button variant="secondary" onClick={async () => { try {
    await navigator.clipboard.writeText(text);
    setFeedback('已复制');
}
catch {
    setFeedback('复制失败，请手动选择文本');
} }}>{feedback === '已复制' ? <Check size={16} aria-hidden="true"/> : <Copy size={16} aria-hidden="true"/>}{label}</Button><span role="status" className="ag-copy-feedback">{feedback}</span></>; }
export type Column<T> = {
    key: string;
    label: string;
    render: (item: T) => ReactNode;
};
export function DataTable<T>({ caption, columns, rows, rowKey, empty }: {
    caption: string;
    columns: Column<T>[];
    rows: T[];
    rowKey: (item: T) => string;
    empty?: ReactNode;
}) { if (!rows.length)
    return empty ?? <Empty />; return <div className="ag-table-scroll" tabIndex={0} role="region" aria-label={caption}><table className="ag-table"><caption>{caption}</caption><thead><tr>{columns.map(c => <th key={c.key} scope="col">{c.label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={rowKey(row)}>{columns.map((c, i) => i === 0 ? <th key={c.key} scope="row">{c.render(row)}</th> : <td key={c.key}>{c.render(row)}</td>)}</tr>)}</tbody></table></div>; }
export function Brand({ compact = false }: {
    compact?: boolean;
}) { return <span className="ag-brand"><span className="ag-brand-symbol" aria-hidden="true">A<span>/</span></span>{!compact && <span>AnyGrok<span className="ag-brand-period">.</span></span>}</span>; }

