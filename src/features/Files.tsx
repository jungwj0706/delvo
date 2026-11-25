import { useState } from 'react';
import { FolderOpen, ImagePlus, MoreHorizontal, Plus } from 'lucide-react';
import { api, flowApi } from '../api';
import { formatSize, imageFormat } from '../model';
import type { Asset, ImportBatch, ProjectActions } from '../model';
import { AssetImage, Button, Confirm, Modal, PageHead } from '../ui';

export function ImageImport({ batch, onClose, onImport, screens = false }: {
  batch: ImportBatch; onClose: () => void; onImport: () => Promise<void>; screens?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return <Modal title="화면 이미지 가져오기" description={screens ? '이미지를 가져와 플로우 캔버스에 화면으로 추가하세요.' : '여러 이미지를 한 번에 가져올 수 있습니다.'}
    width={600} onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>취소</Button>
      <Button variant="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await onImport(); } finally { setBusy(false); }
      }}>{busy ? '가져오는 중…' : `${batch.files.length}개 ${screens ? '화면' : '파일'} 가져오기`}</Button>
    </>}>
    <div className="import-summary">
      <strong>선택한 파일 {batch.files.length}개</strong>
      <ul>{batch.files.map((file, index) => <li key={index}><span>{file.name}</span><span>{formatSize(file.size)}</span></li>)}</ul>
      <p className="muted mt-3">총 {formatSize(batch.files.reduce((sum, file) => sum + file.size, 0))}</p>
    </div>
    <p className="muted mt-5">{batch.truncated ? '한 번에 최대 100개 이미지를 가져옵니다.' :
      screens ? '화면 이름은 파일 이름에서 가져옵니다.' : 'PNG, JPG, WebP · 이미지를 프로젝트 저장소에 복사합니다.'}</p>
  </Modal>;
}

export function Files({ project, assets, update, updateAssets, run, notify, openFlow }: ProjectActions & { openFlow: (id: string) => void }) {
  const [batch, setBatch] = useState<ImportBatch>();
  const [preview, setPreview] = useState<Asset>();
  const [remove, setRemove] = useState<Asset>();
  const [filter, setFilter] = useState('all');
  const displayed = filter === 'all' ? assets : assets.filter(asset => asset.mime === filter);
  const select = (folder: boolean) => run(async () => {
    const next = await api.chooseImages(folder);
    if (next) setBatch(next);
  });
  return <div className="page">
    <PageHead title="프로젝트 파일" description="화면 이미지와 프로젝트 에셋을 로컬에서 관리하세요."
      actions={<><Button onClick={() => void select(true)}><FolderOpen size={15} /> 폴더 가져오기</Button>
        <Button variant="primary" onClick={() => void select(false)}><Plus size={15} /> 파일 가져오기</Button></>} />
    <div className="section-line mb-5">
      <div className="actions">
        <Button aria-pressed={filter === 'all'} className={filter === 'all' ? 'option-active' : ''} onClick={() => setFilter('all')}>모든 파일 {assets.length}</Button>
        <select aria-label="이미지 형식으로 필터링" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">이미지</option><option value="image/png">PNG</option>
          <option value="image/jpeg">JPG</option><option value="image/webp">WebP</option>
        </select>
      </div>
      <span className="muted">{displayed.length}개 파일 · {formatSize(displayed.reduce((sum, asset) => sum + asset.size, 0))}</span>
    </div>
    {displayed.length === 0 ? <div className="empty-state">
      <div className="empty-icon"><ImagePlus size={24} /></div>
      <h2>{assets.length ? '이 형식의 이미지가 없습니다' : '아직 프로젝트 파일이 없습니다'}</h2>
      {!assets.length && <><p className="muted">PNG, JPG, WebP 이미지를 가져올 수 있습니다.</p>
        <Button variant="primary" onClick={() => void select(false)}>파일 가져오기</Button></>}
    </div> : <div className="asset-grid">{displayed.map(asset => <article key={asset.id} className="panel asset-card">
      <button type="button" className="project-open" onClick={() => setPreview(asset)}>
        <AssetImage asset={asset} projectId={project.id} decorative className="asset-thumbnail" />
        <div className="asset-card-body"><h3 className="truncate">{asset.name}</h3><p className="muted mt-2">{imageFormat(asset.mime)} · {formatSize(asset.size)}</p></div>
      </button>
      <details className="card-menu"><summary aria-label={`${asset.name} 메뉴`}><MoreHorizontal size={18} /></summary>
        <div><button type="button" onClick={event => {
          event.currentTarget.closest('details')?.removeAttribute('open');
          setRemove(asset);
        }}>에셋 삭제</button></div>
      </details>
    </article>)}</div>}
    {batch && <ImageImport batch={batch} onClose={() => setBatch(undefined)} onImport={() => run(async () => {
      setBatch(undefined);
      const [saved, imported] = await api.importImages(project.id, batch.id);
      update(saved);
      updateAssets(current => [...current, ...imported]);
      notify(`이미지 ${imported.length}개를 가져왔습니다.`);
    })} />}
    {preview && <Modal title={preview.name} width={700}
      description={`${imageFormat(preview.mime)} · ${formatSize(preview.size)} · ${preview.width} × ${preview.height}`}
      onClose={() => setPreview(undefined)} footer={<>
        <Button onClick={() => setPreview(undefined)}>닫기</Button>
        <Button variant="primary" onClick={() => void run(async () => {
          const [saved, screen] = await flowApi.openAsset(project.id, preview.id);
          update(saved);
          openFlow(screen);
        })}>플로우 엔진에서 열기</Button>
      </>}>
      <div className="asset-preview"><AssetImage asset={preview} projectId={project.id} full /></div>
    </Modal>}
    {remove && <Confirm title="에셋을 삭제할까요?" description={`${remove.name}을(를) 프로젝트에서 삭제합니다. 이미지를 참조하는 플로우 화면의 이미지 연결이 해제됩니다.\n가져오기 전의 원본 파일은 유지됩니다.`}
      action="에셋 삭제" onClose={() => setRemove(undefined)} onConfirm={() => run(async () => {
        update(await api.deleteAsset(project.id, remove.id));
        updateAssets(current => current.filter(asset => asset.id !== remove.id));
        setRemove(undefined);
        notify(`${remove.name}을(를) 삭제했습니다.`);
      })} />}
  </div>;
}
