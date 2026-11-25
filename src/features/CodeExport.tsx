import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { api, exportApi } from '../api';
import type { Run } from '../model';
import { Button, Confirm, Modal } from '../ui';
import type { CodeFile } from './color/model';

export function CodeExport({ title, description, file, children, summary, onClose, run }: {
  title: string; description: string; file: CodeFile | undefined; children?: ReactNode;
  summary?: string; onClose: () => void; run: Run;
}) {
  const [pending, setPending] = useState<{ id: string; file: CodeFile }>();
  const [feedback, setFeedback] = useState<{ content: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const saved = (target: CodeFile) => setFeedback({ content: target.content, message: `${target.filename}을 로컬 폴더에 저장했습니다.` });
  const start = (task: () => Promise<void>) => run(async () => {
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  });
  return <>
    <Modal title={title} description={description} width={680} onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>닫기</Button>
      <Button disabled={!file || busy} onClick={() => file && void start(async () => {
        await api.copy(file.content);
        setFeedback({ content: file.content, message: '코드를 클립보드에 복사했습니다.' });
      })}><Copy size={14} /> 코드 복사</Button>
      <Button variant="primary" disabled={!file || busy} onClick={() => file && void start(async () => {
        const destination = await exportApi.choose(file.filename);
        if (!destination) return;
        if (destination.exists || await exportApi.save(destination.id, file.content, false) === 'exists') {
          setPending({ id: destination.id, file });
        } else saved(file);
      })}><Download size={14} /> 파일로 저장</Button>
    </>}>
      {children}
      <div className="code-panel">
        <div>{file ? <>{file.filename.split('.').at(-1)?.toUpperCase()} <span>·</span> {file.filename}</> : '미리보기'}</div>
        <pre tabIndex={0}><code>{file?.content ?? '내보낼 내용을 선택하세요.'}</code></pre>
      </div>
      <p className="export-feedback" aria-live="polite">
        {feedback && file && feedback.content === file.content ? <span><Check size={13} /> {feedback.message}</span> : summary}
      </p>
    </Modal>
    {pending && <Confirm title="기존 파일을 덮어쓸까요?"
      description={`선택한 폴더에 ${pending.file.filename}이 있습니다.\n계속하면 기존 파일 내용이 변경됩니다.`}
      action="덮어쓰기" destructive={false} onClose={() => setPending(undefined)}
      onConfirm={() => start(async () => {
        await exportApi.save(pending.id, pending.file.content, true);
        saved(pending.file);
        setPending(undefined);
      })} />}
  </>;
}
