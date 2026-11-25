import { Component, useEffect, useId, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ImageOff, X } from 'lucide-react';
import { api } from './api';
import type { Asset } from './model';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'danger' | 'quiet';
};

export function Button({ variant = 'default', type = 'button', className = '', ...props }: ButtonProps) {
  return <button type={type} className={`button button-${variant} ${className}`} {...props} />;
}

export function PageHead({ title, description, actions }: {
  title: string; description?: string; actions?: ReactNode;
}) {
  return <header className="page-head">
    <div><h1>{title}</h1>{description && <p className="muted mt-2">{description}</p>}</div>
    {actions && <div className="actions">{actions}</div>}
  </header>;
}

export function Badge({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'blue';
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}</label>;
}

export function Modal({ title, description, children, footer, onClose, width = 520, busy = false }: {
  title: string; description?: string; children?: ReactNode; footer?: ReactNode;
  onClose?: () => void; width?: number; busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="modal" style={{ width }} aria-labelledby={titleId}
    aria-describedby={description ? descriptionId : undefined} aria-busy={busy}
    onCancel={event => { event.preventDefault(); if (!busy) onClose?.(); }}>
    <div className="modal-head">
      <div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId} className="muted mt-2 whitespace-pre-line">{description}</p>}</div>
      {onClose && <Button variant="quiet" className="icon-button" aria-label="닫기" disabled={busy} onClick={onClose}><X size={16} /></Button>}
    </div>
    {children && <div className="modal-body">{children}</div>}
    {footer && <footer className="modal-footer">{footer}</footer>}
  </dialog>;
}

export function Confirm({ title, description, action, onConfirm, onClose, destructive = true }: {
  title: string; description: string; action: string; onConfirm: () => Promise<void>;
  onClose: () => void; destructive?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return <Modal title={title} description={description} onClose={onClose} busy={busy} width={500}
    footer={<>
      <Button autoFocus onClick={onClose} disabled={busy}>취소</Button>
      <Button variant={destructive ? 'danger' : 'primary'} disabled={busy} onClick={async () => {
        setBusy(true);
        try { await onConfirm(); } finally { setBusy(false); }
      }}>{action}</Button>
    </>} />;
}

export function AssetImage({ asset, projectId, full = false, className = '', decorative = false }: {
  asset: Asset | undefined; projectId: string; full?: boolean; className?: string; decorative?: boolean;
}) {
  const [image, setImage] = useState<{ key: string; url: string }>();
  const id = asset?.id;
  const mime = asset?.mime;
  const key = `${projectId}/${id}/${full}`;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let url: string | undefined;
    api.readAsset(projectId, id, !full).then(data => {
      if (cancelled) return;
      url = URL.createObjectURL(new Blob([data], { type: full ? mime : 'image/png' }));
      setImage({ key, url });
    }).catch(() => {
      if (!cancelled) setImage({ key, url: '' });
    });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [id, projectId, full, mime, key]);
  if (image?.key === key && image.url) {
    return <img draggable={false} className={className} src={image.url} alt={decorative ? '' : asset?.name} />;
  }
  return <span className={`image-fallback ${className}`} role={decorative ? undefined : 'img'}
    aria-label={decorative ? undefined : asset && image?.key !== key ? '이미지 불러오는 중' : '미리보기 없음'}><ImageOff size={18} /></span>;
}

export class WorkspaceBoundary extends Component<{ children: ReactNode; recover: () => void }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <div className="empty-state" role="alert">
      <h2>작업 화면을 열 수 없습니다</h2>
      <p className="muted">{this.state.error.message}</p>
      <Button variant="primary" onClick={() => {
        this.props.recover();
        this.setState({ error: undefined });
      }}>프로젝트 목록으로 돌아가기</Button>
    </div>;
  }
}
